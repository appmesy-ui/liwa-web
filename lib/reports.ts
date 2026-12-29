import type { TurnoResumenRow } from "./machine-shift-report.ts";

export type StopRow = {
  id: string; plant_id?: string | null; line_code?: string | null; machine_code?: string | null; machine_name?: string | null;
  started_at: string; ended_at: string | null; duration_min: number | null; is_planned: boolean | null; status: string | null;
  level1?: string | null; level2?: string | null; level3?: string | null; notes?: string | null;
};

export function summarizeStops(rows: StopRow[]) {
  const minutes = (planned: boolean) => rows.reduce((t, r) => t + (r.is_planned === planned ? r.duration_min ?? 0 : 0), 0);
  return { count: rows.length, unplanned: minutes(false), planned: minutes(true), pending: rows.filter((r) => r.status === "pending").length };
}

export const shiftsCsv = (rows: TurnoResumenRow[], timezone: string): unknown[][] => [
  ["plant_id", "plant_timezone", "line_code", "shift_instance_id", "production_machine_count", "shift_start", "shift_end",
    "availability_machine_aggregate_provisional", "performance_machine_aggregate_provisional", "quality_machine_aggregate_provisional",
    "oee_machine_aggregate_provisional", "units_finished_line", "units_good_machine_counts", "units_scrap_machine_counts",
    "units_total_machine_counts", "planned_machine_min", "run_machine_min", "nonrun_machine_min",
    "recorded_unplanned_machine_stop_min", "recorded_unplanned_machine_event_count"],
  ...rows.map((r) => [r.plant_id, timezone, r.line_code, r.shift_instance_id, r.production_machine_count, r.shift_start, r.shift_end,
    r.availability, r.performance, r.quality, r.oee, r.units_finished, r.units_good, r.units_scrap, r.units_total,
    r.planned_machine_min, r.run_machine_min, r.nonrun_machine_min, r.recorded_unplanned_machine_stop_min, r.recorded_unplanned_machine_event_count]),
];

export const stopsCsv = (rows: StopRow[], timezone: string): unknown[][] => [
  ["id", "plant_id", "plant_timezone", "line_code", "machine_code", "machine_name", "started_at", "ended_at", "duration_min",
    "is_planned", "status", "level1", "level2", "level3", "notes"],
  ...rows.map((r) => [r.id, r.plant_id, timezone, r.line_code, r.machine_code, r.machine_name, r.started_at, r.ended_at, r.duration_min,
    r.is_planned == null ? "" : r.is_planned ? "planned" : "unplanned", r.status, r.level1, r.level2, r.level3, r.notes]),
];
