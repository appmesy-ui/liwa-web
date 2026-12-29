export type KpiRow = {
  line_code: string | null;
  planned_runtime_sec: number | null;
  availability: number | null;
  performance: number | null;
  quality: number | null;
  oee: number | null;
  output_machine?: string | null;
  units_finished?: number | null;
  units_finished_shift?: number | null;
  spark?: (number | null)[] | null;
};

export type Totals = { availability: number; performance: number; quality: number; oee: number };

export const clamp01 = (n?: number | null) =>
  Math.max(0, Math.min(1, Number.isFinite(n as number) ? (n as number) : 0));

const oneDecimal = new Intl.NumberFormat("es-ES", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
export const pct = (n?: number | null) => oneDecimal.format(clamp01(n) * 100);

export const lineCode = (r: { line_code: string | null }) => (r.line_code || "—").toUpperCase();

/** Nivel de un indicador, con los mismos cortes de siempre. */
export function level(value?: number | null) {
  const p = clamp01(value) * 100;
  if (p < 60) return { label: "Crítico", tone: "critical" };
  if (p < 75) return { label: "Atención", tone: "warning" };
  if (p < 85) return { label: "En mejora", tone: "improving" };
  if (p < 95) return { label: "Objetivo", tone: "target" };
  return { label: "Óptimo", tone: "optimal" };
}

/** Media de las líneas, ponderada por su tiempo planificado. */
export function totals(rows: KpiRow[]): Totals | null {
  if (!rows.length) return null;
  const planned = rows.reduce((sum, r) => sum + (r.planned_runtime_sec ?? 0), 0) || 1;
  const mean = (field: "availability" | "performance" | "quality") =>
    rows.reduce((sum, r) => sum + (clamp01(r[field]) * (r.planned_runtime_sec ?? 0)) / planned, 0);
  const availability = mean("availability");
  const performance = mean("performance");
  const quality = mean("quality");
  return { availability, performance, quality, oee: availability * performance * quality };
}

/** Puntos de OEE ganados o perdidos entre el primer y el último periodo. Con menos de dos no hay tendencia. */
export function trend(values: number[]) {
  if (values.length < 2) return null;
  const points = (values[values.length - 1] - values[0]) * 100;
  return Math.abs(points) < 0.05 ? 0 : points;
}

export const nf = new Intl.NumberFormat("es-ES", { useGrouping: "always" } as Intl.NumberFormatOptions);

type FinishedRow = Pick<KpiRow, "units_finished" | "units_finished_shift">;

/** Suma de las líneas que tienen el dato. Null si ninguna lo tiene. */
export const total = (rows: FinishedRow[], field: keyof FinishedRow) => {
  const known = rows.filter((r) => r[field] != null);
  return known.length ? known.reduce((sum, r) => sum + Number(r[field]), 0) : null;
};
