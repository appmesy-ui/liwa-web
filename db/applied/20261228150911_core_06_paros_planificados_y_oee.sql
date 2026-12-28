-- CORE-06: al clasificar un paro, su causa decide si es planificado. Antes solo se
-- guardaba la causa y los informes que leen events.is_planned no se enteraban.
-- Regla (28-dic-2026): un paro planificado no descuenta del OEE; uno no planificado, sí.
-- Al ser un trigger, no vuelve a disparar la clasificación automática de microparos,
-- que desharía la causa elegida en un paro corto.
create or replace function liwa.fn_events_planned_from_cause()
returns trigger
language plpgsql
set search_path to ''
as $function$
declare
  v_planned boolean;
begin
  select t.is_planned into v_planned
  from liwa.taxonomy_nodes t
  where t.id = new.taxonomy_node_id and t.org_id = new.org_id;
  if found then
    new.is_planned := v_planned;
  end if;
  return new;
end;
$function$;

revoke all on function liwa.fn_events_planned_from_cause() from public, anon, authenticated;

drop trigger if exists trg_events_planned_from_cause on liwa.events;
create trigger trg_events_planned_from_cause
  before update of taxonomy_node_id on liwa.events
  for each row
  when (new.taxonomy_node_id is not null)
  execute function liwa.fn_events_planned_from_cause();

-- Paros ya clasificados con una causa planificada.
update liwa.events e
set is_planned = true
from liwa.taxonomy_nodes t
where t.id = e.taxonomy_node_id
  and t.is_planned
  and not e.is_planned;

-- El tiempo planificado de cada máquina descuenta sus paros planificados y los de su
-- línea. Los tramos se unen antes de medirlos y solo cuentan dentro de la producción
-- planificada: un rato apuntado en el calendario y además clasificado se resta una vez.
create or replace view liwa.v_oee_by_shift
with (security_invoker = true) as
with prod as (
  select p.org_id, p.plant_id, p.shift_instance_id, p.line_id, p.machine_id,
         sum(coalesce(p.good_units, 0)) as good_units,
         sum(coalesce(p.scrap_units, 0)) as scrap_units,
         coalesce(avg(nullif(p.ideal_cycle_s, 0::numeric)), 0::numeric) as ideal_cycle_s,
         sum(coalesce(p.run_time_s, 0)) as run_time_s_sum
  from liwa.production p
  group by p.org_id, p.plant_id, p.shift_instance_id, p.line_id, p.machine_id
), with_shift as (
  select pr.*,
         greatest(
           coalesce(spr.planned_runtime_sec::bigint,
                    greatest(extract(epoch from (sir.ends_at - sir.starts_at)), 0::numeric)::bigint)
           - coalesce(st.stop_s, 0), 0)::bigint as planned_time_s
  from prod pr
  left join liwa.v_shift_instances_resolved sir on sir.shift_instance_id = pr.shift_instance_id
  left join liwa.v_shift_planned_runtime spr
    on spr.shift_instance_id = pr.shift_instance_id and spr.line_id = pr.line_id
  left join lateral (
    select round(sum(extract(epoch from (upper(r) - lower(r)))))::bigint as stop_s
    from unnest(
      (select range_agg(tstzrange(e.started_at, e.ended_at, '[)'))
       from liwa.events e
       where e.is_planned
         and e.org_id = pr.org_id
         and e.plant_id = pr.plant_id
         and e.started_at < sir.ends_at
         and e.ended_at > sir.starts_at
         and (e.machine_id = pr.machine_id or (e.machine_id is null and e.line_id = pr.line_id)))
      * tstzmultirange(tstzrange(sir.starts_at, sir.ends_at, '[)'))
      * coalesce(
          (select range_agg(tstzrange(w.start_ts, w.end_ts, '[)'))
           from liwa.planned_windows w
           where w.line_id = pr.line_id
             and w.motivo = 'Producción planificada'
             and w.start_ts < sir.ends_at
             and w.end_ts > sir.starts_at),
          tstzmultirange(tstzrange(null, null)))
    ) r
  ) st on true
), with_components as (
  select ws.*,
         least(coalesce(ws.run_time_s_sum, 0::bigint), coalesce(ws.planned_time_s, 0::bigint)) as run_time_effective,
         case when (coalesce(ws.good_units, 0::bigint) + coalesce(ws.scrap_units, 0::bigint)) > 0
              then ws.good_units::numeric / (ws.good_units + ws.scrap_units)::numeric
         end as quality
  from with_shift ws
), with_ap as (
  select wc.*,
         case when wc.planned_time_s > 0
              then wc.run_time_effective::numeric / wc.planned_time_s::numeric
         end as availability,
         case when wc.run_time_effective > 0 and coalesce(wc.ideal_cycle_s, 0::numeric) > 0::numeric
              then ((coalesce(wc.good_units, 0::bigint) + coalesce(wc.scrap_units, 0::bigint))::numeric * wc.ideal_cycle_s)
                   / wc.run_time_effective::numeric
         end as performance
  from with_components wc
)
select org_id, plant_id, shift_instance_id, line_id, machine_id, good_units, scrap_units,
       planned_time_s, run_time_effective as run_time_s, ideal_cycle_s, quality, performance, availability,
       case when quality is not null and performance is not null and availability is not null
            then quality * performance * availability
       end as oee
from with_ap;
