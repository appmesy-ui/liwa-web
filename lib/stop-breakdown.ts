import { productionSpans } from "./planned-stops.ts";
import type { Span } from "./planned-stops.ts";

export const UNCLASSIFIED = "Sin clasificar";
export const FROM_CALENDAR = "Programado en el calendario";

export type StopEvent = {
  line_id: string | null;
  machine_id: string | null;
  started_at: string;
  ended_at: string | null;
  is_planned: boolean | null;
  status: string | null;
  level1: string | null;
  level2: string | null;
  level3: string | null;
};
export type CalendarStop = { line_id: string; start_ts: string; end_ts: string; motivo: string };

export type Slice = { name: string; minutes: number; count: number; pct: number };
export type StopType = Slice & { unclassified: boolean; causes: Slice[] };
export type StopGroup = { minutes: number; count: number; types: StopType[] };
export type StopBreakdown = { unplanned: StopGroup; planned: StopGroup };

type Bucket = { ms: number; count: number; causes: Map<string, { ms: number; count: number }> };

const slice = (name: string, x: { ms: number; count: number }, total: number): Slice => ({
  name, minutes: x.ms / 60000, count: x.count, pct: total > 0 ? (x.ms / total) * 100 : 0,
});
const biggest = (a: Slice, b: Slice) => b.minutes - a.minutes || a.name.localeCompare(b.name, "es");

function toGroup(buckets: Map<string, Bucket>): StopGroup {
  const all = [...buckets.values()];
  const total = all.reduce((sum, b) => sum + b.ms, 0);
  return {
    minutes: total / 60000,
    count: all.reduce((sum, b) => sum + b.count, 0),
    types: [...buckets].map(([name, b]) => ({
      ...slice(name, b, total),
      unclassified: name === UNCLASSIFIED,
      causes: [...b.causes].map(([cause, c]) => slice(cause, c, b.ms)).sort(biggest),
    })).sort(biggest),
  };
}

/**
 * Minutos de máquina parada en [from, to), por tipo y causa. Lo que para la línea
 * entera (arranque tardío, paros del calendario) cuenta una vez por máquina, y un
 * paro del calendario que además avisó la máquina no se cuenta dos veces.
 */
export function stopBreakdown(
  events: StopEvent[], calendar: CalendarStop[], machinesByLine: Map<string, string[]>, range: Span, now = Date.now()
): StopBreakdown {
  const groups = { unplanned: new Map<string, Bucket>(), planned: new Map<string, Bucket>() };
  const end = Math.min(range.end, now);
  const plannedByMachine = new Map<string, Span[]>();

  const add = (planned: boolean, type: string, cause: string, ms: number) => {
    if (ms <= 0) return;
    const group = planned ? groups.planned : groups.unplanned;
    const b = group.get(type) ?? { ms: 0, count: 0, causes: new Map() };
    const c = b.causes.get(cause) ?? { ms: 0, count: 0 };
    b.ms += ms; b.count++; c.ms += ms; c.count++;
    b.causes.set(cause, c);
    group.set(type, b);
  };
  const clip = (from: string, to: string | null): Span => ({
    start: Math.max(range.start, Date.parse(from)),
    end: Math.min(end, to ? Date.parse(to) : now),
  });

  for (const e of events) {
    const span = clip(e.started_at, e.ended_at);
    if (span.end <= span.start) continue;
    const lineMachines = machinesByLine.get(e.line_id ?? "") ?? [];
    if (e.is_planned) {
      for (const id of e.machine_id ? [e.machine_id] : lineMachines) {
        plannedByMachine.set(id, [...(plannedByMachine.get(id) ?? []), span]);
      }
    }
    const machines = e.machine_id ? 1 : Math.max(1, lineMachines.length);
    const classified = e.status === "classified";
    const type = classified ? e.level2 ?? e.level1 ?? UNCLASSIFIED : UNCLASSIFIED;
    add(e.is_planned === true, type, classified ? e.level3 ?? type : UNCLASSIFIED, (span.end - span.start) * machines);
  }

  for (const w of calendar) {
    const span = clip(w.start_ts, w.end_ts);
    if (span.end <= span.start) continue;
    let ms = 0;
    for (const id of machinesByLine.get(w.line_id) ?? []) {
      const told = (plannedByMachine.get(id) ?? []).filter((s) => s.start < span.end && s.end > span.start);
      for (const left of productionSpans(span, told)) ms += left.end - left.start;
    }
    add(true, FROM_CALENDAR, w.motivo, ms);
  }
  return { unplanned: toGroup(groups.unplanned), planned: toGroup(groups.planned) };
}
