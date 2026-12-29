import type { Span } from "./planned-stops.ts";
import type { CalendarStop, StopEvent } from "./stop-breakdown.ts";

/** 0 no planificado, 1 planificado, 2 sin clasificar */
export type StopKind = 0 | 1 | 2;
/** Segundos desde el inicio del rango, duración en segundos y clase de paro. */
export type TimelineStop = [start: number, seconds: number, kind: StopKind];
export type Lane = { id: string; code: string; name: string; line_code: string | null; stops: TimelineStop[] };

/** Paros de cada máquina dentro del rango. Lo que para la línea entera sale en todas sus máquinas. */
export function stopsByMachine(
  events: StopEvent[], calendar: CalendarStop[], machinesByLine: Map<string, string[]>, range: Span, now = Date.now()
): Map<string, TimelineStop[]> {
  const out = new Map<string, TimelineStop[]>();
  const end = Math.min(range.end, now);
  const add = (ids: string[], from: string, to: string | null, kind: StopKind) => {
    const a = Math.max(range.start, Date.parse(from));
    const b = Math.min(end, to ? Date.parse(to) : now);
    if (b <= a) return;
    const stop: TimelineStop = [Math.round((a - range.start) / 1000), Math.max(1, Math.round((b - a) / 1000)), kind];
    for (const id of ids) {
      const list = out.get(id);
      if (list) list.push(stop);
      else out.set(id, [stop]);
    }
  };
  for (const w of calendar) add(machinesByLine.get(w.line_id) ?? [], w.start_ts, w.end_ts, 1);
  for (const e of events) {
    const ids = e.machine_id ? [e.machine_id] : machinesByLine.get(e.line_id ?? "") ?? [];
    add(ids, e.started_at, e.ended_at, e.is_planned ? 1 : e.status === "classified" ? 0 : 2);
  }
  return out;
}

/** Parte de cada tramo que la máquina estuvo parada, por clase. Para rangos largos, donde un paro no llega a un píxel. */
export function stoppedShare(stops: TimelineStop[], seconds: number, bins: number): [number, number, number][] {
  const size = seconds / bins;
  const out = Array.from({ length: bins }, (): [number, number, number] => [0, 0, 0]);
  for (const [start, length, kind] of stops) {
    const end = Math.min(seconds, start + length);
    for (let i = Math.floor(start / size); i < bins && i * size < end; i++) {
      out[i][kind] += Math.max(0, Math.min(end, (i + 1) * size) - Math.max(start, i * size)) / size;
    }
  }
  // Dos avisos del mismo rato no pueden pasar del tramo entero
  return out.map((b) => {
    const total = b[0] + b[1] + b[2];
    return total > 1 ? [b[0] / total, b[1] / total, b[2] / total] : b;
  });
}
