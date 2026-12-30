// app/api/tablet/[machineId]/route.ts
// Lo que enseña la tablet de una máquina. Todo con la sesión del usuario y sus permisos.
import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createRouteHandlerClient } from "@supabase/auth-helpers-nextjs";
import { machineState } from "@/lib/live-machines";
import type { LastWindow } from "@/lib/live-machines";
import { MICROSTOP_SECONDS } from "@/lib/machine-cause";
import type { CauseNode } from "@/lib/machine-cause";
import { splitNote } from "@/lib/pending";
import { pickShift } from "@/lib/shifts";
import { ASK_WITHIN_MS, tabletCauses, usualCause } from "@/lib/tablet";
import type { TabletData } from "@/lib/tablet";

export const dynamic = "force-dynamic";

type Shift = { shift_instance_id: string; starts_at: string; shift_instance_lines: { line_id: string }[] };

export async function GET(req: NextRequest, { params }: { params: Promise<{ machineId: string }> }) {
  try {
    const cookieStore = await cookies();
    const client = createRouteHandlerClient({ cookies: () => cookieStore as any });
    const { data: { user }, error: authError } = await client.auth.getUser();
    if (authError || !user) return NextResponse.json({ ok: false, error: "Inicia sesión." }, { status: 401 });
    const db = client.schema("liwa") as any;
    const { machineId } = await params;
    const list = req.nextUrl.searchParams.has("list"); // la lista de paros está abierta
    const read = async (query: any) => {
      const { data, error } = await query;
      if (error) throw error;
      return data;
    };

    const machine = await read(db.from("machines")
      .select("id, name, code, org_id, plant_id, line_id").eq("id", machineId).maybeSingle());
    if (!machine) return NextResponse.json({ ok: false, error: "Máquina no encontrada." }, { status: 404 });

    const now = new Date();
    const nowIso = now.toISOString();
    const [plant, shifts] = await Promise.all([
      read(db.from("plants").select("timezone").eq("id", machine.plant_id).maybeSingle()),
      read(db.from("shift_instances")
        .select("shift_instance_id:id, starts_at, shift_instance_lines(line_id)")
        .eq("org_id", machine.org_id).eq("plant_id", machine.plant_id)
        .lte("starts_at", nowIso).gt("ends_at", nowIso).order("starts_at")),
    ]);
    const shift = pickShift((shifts ?? []) as Shift[], machine.line_id);

    const windowsOf = () => db.from("production")
      .select("ts_start, ts_end, run_time_s, good_units, scrap_units")
      .eq("org_id", machine.org_id).eq("plant_id", machine.plant_id).eq("machine_id", machine.id)
      .gte("ts_start", shift?.starts_at).order("ts_start", { ascending: false }).limit(1).maybeSingle();
    const stopsOf = () => db.from("events")
      .select("id, started_at, ended_at, duration_s, notes, source, startup_gap, status, is_planned, taxonomy_node_id")
      .eq("org_id", machine.org_id).eq("machine_id", machine.id)
      .gt("duration_s", MICROSTOP_SECONDS).not("ended_at", "is", null)
      .order("started_at", { ascending: false });

    const unanswered = () => stopsOf().eq("status", "pending").eq("is_planned", false).eq("startup_gap", false);

    const [running, stopped, pending, shiftStops, older, micro] = await Promise.all([
      shift ? read(windowsOf().gt("run_time_s", 0)) : null,
      shift ? read(windowsOf().eq("run_time_s", 0)) : null,
      read(unanswered()
        .gte("ended_at", new Date(now.getTime() - ASK_WITHIN_MS).toISOString()).limit(20)),
      shift ? read(stopsOf().gte("started_at", shift.starts_at).limit(100)) : [],
      read(unanswered().lt("started_at", shift?.starts_at ?? nowIso).limit(100)),
      shift && list ? read(db.from("events").select("duration_s")
        .eq("org_id", machine.org_id).eq("machine_id", machine.id)
        .lte("duration_s", MICROSTOP_SECONDS).not("ended_at", "is", null)
        .gte("started_at", shift.starts_at).limit(1000)) : null,
    ]) as [LastWindow | null, LastWindow | null, any[], any[], any[], { duration_s: number }[] | null];

    const latest = running && stopped
      ? (running.ts_start > stopped.ts_start ? running : stopped)
      : running ?? stopped;
    const { state } = machineState(now.getTime(), shift ? Date.parse(shift.starts_at) : null, latest);
    const other = state === "run" ? stopped : running;

    // Las causas solo hacen falta cuando hay algo que preguntar o que nombrar.
    let causes: TabletData["causes"] = null;
    let answers: { notes: string | null; cause: string | null }[] = [];
    if (pending.length || (list && (shiftStops.length || older.length))) {
      const [nodes, chosen, used, micro] = await Promise.all([
        read(db.from("taxonomy_nodes")
          .select("id, parent_id, name, plant_id, is_active, is_planned, requires_detail")
          .eq("org_id", machine.org_id).limit(5000)),
        read(db.from("tablet_causes").select("taxonomy_node_id").eq("machine_id", machine.id).order("position")),
        read(db.from("events").select("taxonomy_node_id, notes, classified_by")
          .eq("org_id", machine.org_id).eq("machine_id", machine.id).eq("status", "classified").eq("is_planned", false)
          .gt("duration_s", MICROSTOP_SECONDS).order("started_at", { ascending: false }).limit(200)),
        read(db.from("microstop_defaults").select("l3_id")
          .eq("org_id", machine.org_id).eq("plant_id", machine.plant_id).maybeSingle()),
      ]);
      causes = tabletCauses(nodes as CauseNode[], machine.plant_id,
        chosen.map((c: any) => c.taxonomy_node_id), used.map((u: any) => u.taxonomy_node_id), micro?.l3_id ?? null);
      // Solo lo que contestó una persona: lo que se clasifica solo no cuenta como costumbre.
      answers = used.filter((u: any) => u.classified_by).map((u: any) => ({ notes: u.notes, cause: u.taxonomy_node_id }));
    }
    const named = [...new Set(shiftStops.map((e) => e.taxonomy_node_id).filter(Boolean))];
    const names = new Map<string, string>((named.length
      ? await read(db.from("taxonomy_nodes").select("id, name").in("id", named)) : []).map((n: any) => [n.id, n.name]));
    const show = (e: any) => {
      const { said } = splitNote(e);
      return { id: e.id, started_at: e.started_at, ended_at: e.ended_at, duration_s: e.duration_s, said, usual: usualCause(said, answers) };
    };

    const body: TabletData = {
      ok: true,
      now: nowIso,
      timezone: plant?.timezone ?? null,
      machine: { id: machine.id, name: machine.name ?? machine.code },
      state,
      since: state === "run" || state === "stop" ? other?.ts_end ?? shift?.starts_at ?? null : null,
      stops: shiftStops.map((e) => ({
        ...show(e), cause: names.get(e.taxonomy_node_id) ?? null,
        ask: e.status === "pending" && e.is_planned === false && e.startup_gap === false,
      })),
      older: older.map(show),
      micro: micro && { count: micro.length, seconds: micro.reduce((sum, e) => sum + Number(e.duration_s), 0) },
      pending: pending.map(show),
      causes,
    };
    return NextResponse.json(body, { headers: { "Cache-Control": "no-store" } });
  } catch (err: any) {
    console.error("[tablet] read failed:", err?.code, err?.message);
    return NextResponse.json({ ok: false, error: "No se han podido leer los datos." }, { status: 500 });
  }
}
