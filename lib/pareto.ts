import type { Slice } from "./stop-breakdown.ts";

export type ParetoMetric = "minutes" | "count";
export type ParetoRow = { name: string; minutes: number; count: number; pct: number; acc: number; beyond: boolean };

/** De mayor a menor, con lo acumulado. `beyond` marca lo que queda después de llegar al 80 %. */
export function pareto(items: Pick<Slice, "name" | "minutes" | "count">[], metric: ParetoMetric): ParetoRow[] {
  const total = items.reduce((sum, i) => sum + i[metric], 0);
  let acc = 0;
  return [...items]
    .sort((a, b) => b[metric] - a[metric] || a.name.localeCompare(b.name, "es"))
    .map(({ name, minutes, count }) => {
      const pct = total > 0 ? ((metric === "minutes" ? minutes : count) / total) * 100 : 0;
      const beyond = acc >= 80 - 1e-6;
      acc += pct;
      return { name, minutes, count, pct, acc, beyond };
    });
}

/** Tope del eje: cinco divisiones redondas. */
export function axisTop(max: number): number {
  if (max <= 0) return 5;
  const raw = max / 5;
  const unit = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 3, 4, 5, 6, 8, 10].find((n) => n * unit >= raw - 1e-9)! * unit;
  return Math.max(1, step) * 5;
}
