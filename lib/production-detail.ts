import { loadOpenShifts } from "./open-shifts.ts";
import { plannedShare } from "./planned-stops.ts";
import type { Span } from "./planned-stops.ts";

/** Índice del tramo, unidades (buenas y rechazadas), rechazos, segundos en marcha y segundos que habrían bastado a velocidad nominal. */
export type Bin = [index: number, units: number, scrap: number, run: number, ideal: number];
export type ProductionRow = { ts_start: string; good_units: number | null; scrap_units: number | null; run_time_s: number | null; ideal_cycle_s: number | string | null };
export type Shift = { shift_instance_id: string; template_name: string | null; starts_at: string; ends_at: string };
export type ShiftMachineRow = {
  shift_instance_id: string;
  line_id: string | null;
  machine_id: string | null;
  good_units: number | null;
  scrap_units: number | null;
  planned_time_s: number | null;
  run_time_s: number | null;
  ideal_cycle_s: number | string | null;
  availability: number | string | null;
  performance: number | string | null;
  quality: number | string | null;
};
export type Ratios = { availability: number | null; performance: number | null; quality: number | null };
export type MachineDetail = Ratios & {
  id: string;
  code: string;
  name: string;
  line_code: string | null;
  /** Unidades por minuto a velocidad nominal. */
  nominal: number | null;
  bins: Bin[];
};
export type ShiftDetail = { name: string | null; starts_at: string; ends_at: string; open: boolean; weight: number; performance: number | null; quality: number | null };
export type ProductionDetail = {
  from: string;
  to: string;
  timezone: string | null;
  bins: number;
  lines: { code: string; name: string | null }[];
  machines: MachineDetail[];
  shifts: ShiftDetail[];
};

const HOUR = 3600;
export const isLong = (seconds: number) => seconds > 36 * HOUR;

/** Tramos del rango: de un cuarto de hora en un día, por turno (8 h) hasta diez días y por día a partir de ahí. */
export function binCount(seconds: number) {
  const size = !isLong(seconds) ? HOUR / 4 : seconds <= 10 * 24 * HOUR ? 8 * HOUR : 24 * HOUR;
  return Math.max(1, Math.round(seconds / size));
}

const num = (n: number | string | null | undefined) => (n == null || !Number.isFinite(Number(n)) ? null : Number(n));
const clamp = (n: number) => Math.max(0, Math.min(1, n));

function addTo(bins: Map<number, Bin>, index: number, good: number, scrap: number, run: number, cycle: number) {
  const bin = bins.get(index) ?? [index, 0, 0, 0, 0];
  bin[1] += good + scrap;
  bin[2] += scrap;
  bin[3] += run;
  bin[4] += (good + scrap) * cycle;
  bins.set(index, bin);
}
const sorted = (bins: Map<number, Bin>) => [...bins.values()].sort((a, b) => a[0] - b[0]);

export function binProduction(rows: ProductionRow[], range: Span, count: number, cycle: number | null): Bin[] {
  const bins = new Map<number, Bin>();
  const size = (range.end - range.start) / count;
  for (const r of rows) {
    const i = Math.floor((Date.parse(r.ts_start) - range.start) / size);
    if (i < 0 || i >= count) continue;
    addTo(bins, i, r.good_units ?? 0, r.scrap_units ?? 0, r.run_time_s ?? 0, num(r.ideal_cycle_s) || cycle || 0);
  }
  return sorted(bins);
}

/** En rangos largos cada turno va entero al tramo donde cae su mitad. */
export function binShifts(rows: ShiftMachineRow[], shifts: Map<string, Shift>, range: Span, count: number): Bin[] {
  const bins = new Map<number, Bin>();
  const size = (range.end - range.start) / count;
  for (const r of rows) {
    const shift = shifts.get(r.shift_instance_id);
    if (!shift) continue;
    const middle = (Date.parse(shift.starts_at) + Date.parse(shift.ends_at)) / 2;
    const i = Math.max(0, Math.min(count - 1, Math.floor((middle - range.start) / size)));
    addTo(bins, i, Number(r.good_units ?? 0), Number(r.scrap_units ?? 0), Number(r.run_time_s ?? 0), num(r.ideal_cycle_s) || 0);
  }
  return sorted(bins);
}

export type Weighted = Ratios & { row: ShiftMachineRow; weight: number };

/** A, P y Q de cada máquina en cada turno con el tiempo planificado que cae en el rango: los mismos pesos que /api/kpis. */
export function weigh(
  rows: ShiftMachineRow[], shifts: Map<string, Shift>, range: Span,
  open: Awaited<ReturnType<typeof loadOpenShifts>>
): Weighted[] {
  return rows.flatMap((row) => {
    const shift = shifts.get(row.shift_instance_id);
    if (!shift) return [];
    const start = Date.parse(shift.starts_at);
    const end = Date.parse(shift.ends_at);
    const live = open(row, range.start, range.end);
    const weight = live ? live.planned
      : plannedShare(Math.max(0, Math.min(end, range.end) - Math.max(start, range.start)) / 1000, (end - start) / 1000, row.planned_time_s);
    if (weight <= 0) return [];
    return [{ row, weight, availability: live ? live.availability : num(row.availability), performance: num(row.performance), quality: num(row.quality) }];
  });
}

/** Media de cada indicador, con el mismo criterio que el Dashboard. */
export function ratios(items: Weighted[]): Ratios {
  const mean = (field: keyof Ratios) => {
    const total = items.reduce((sum, i) => sum + i.weight, 0);
    const value = items.reduce((sum, i) => sum + (i[field] ?? 0) * i.weight, 0);
    return total > 0 && value > 0 ? clamp(value / total) : null;
  };
  return { availability: mean("availability"), performance: mean("performance"), quality: mean("quality") };
}

/** Velocidad en marcha frente a la nominal en cada tramo. Null si apenas hubo marcha. */
export function pace(machines: Pick<MachineDetail, "bins">[], count: number, seconds: number): (number | null)[] {
  const run = Array(count).fill(0);
  const ideal = Array(count).fill(0);
  for (const m of machines) for (const [i, , , r, best] of m.bins) { run[i] += r; ideal[i] += best; }
  const least = Math.min(60, (seconds / count) * 0.07) * Math.max(1, machines.length);
  return run.map((r, i) => (r < least || !ideal[i] ? null : ideal[i] / r));
}

/** Rechazos de cada máquina, juntando los tramos de `group` en `group`. */
export function scrapBars(machines: Pick<MachineDetail, "bins">[], count: number, group: number): number[][] {
  return machines.map((m) => {
    const out = Array(Math.ceil(count / group)).fill(0);
    for (const [i, , scrap] of m.bins) out[Math.floor(i / group)] += scrap;
    return out;
  });
}

export const scrapOf = (m: Pick<MachineDetail, "bins">) => m.bins.reduce((sum, b) => sum + b[2], 0);
export const unitsOf = (m: Pick<MachineDetail, "bins">) => m.bins.reduce((sum, b) => sum + b[1], 0);

type ShiftRow = { label: string; value: number | null };

/** Un día: cada turno. Rangos largos: la media de los turnos del mismo nombre. */
export function byShift(
  shifts: ShiftDetail[], field: "performance" | "quality", long: boolean,
  day: (iso: string) => string, clock: (iso: string) => string
): ShiftRow[] {
  const hours = (s: ShiftDetail) => `${clock(s.starts_at)} a ${clock(s.ends_at)}`;
  if (!long) {
    return shifts.map((s) => ({
      label: s.open ? `En curso, desde las ${clock(s.starts_at)}` : `${day(s.starts_at)}, ${hours(s)}`,
      value: s[field],
    }));
  }
  const groups = new Map<string, { sum: number; weight: number }>();
  for (const s of shifts) {
    if (s[field] == null) continue;
    const key = s.name ?? hours(s);
    const g = groups.get(key) ?? { sum: 0, weight: 0 };
    g.sum += s[field]! * s.weight;
    g.weight += s.weight;
    groups.set(key, g);
  }
  return [...groups].map(([label, g]) => ({ label, value: g.weight ? g.sum / g.weight : null }))
    .sort((a, b) => a.label.localeCompare(b.label, "es"));
}
