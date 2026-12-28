-- CORE-06: al clasificar un paro, su causa decide si es planificado. Antes solo se
-- guardaba la causa y los informes que leen events.is_planned no se enteraban.
-- No afecta al OEE: v_oee_by_shift no usa los paros.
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
