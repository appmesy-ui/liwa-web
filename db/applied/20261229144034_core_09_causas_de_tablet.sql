-- CORE-09: qué causas ofrece la tablet de cada máquina, y en qué orden.
-- El árbol de causas sigue siendo uno solo; esto solo elige los botones. Sin filas para
-- una máquina, la tablet ofrece las que más se han usado en ella.
-- No toca paros, microparos ni el cálculo del OEE.

create table if not exists liwa.tablet_causes (
  machine_id uuid not null references liwa.machines(id) on delete cascade,
  taxonomy_node_id uuid not null references liwa.taxonomy_nodes(id) on delete cascade,
  org_id uuid not null references liwa.orgs(id) on delete cascade,
  position smallint not null check (position between 1 and 5),
  primary key (machine_id, taxonomy_node_id)
);
create index if not exists tablet_causes_org_idx on liwa.tablet_causes (org_id);
create index if not exists tablet_causes_node_idx on liwa.tablet_causes (taxonomy_node_id);

alter table liwa.tablet_causes enable row level security;
revoke all on liwa.tablet_causes from public, anon;
grant select, insert, update, delete on liwa.tablet_causes to authenticated;
grant all on liwa.tablet_causes to service_role;

drop policy if exists tablet_causes_select on liwa.tablet_causes;
create policy tablet_causes_select on liwa.tablet_causes for select to authenticated
  using (liwa.is_org_member(org_id));

-- Las cambia quien puede cambiar el árbol de causas: administrador o responsable de planta.
drop policy if exists tablet_causes_write on liwa.tablet_causes;
create policy tablet_causes_write on liwa.tablet_causes for all to authenticated
  using (liwa.is_org_admin(org_id) or exists (
    select 1 from liwa.machines m where m.id = tablet_causes.machine_id
      and liwa.has_plant_role(m.plant_id, array['plant_manager'])))
  with check (
    (liwa.is_org_admin(org_id) or exists (
      select 1 from liwa.machines m where m.id = tablet_causes.machine_id
        and liwa.has_plant_role(m.plant_id, array['plant_manager'])))
    and exists (select 1 from liwa.taxonomy_nodes t
                where t.id = tablet_causes.taxonomy_node_id and t.org_id = tablet_causes.org_id));

drop trigger if exists zz_same_org on liwa.tablet_causes;
create trigger zz_same_org before insert or update on liwa.tablet_causes
  for each row execute function liwa.fn_check_same_org();

-- Cambia de una vez los botones de una máquina, en el orden recibido. Lista vacía:
-- vuelve a elegirlos LIWA. Con los permisos de quien la llama.
create or replace function liwa.set_tablet_causes(p_machine_id uuid, p_causes uuid[])
returns integer
language plpgsql
set search_path to ''
as $function$
declare
  v_org uuid;
  v_plant uuid;
  v_count integer;
begin
  select m.org_id, m.plant_id into v_org, v_plant from liwa.machines m where m.id = p_machine_id;
  if v_org is null or not (liwa.is_org_admin(v_org) or liwa.has_plant_role(v_plant, array['plant_manager'])) then
    raise exception 'No tienes permiso para cambiar las causas de esta máquina.' using errcode = '42501';
  end if;
  delete from liwa.tablet_causes c where c.machine_id = p_machine_id;
  insert into liwa.tablet_causes (machine_id, taxonomy_node_id, org_id, position)
  select p_machine_id, x.id, v_org, x.n from unnest(p_causes) with ordinality as x(id, n);
  get diagnostics v_count = row_count;
  return v_count;
end;
$function$;
revoke all on function liwa.set_tablet_causes(uuid, uuid[]) from public, anon;
grant execute on function liwa.set_tablet_causes(uuid, uuid[]) to authenticated, service_role;
