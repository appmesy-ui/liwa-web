// app/api/stop-breakdown/route.ts
// Paros del rango: reparto por tipo y causa, y cronología de cada máquina. Con ?line, solo esa línea.
import { NextRequest, NextResponse } from "next/server";
import { requireOrg } from "@/lib/auth/org-access";
import { PLANNED_PRODUCTION } from "@/lib/planned-stops";
import { stopBreakdown } from "@/lib/stop-breakdown";
import type { CalendarStop, StopEvent } from "@/lib/stop-breakdown";
import { byLinePlace } from "@/lib/line-output";
import { stopsByMachine } from "@/lib/stop-timeline";
import type { Lane } from "@/lib/stop-timeline";
import { createClient } from "@supabase/supabase-js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

const PAGE = 1000;

type MachineRow = {
  id: string;
  line_id: string | null;
  code: string | null;
  name: string | null;
  is_active: boolean | null;
  is_line_output: boolean;
  line_position: number | null;
};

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

    const line = p.get("line")?.trim();
    const [{ data: lines, error: linesError }, { data: plants, error: plantsError }] = await Promise.all([
      db.from("lines").select("id, code").eq("org_id", orgId),
      db.from("plants").select("timezone").eq("org_id", orgId).order("created_at").limit(1),
    ]);
    if (linesError || plantsError) throw linesError ?? plantsError;
    const codes = new Map<string, string>((lines ?? []).map((l: any) => [l.id, l.code]));
    const wanted = line ? [...codes].filter(([, code]) => code?.toUpperCase() === line.toUpperCase()).map(([id]) => id) : null;
    const inLine = (q: any) => (wanted ? q.in("line_id", wanted) : q);

    const [events, calendar, machines, micro] = await Promise.all([
      allRows<StopEvent>((a, b) => inLine(db.from("v_events_ui")
        .select("line_id, machine_id, started_at, ended_at, is_planned, status, level1, level2, level3, taxonomy_node_id, notes"))
        .eq("org_id", orgId).lt("started_at", to).or(`ended_at.is.null,ended_at.gt.${from}`)
        .order("started_at").order("id").range(a, b)),
      allRows<CalendarStop>((a, b) => inLine(db.from("planned_windows")
        .select("line_id, start_ts, end_ts, motivo"))
        .eq("org_id", orgId).neq("motivo", PLANNED_PRODUCTION).not("line_id", "is", null)
        .lt("start_ts", to).gt("end_ts", from)
        .order("start_ts").order("id").range(a, b)),
      allRows<MachineRow>((a, b) => inLine(db.from("machines")
        .select("id, line_id, code, name, is_active, is_line_output, line_position")).eq("org_id", orgId)
        .order("id").range(a, b)),
      allRows<{ l3_id: string }>((a, b) => db.from("microstop_defaults")
        .select("l3_id").eq("org_id", orgId).order("l3_id").range(a, b)),
    ]);

    const machinesByLine = new Map<string, string[]>();
    for (const m of machines) {
      if (m.is_active && m.line_id) machinesByLine.set(m.line_id, [...(machinesByLine.get(m.line_id) ?? []), m.id]);
    }

    // Una fila por máquina, en el orden de su línea; las dadas de baja, solo si pararon en el rango
    const stops = stopsByMachine(events, calendar, machinesByLine, { start, end }, now);
    const lineOf = (m: MachineRow) => codes.get(m.line_id ?? "") ?? "";
    const lanes: Lane[] = machines
      .filter((m) => m.is_active || stops.has(m.id))
      .sort((a, b) =>
        Number(!lineOf(a)) - Number(!lineOf(b)) || lineOf(a).localeCompare(lineOf(b)) ||
        byLinePlace({ ...a, is_output: a.is_line_output }, { ...b, is_output: b.is_line_output }))
      .map((m) => ({ id: m.id, code: m.code ?? m.name ?? "—", name: m.name ?? m.code ?? "—", line_code: lineOf(m) || null, stops: stops.get(m.id) ?? [] }));

    const microstopIds = new Set(micro.map((m) => m.l3_id));
    return NextResponse.json({
      ok: true, from, to, timezone: plants?.[0]?.timezone ?? null, lanes, ...stopBreakdown(events, calendar, machinesByLine, { start, end }, now, microstopIds),
    });
  } catch (err: any) {
    console.error("GET /api/stop-breakdown error", err);
    return NextResponse.json({ ok: false, error: "No se ha podido leer el reparto de paros." }, { status: 500 });
  }
}
