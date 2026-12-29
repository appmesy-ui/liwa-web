import { useMemo } from "react";
import { KpiRow, clamp01, lineCode } from "@/lib/dashboard";
import type { Period } from "@/lib/ranges";
import { useJson } from "./useDetail";

export type Metric = "availability" | "performance" | "quality";

/** Un indicador por línea, de mejor a peor, y su media ponderada por el tiempo planificado. */
export function useLines(metric: Metric, period: Period | null) {
  const { data, failed, loading } = useJson<{ rows?: KpiRow[] }>(period && `/api/kpis?${new URLSearchParams({ ...period, step: "all" })}`);
  return useMemo(() => {
    const lines = (data?.rows ?? []).filter((r) => r.line_code && r[metric] != null)
      .sort((x, y) => clamp01(y[metric]) - clamp01(x[metric]));
    const weight = (r: KpiRow) => Math.max(1, r.planned_runtime_sec ?? 1);
    const total = lines.reduce((sum, r) => sum + weight(r), 0);
    return {
      lines, failed, loading, ready: !!data,
      value: lines.length ? lines.reduce((sum, r) => sum + clamp01(r[metric]) * weight(r), 0) / total : null,
      note: !lines.length ? null : lines.length === 1 ? `Línea ${lineCode(lines[0])}` : `${lines.length} líneas`,
    };
  }, [data, failed, loading, metric]);
}
