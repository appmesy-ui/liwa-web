import { PLANNED_PRODUCTION, plannedSeconds } from "./planned-stops.ts";
import type { Span } from "./planned-stops.ts";

type OpenShift = { shift_instance_id: string; starts_at: string; ends_at: string };
type MachineShift = {
  shift_instance_id: string;
  line_id: string | null;
  machine_id: string | null;
  run_time_s: number | null;
};
type StopRow = { line_id: string | null; machine_id: string | null; started_at: string; ended_at: string };

/** Lo que lleva una máquina en un turno abierto. */
export type OpenProgress = {
  /** Segundos planificados ya transcurridos dentro del rango pedido. */
  planned: number;
  availability: number | null;
};

/** Desde el inicio del turno hasta ahora, sin contar lo que queda de turno. */
export function openProgress(
  shift: Span, now: number, range: Span, runSec: number, windows: Span[], stops: Span[]
): OpenProgress {
  const until = Math.min(now, shift.end);
  const elapsed = plannedSeconds(shift.start, until, windows, stops);
  return {
    planned: plannedSeconds(Math.max(shift.start, range.start), Math.min(until, range.end), windows, stops),
    availability: elapsed > 0 ? Math.min(runSec, elapsed) / elapsed : null,
  };
}

/**
 * Un turno abierto se mide con lo transcurrido, igual en Live, Dashboard e informes.
 * Devuelve null para los turnos ya cerrados: esos valen tal como están en la base.
 */
export async function loadOpenShifts(sb: any, orgId: string, shifts: OpenShift[], now = Date.now()) {
  const open = new Map(shifts
    .map((s) => [s.shift_instance_id, { start: Date.parse(s.starts_at), end: Date.parse(s.ends_at) }] as const)
    .filter(([, s]) => s.start <= now && s.end > now));
  const windowsByLine = new Map<string, Span[]>();
  let stops: StopRow[] = [];

  if (open.size) {
    const spans = [...open.values()];
    const first = new Date(Math.min(...spans.map((s) => s.start))).toISOString();
    const last = new Date(Math.max(...spans.map((s) => s.end))).toISOString();
    const [w, e] = await Promise.all([
      sb.from("planned_windows").select("line_id, start_ts, end_ts")
        .eq("org_id", orgId).eq("motivo", PLANNED_PRODUCTION).not("line_id", "is", null)
        .lt("start_ts", last).gt("end_ts", first),
      sb.from("events").select("line_id, machine_id, started_at, ended_at")
        .eq("org_id", orgId).eq("is_planned", true).not("ended_at", "is", null)
        .lt("started_at", last).gt("ended_at", first),
    ]);
    if (w.error) throw w.error;
    if (e.error) throw e.error;
    for (const r of w.data ?? []) {
      const list = windowsByLine.get(r.line_id) ?? [];
      list.push({ start: Date.parse(r.start_ts), end: Date.parse(r.end_ts) });
      windowsByLine.set(r.line_id, list);
    }
    stops = (e.data ?? []) as StopRow[];
  }

  return (row: MachineShift, from = -Infinity, to = Infinity): OpenProgress | null => {
    const shift = open.get(row.shift_instance_id);
    if (!shift) return null;
    // Solo las ventanas de este turno: las de otro no dicen nada de su horario.
    const windows = (windowsByLine.get(row.line_id ?? "") ?? [])
      .filter((s) => s.start < shift.end && s.end > shift.start);
    const own = stops
      .filter((s) => (s.machine_id ? s.machine_id === row.machine_id : s.line_id === row.line_id))
      .map((s) => ({ start: Date.parse(s.started_at), end: Date.parse(s.ended_at) }));
    return openProgress(shift, now, { start: from, end: to }, Number(row.run_time_s ?? 0), windows, own);
  };
}
