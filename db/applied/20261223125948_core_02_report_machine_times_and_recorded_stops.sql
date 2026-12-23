-- CORE-02 — tiempos de máquina y paros registrados; no redefine el OEE de línea.
-- Vista nueva sólo para el backend: no cambia la vista anterior ni los registros.
BEGIN;
SET LOCAL TIME ZONE 'UTC';
SET LOCAL lock_timeout = '4s';
CREATE VIEW liwa.v_reporting_shift_summary_v2 WITH (security_invoker = true) AS
WITH machine_base AS (
  SELECT o.org_id, o.plant_id, o.shift_instance_id, o.line_id,
         count(*)::integer AS production_machine_count,
         sum(coalesce(o.good_units,0)) AS units_good,
         sum(coalesce(o.scrap_units,0)) AS units_scrap,
         sum(coalesce(o.good_units,0)+coalesce(o.scrap_units,0)) AS units_total,
         sum(coalesce(o.planned_time_s,0))::numeric AS planned_machine_sec,
         sum(coalesce(o.run_time_s,0))::numeric AS run_machine_sec,
         sum(coalesce(o.planned_time_s,0)-coalesce(o.run_time_s,0))::numeric AS nonrun_machine_sec,
         sum(coalesce(o.availability,0)*coalesce(o.planned_time_s,0)::numeric)
           / nullif(sum(coalesce(o.planned_time_s,0)),0) AS availability,
         sum(coalesce(o.performance,0)*coalesce(o.planned_time_s,0)::numeric)
           / nullif(sum(coalesce(o.planned_time_s,0)),0) AS performance,
         sum(coalesce(o.quality,0)*coalesce(o.planned_time_s,0)::numeric)
           / nullif(sum(coalesce(o.planned_time_s,0)),0) AS quality
    FROM liwa.v_oee_by_shift o
    JOIN liwa.machines m ON m.id=o.machine_id AND m.line_id=o.line_id AND m.org_id=o.org_id
    GROUP BY o.org_id,o.plant_id,o.shift_instance_id,o.line_id
), spans AS (
  SELECT e.org_id,e.plant_id,e.shift_instance_id,e.line_id,e.machine_id,
         tstzrange(greatest(e.started_at,s.starts_at),least(e.ended_at,s.ends_at),'[)') AS span
    FROM liwa.events e
    JOIN liwa.shift_instances s
      ON s.id=e.shift_instance_id AND s.org_id=e.org_id AND s.plant_id=e.plant_id
    JOIN liwa.machines m ON m.id=e.machine_id AND m.line_id=e.line_id AND m.org_id=e.org_id
    JOIN liwa.lines l ON l.id=e.line_id AND l.org_id=e.org_id AND l.plant_id=e.plant_id
    WHERE e.is_planned IS FALSE AND e.ended_at IS NOT NULL
      AND greatest(e.started_at,s.starts_at)<least(e.ended_at,s.ends_at)
), machine_stops AS (
  SELECT org_id,plant_id,shift_instance_id,line_id,machine_id,
         range_agg(span) AS spans, count(*)::integer AS event_count
    FROM spans GROUP BY org_id,plant_id,shift_instance_id,line_id,machine_id
), stop_totals AS (
  SELECT org_id,plant_id,shift_instance_id,line_id,
         sum((SELECT sum(extract(epoch FROM upper(r)-lower(r))) FROM unnest(spans) r))::numeric AS recorded_unplanned_machine_stop_sec,
         sum(event_count)::integer AS recorded_unplanned_machine_event_count
    FROM machine_stops GROUP BY org_id,plant_id,shift_instance_id,line_id
)
SELECT b.org_id,b.plant_id,b.shift_instance_id,b.line_id,l.code AS line_code,
       s.shift_date,s.starts_at AS shift_start,s.ends_at AS shift_end,
       b.production_machine_count,
       b.units_good,b.units_scrap,b.units_total,
       b.planned_machine_sec,b.run_machine_sec,b.nonrun_machine_sec,
       coalesce(t.recorded_unplanned_machine_stop_sec,0::numeric) AS recorded_unplanned_machine_stop_sec,
       coalesce(t.recorded_unplanned_machine_event_count,0) AS recorded_unplanned_machine_event_count,
       b.availability,b.performance,b.quality,
       b.availability*b.performance*b.quality AS oee
  FROM machine_base b
  JOIN liwa.shift_instances s ON s.id=b.shift_instance_id AND s.org_id=b.org_id AND s.plant_id=b.plant_id
  JOIN liwa.lines l ON l.id=b.line_id AND l.org_id=b.org_id AND l.plant_id=b.plant_id
  LEFT JOIN stop_totals t ON t.org_id=b.org_id AND t.plant_id=b.plant_id AND t.shift_instance_id=b.shift_instance_id AND t.line_id=b.line_id;
REVOKE ALL ON liwa.v_reporting_shift_summary_v2 FROM PUBLIC, anon, authenticated;
GRANT SELECT ON liwa.v_reporting_shift_summary_v2 TO service_role;
COMMENT ON VIEW liwa.v_reporting_shift_summary_v2 IS 'Resumen turno/línea de métricas agregadas de máquinas con producción; paros cerrados no planificados, recortados al turno asociado y unidos por máquina. No equivale al paro ni al OEE de línea.';

-- Validación de regresión: comparar KPI y unidades contra la vista anterior.
DO $$
DECLARE n1 bigint; n2 bigint; minutes numeric;
BEGIN
  SELECT count(*) INTO n1 FROM liwa.v_reporting_shift_summary;
  SELECT count(*) INTO n2 FROM liwa.v_reporting_shift_summary_v2;
  IF n1<>n2 OR EXISTS (
    SELECT 1 FROM liwa.v_reporting_shift_summary_v2 v 
      LEFT JOIN liwa.v_reporting_shift_summary old ON old.org_id=v.org_id 
      AND old.plant_id=v.plant_id AND old.line_id=v.line_id 
      AND old.shift_start=v.shift_start AND old.shift_end=v.shift_end
      WHERE old.line_id IS NULL OR v.units_total IS DISTINCT FROM old.units_total 
        OR v.units_good IS DISTINCT FROM old.units_good OR v.units_scrap IS DISTINCT FROM old.units_scrap
        OR v.availability IS DISTINCT FROM old.availability OR v.performance IS DISTINCT FROM old.performance 
        OR v.quality IS DISTINCT FROM old.quality OR v.oee IS DISTINCT FROM old.oee
        OR v.planned_machine_sec IS DISTINCT FROM v.run_machine_sec+v.nonrun_machine_sec
        OR v.nonrun_machine_sec<0 OR v.recorded_unplanned_machine_stop_sec<0
  ) THEN RAISE EXCEPTION 'CORE02: regresión o tiempos incoherentes'; END IF;

  -- Un turno de 480 min. Máquina A: dos eventos que se solapan y se
  -- recortan; máquina B: simultáneo. 10+10=20 min-máquina, no 20 de línea.
  WITH raw(machine,started_at,ended_at) AS (VALUES
    ('A',timestamptz '2026-07-15 05:55Z',timestamptz '2026-07-15 06:07Z'),
    ('A',timestamptz '2026-07-15 06:05Z',timestamptz '2026-07-15 06:10Z'),
    ('B',timestamptz '2026-07-15 06:00Z',timestamptz '2026-07-15 06:10Z')
  ), merged AS (
    SELECT machine,range_agg(tstzrange(greatest(started_at,timestamptz '2026-07-15 06:00Z'),
       least(ended_at,timestamptz '2026-07-15 14:00Z'),'[)')) AS ranges
    FROM raw GROUP BY machine
  )
  SELECT sum(extract(epoch FROM upper(r)-lower(r)))/60 INTO minutes FROM merged CROSS JOIN LATERAL unnest(ranges) r;
  IF minutes IS DISTINCT FROM 20::numeric THEN RAISE EXCEPTION 'CORE02: prueba de recorte/solape falló'; END IF;
END $$;
-- Validar acceso con el mismo rol que usa el servidor.
SET LOCAL ROLE service_role;
DO $$ BEGIN PERFORM count(*) FROM liwa.v_reporting_shift_summary_v2; END $$;
RESET ROLE;
COMMIT;
