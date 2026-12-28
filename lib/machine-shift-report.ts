/** Resumen por turno/línea de métricas de máquina, no de flujo de la línea. */
export type TurnoResumenRow = {
  plant_id: string;
  shift_instance_id: string;
  line_code: string;
  shift_start: string;
  shift_end: string;
  production_machine_count: number;
  availability: number | null;
  performance: number | null;
  quality: number | null;
  oee: number | null;
  /** Buenas de la última máquina de la línea; null si no está indicada. */
  units_finished: number | null;
  units_total: number;
  units_good: number;
  units_scrap: number;
  planned_machine_min: number;
  run_machine_min: number;
  nonrun_machine_min: number;
  recorded_unplanned_machine_stop_min: number;
  recorded_unplanned_machine_event_count: number;
};

export type TurnoResumenSummary = {
  total_shifts: number;
  avg_availability: number | null;
  avg_performance: number | null;
  avg_quality: number | null;
  avg_oee: number | null;
  total_units_finished: number | null;
  total_units_total: number;
  total_units_good: number;
  total_units_scrap: number;
  total_planned_machine_min: number;
  total_run_machine_min: number;
  total_nonrun_machine_min: number;
  total_recorded_unplanned_machine_stop_min: number;
  total_recorded_unplanned_machine_event_count: number;
};

export function summarizeMachineShiftRows(rows: TurnoResumenRow[]): TurnoResumenSummary {
  const sum = (field: keyof TurnoResumenRow) => rows.reduce((acc, r) => acc + Number(r[field] ?? 0), 0);
  // Un turno sin tiempo planificado no tiene porcentaje: no cuenta como 0 %.
  const avg = (field: keyof TurnoResumenRow) => {
    const known = rows.filter((r) => r[field] !== null);
    return known.length ? sum(field) / known.length : null;
  };
  return {
    total_shifts: rows.length,
    avg_availability: avg("availability"),
    avg_performance: avg("performance"),
    avg_quality: avg("quality"),
    avg_oee: avg("oee"),
    total_units_finished: rows.some((r) => r.units_finished != null) ? sum("units_finished") : null,
    total_units_total: sum("units_total"),
    total_units_good: sum("units_good"),
    total_units_scrap: sum("units_scrap"),
    total_planned_machine_min: sum("planned_machine_min"),
    total_run_machine_min: sum("run_machine_min"),
    total_nonrun_machine_min: sum("nonrun_machine_min"),
    total_recorded_unplanned_machine_stop_min: sum("recorded_unplanned_machine_stop_min"),
    total_recorded_unplanned_machine_event_count: sum("recorded_unplanned_machine_event_count"),
  };
}
