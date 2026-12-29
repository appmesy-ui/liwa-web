// app/api/stop-breakdown/route.ts
// Reparto de los paros del rango por tipo y causa, planificados y no planificados.
import { NextRequest, NextResponse } from "next/server";
import { requireOrg } from "@/lib/auth/org-access";
import { PLANNED_PRODUCTION } from "@/lib/planned-stops";
import { stopBreakdown } from "@/lib/stop-breakdown";
import type { CalendarStop, StopEvent } from "@/lib/stop-breakdown";
import { createClient } from "@supabase/supabase-js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

const PAGE = 1000;

async function allRows<T>(query: (from: number, to: number) => any): Promise<T[]> {
  const rows: T[] = [];
  for (let page = 0; ; page++) {
    const { data, error } = await query(page * PAGE, (page + 1) * PAGE - 1);
    if (error) throw error;
    rows.push(...(data ?? []));
    if ((data ?? []).length < PAGE) return rows;
  }
}

export async function GET(req: NextRequest) {
  try {
    const p = new URL(req.url).searchParams;
    const access = await requireOrg(p.get("org_id"));
    if (access.ok === false) return access.response;
    const orgId = access.orgId;

    const now = Date.now();
    const end = p.get("to") ? Date.parse(p.get("to")!) : now;
    const start = p.get("from") ? Date.parse(p.get("from")!) : end - 24 * 3600 * 1000;
    if (!(start < end)) return NextResponse.json({ ok: false, error: "Rango de fechas inválido." }, { status: 400 });
    const from = new Date(start).toISOString();
    const to = new Date(end).toISOString();

    const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
      auth: { persistSession: false },
    }).schema("liwa" as any) as any;

    const [events, calendar, machines, micro] = await Promise.all([
      allRows<StopEvent>((a, b) => db.from("v_events_ui")
        .select("line_id, machine_id, started_at, ended_at, is_planned, status, level1, level2, level3, taxonomy_node_id, notes")
        .eq("org_id", orgId).lt("started_at", to).or(`ended_at.is.null,ended_at.gt.${from}`)
        .order("started_at").order("id").range(a, b)),
      allRows<CalendarStop>((a, b) => db.from("planned_windows")
        .select("line_id, start_ts, end_ts, motivo")
        .eq("org_id", orgId).neq("motivo", PLANNED_PRODUCTION).not("line_id", "is", null)
        .lt("start_ts", to).gt("end_ts", from)
        .order("start_ts").order("id").range(a, b)),
      allRows<{ id: string; line_id: string }>((a, b) => db.from("machines")
        .select("id, line_id").eq("org_id", orgId).eq("is_active", true).not("line_id", "is", null)
        .order("id").range(a, b)),
      allRows<{ l3_id: string }>((a, b) => db.from("microstop_defaults")
        .select("l3_id").eq("org_id", orgId).order("l3_id").range(a, b)),
    ]);

    const machinesByLine = new Map<string, string[]>();
    for (const m of machines) machinesByLine.set(m.line_id, [...(machinesByLine.get(m.line_id) ?? []), m.id]);

    const microstopIds = new Set(micro.map((m) => m.l3_id));
    return NextResponse.json({
      ok: true, from, to, ...stopBreakdown(events, calendar, machinesByLine, { start, end }, now, microstopIds),
    });
  } catch (err: any) {
    console.error("GET /api/stop-breakdown error", err);
    return NextResponse.json({ ok: false, error: "No se ha podido leer el reparto de paros." }, { status: 500 });
  }
}
