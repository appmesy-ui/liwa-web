import { machineState } from "./live-machines.ts";
import type { LastWindow } from "./live-machines.ts";
import { pickShift } from "./shifts.ts";

export type PlantMachine = {
  id: string; code: string | null; name: string | null; plant_id: string; line_id: string | null;
  /** Lo último que ha enviado y la última vez que marchó. */
  latest: LastWindow[]; running: LastWindow[];
};
type Shift = { shift_instance_id: string; plant_id: string; starts_at: string; shift_instance_lines: { line_id: string }[] };
export type RunningStop = { machine_id: string; started_at: string };

/**
 * Máquinas paradas ahora mismo. El paro llega a LIWA al terminar; mientras dura se sabe
 * porque la máquina sigue enviando datos sin marcha.
 */
export function runningStops(
  now: number, machines: PlantMachine[], shifts: Shift[], ended: { machine_id: string | null; ended_at: string }[]
): RunningStop[] {
  return machines.flatMap((m) => {
    const shift = pickShift(shifts.filter((s) => s.plant_id === m.plant_id), m.line_id);
    if (!shift) return [];
    const start = Date.parse(shift.starts_at);
    const ofShift = (w?: LastWindow) => (w && Date.parse(w.ts_start) >= start ? w : null);
    const last = ofShift(m.latest[0]);
    if (!last || machineState(now, start, last).state !== "stop") return [];
    // Ya ha terminado, aunque aún no haya llegado el primer dato en marcha
    if (ended.some((e) => e.machine_id === m.id && Date.parse(e.ended_at) >= Date.parse(last.ts_end))) return [];
    return [{ machine_id: m.id, started_at: ofShift(m.running[0])?.ts_end ?? shift.starts_at }];
  }).sort((a, b) => b.started_at.localeCompare(a.started_at));
}
