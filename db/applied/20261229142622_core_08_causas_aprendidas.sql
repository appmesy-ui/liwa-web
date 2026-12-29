-- CORE-08: LIWA recuerda qué causa da la planta a cada texto que manda una máquina
-- ("Avería de una válvula de llenado" = "Avería mecánica"). Lo aprendido es de una planta
-- de una empresa, y lo enseña o corrige quien puede clasificar sus paros.
-- No toca la regla de los microparos ni el cálculo del OEE.

-- Igual que plainText() en lib/machine-cause.ts: sin acentos, mayúsculas ni espacios de más.
create or replace function liwa.machine_text_key(p_text text)
returns text
language sql
immutable
set search_path to ''
as $function$
  select lower(btrim(regexp_replace(
    regexp_replace(normalize(coalesce(p_text, ''), NFD), '[\u0300-\u036f]', '', 'g'), '\s+', ' ', 'g')));
$function$;

create table if not exists liwa.machine_cause_rules (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references liwa.orgs(id) on delete cascade,
  plant_id uuid not null references liwa.plants(id) on delete cascade,
  said text not null check (length(said) between 1 and 200),
  said_key text not null generated always as (liwa.machine_text_key(said)) stored,
  taxonomy_node_id uuid not null references liwa.taxonomy_nodes(id) on delete cascade,
  taught_by uuid default auth.uid() references auth.users(id) on delete set null,
  taught_at timestamptz not null default now(),
  unique (plant_id, said_key)
);
create index if not exists machine_cause_rules_org_idx on liwa.machine_cause_rules (org_id);
create index if not exists machine_cause_rules_node_idx on liwa.machine_cause_rules (taxonomy_node_id);

alter table liwa.machine_cause_rules enable row level security;
revoke all on liwa.machine_cause_rules from public, anon;
grant select, insert, update, delete on liwa.machine_cause_rules to authenticated;
grant all on liwa.machine_cause_rules to service_role;

drop policy if exists mcr_select on liwa.machine_cause_rules;
create policy mcr_select on liwa.machine_cause_rules for select to authenticated
  using (liwa.is_org_member(org_id) or liwa.is_plant_member(plant_id));

drop policy if exists mcr_insert on liwa.machine_cause_rules;
create policy mcr_insert on liwa.machine_cause_rules for insert to authenticated
  with check (
    (liwa.is_org_admin(org_id) or liwa.has_plant_role(plant_id, array['plant_manager', 'supervisor', 'operator']))
    and exists (select 1 from liwa.taxonomy_nodes t
                where t.id = machine_cause_rules.taxonomy_node_id and t.org_id = machine_cause_rules.org_id));

drop policy if exists mcr_update on liwa.machine_cause_rules;
create policy mcr_update on liwa.machine_cause_rules for update to authenticated
  using (liwa.is_org_admin(org_id) or liwa.has_plant_role(plant_id, array['plant_manager', 'supervisor', 'operator']))
  with check (
    (liwa.is_org_admin(org_id) or liwa.has_plant_role(plant_id, array['plant_manager', 'supervisor', 'operator']))
    and exists (select 1 from liwa.taxonomy_nodes t
                where t.id = machine_cause_rules.taxonomy_node_id and t.org_id = machine_cause_rules.org_id));

drop policy if exists mcr_delete on liwa.machine_cause_rules;
create policy mcr_delete on liwa.machine_cause_rules for delete to authenticated
  using (liwa.is_org_admin(org_id) or liwa.has_plant_role(plant_id, array['plant_manager', 'supervisor', 'operator']));

drop trigger if exists zz_same_org on liwa.machine_cause_rules;
create trigger zz_same_org before insert or update on liwa.machine_cause_rules
  for each row execute function liwa.fn_check_same_org();

-- Enseña (o corrige) la causa de un texto y la aplica a los paros pendientes que lo
-- traen; al corregir, también a los que tenían la causa anterior. Devuelve cuántos paros
-- ha cambiado. Con los permisos de quien la llama.
create or replace function liwa.teach_machine_cause(p_plant_id uuid, p_said text, p_taxonomy_node_id uuid)
returns integer
language plpgsql
set search_path to ''
as $function$
declare
  v_said text := btrim(regexp_replace(coalesce(p_said, ''), '\s+', ' ', 'g'));
  v_key text := liwa.machine_text_key(p_said);
  v_org uuid;
  v_planned boolean;
  v_old uuid;
  v_changed integer;
begin
  select p.org_id into v_org from liwa.plants p where p.id = p_plant_id;
  select t.is_planned into v_planned
  from liwa.taxonomy_nodes t
  where t.id = p_taxonomy_node_id and t.org_id = v_org
    and (t.plant_id is null or t.plant_id = p_plant_id)
    and t.is_active and t.parent_id is not null and not t.requires_detail
    and not exists (select 1 from liwa.taxonomy_nodes c where c.parent_id = t.id);
  if v_org is null or v_planned is null or v_key = '' then
    raise exception 'Esa causa no se puede recordar.' using errcode = '22023';
  end if;

  select r.taxonomy_node_id into v_old
  from liwa.machine_cause_rules r
  where r.plant_id = p_plant_id and r.said_key = v_key;
  -- Pasar de no planificado a planificado cambiaría el OEE de golpe: eso se decide paro a paro.
  if v_old is not null and exists (
    select 1 from liwa.taxonomy_nodes t where t.id = v_old and t.is_planned <> v_planned) then
    raise exception 'La causa nueva debe ser del mismo tipo, planificada o no planificada.' using errcode = '22023';
  end if;

  insert into liwa.machine_cause_rules as r (org_id, plant_id, said, taxonomy_node_id)
  values (v_org, p_plant_id, left(v_said, 200), p_taxonomy_node_id)
  on conflict (plant_id, said_key) do update
    set taxonomy_node_id = excluded.taxonomy_node_id, taught_by = auth.uid(), taught_at = now();

  update liwa.events e
  set taxonomy_node_id = p_taxonomy_node_id, status = 'classified', classified_at = now()
  where e.org_id = v_org and e.plant_id = p_plant_id
    and e.source in ('auto', 'api') and not e.startup_gap
    and e.is_planned = v_planned
    and ((e.status = 'pending' and (e.is_planned or e.duration_s > 300)
          and liwa.machine_text_key(e.notes) = v_key)
      -- La nota de quien clasificó va detrás del texto de la máquina: "texto · nota".
      or (e.status = 'classified' and e.taxonomy_node_id = v_old and v_old <> p_taxonomy_node_id
          and (liwa.machine_text_key(e.notes) = v_key
            or starts_with(liwa.machine_text_key(e.notes), v_key || ' · '))));
  get diagnostics v_changed = row_count;
  return v_changed;
end;
$function$;

revoke all on function liwa.teach_machine_cause(uuid, text, uuid) from public, anon;
grant execute on function liwa.teach_machine_cause(uuid, text, uuid) to authenticated, service_role;
revoke all on function liwa.machine_text_key(text) from public, anon;
grant execute on function liwa.machine_text_key(text) to authenticated, service_role;
