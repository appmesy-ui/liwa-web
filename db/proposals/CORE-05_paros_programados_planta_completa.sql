-- CORE-05: un turno de planta completa no tiene filas en shift_instance_lines, y
-- esta vista ignoraba sus ventanas de "Producción planificada". Ahora un turno sin
-- líneas usa las de su planta. Los turnos con líneas dan el mismo resultado.
create or replace view liwa.v_shift_planned_runtime
with (security_invoker = true) as
with r_shift_line as (
  select sir.shift_instance_id, sil.line_id, sir.org_id, sir.plant_id, sir.template_id,
         sir.shift_date, sir.template_name, sir.starts_at, sir.ends_at
  from liwa.shift_instance_lines sil
  join liwa.v_shift_instances_resolved sir on sir.shift_instance_id = sil.shift_instance_id
  union all
  select sir.shift_instance_id, l.id, sir.org_id, sir.plant_id, sir.template_id,
         sir.shift_date, sir.template_name, sir.starts_at, sir.ends_at
  from liwa.v_shift_instances_resolved sir
  join liwa.lines l on l.plant_id = sir.plant_id and l.org_id = sir.org_id
  where not exists (
    select 1 from liwa.shift_instance_lines sil where sil.shift_instance_id = sir.shift_instance_id
  )
), r_overlap as (
  select r.*, extract(epoch from (least(r.ends_at, w.end_ts) - greatest(r.starts_at, w.start_ts))) as overlap_sec
  from r_shift_line r
  join liwa.v_planned_windows_norm w
    on w.line_id = r.line_id
   and w.motivo = 'Producción planificada'
   and w.end_ts > r.starts_at
   and w.start_ts < r.ends_at
)
select shift_instance_id, line_id, org_id, plant_id, template_id, shift_date, template_name, starts_at, ends_at,
       sum(overlap_sec) as planned_runtime_sec,
       sum(overlap_sec) / 60.0 as planned_runtime_min,
       sum(overlap_sec) / 3600.0 as planned_runtime_h
from r_overlap
group by shift_instance_id, line_id, org_id, plant_id, template_id, shift_date, template_name, starts_at, ends_at;
