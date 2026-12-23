# CORE-01 — definición anterior de las RPC de asignación (23/12/2026)

Respaldo de definiciones antes de corregir la fecha local. **No ejecutar** como migración: las versiones originales tienen acceso elevado y permisos amplios; cualquier reversión debe revisarse.

## liwa.assign_lines_to_today_shift(uuid,uuid,uuid[])
ACL original: `{=X/postgres,postgres=X/postgres,authenticated=X/postgres}`; SECURITY DEFINER: true.

```sql
CREATE OR REPLACE FUNCTION liwa.assign_lines_to_today_shift(p_org_id uuid, p_plant_id uuid, p_line_ids uuid[])
 RETURNS TABLE(si_id uuid, added_cnt integer, removed_cnt integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'liwa'
AS $function$
declare
  v_today        date := (now() at time zone 'Europe/Madrid')::date;
  v_template_id  uuid;
  v_si_id        uuid;
  v_added        integer := 0;
  v_removed      integer := 0;
  v_existing     uuid[] := '{}';
  v_line         uuid;
begin
  -- 1) Elegir una plantilla activa para esa org/planta.
  --    Regla simple: primera plantilla activa por hora de inicio.
  select t.id
  into v_template_id
  from liwa.shift_templates t
  where t.org_id   = p_org_id
    and t.plant_id = p_plant_id
    and t.is_active = true
  order by t.starts_at
  limit 1;

  if v_template_id is null then
    raise exception 'No active shift template found for org % and plant %', p_org_id, p_plant_id;
  end if;

  -- 2) Buscar o crear la shift_instance de HOY para esa org/planta/plantilla
  select si.id
  into v_si_id
  from liwa.shift_instances si
  where si.org_id      = p_org_id
    and si.plant_id    = p_plant_id
    and si.template_id = v_template_id
    and si.shift_date  = v_today
  limit 1;

  if not found then
    insert into liwa.shift_instances (org_id, plant_id, template_id, shift_date)
    values (p_org_id, p_plant_id, v_template_id, v_today)
    returning id into v_si_id;
  end if;

  -- 3) Leer líneas actualmente asociadas a esta plantilla en esta planta
  select coalesce(array_agg(stl.line_id), '{}')
  into v_existing
  from liwa.shift_template_lines stl
  where stl.org_id      = p_org_id
    and stl.plant_id    = p_plant_id
    and stl.template_id = v_template_id;

  if v_existing is null then
    v_existing := '{}';
  end if;

  v_added := 0;
  v_removed := 0;

  -- 4) Añadir nuevas líneas: están en p_line_ids pero no en v_existing
  if p_line_ids is not null then
    foreach v_line in array p_line_ids loop
      if v_line is null then
        continue;
      end if;

      if not (v_line = any(v_existing)) then
        insert into liwa.shift_template_lines (org_id, plant_id, template_id, line_id)
        values (p_org_id, p_plant_id, v_template_id, v_line)
        on conflict (template_id, line_id) do nothing;

        v_added := v_added + 1;
      end if;
    end loop;
  end if;

  -- 5) Eliminar líneas que ya no están seleccionadas:
  --    están en v_existing pero no en p_line_ids (o no hay p_line_ids)
  if v_existing is not null and array_length(v_existing, 1) is not null then
    foreach v_line in array v_existing loop
      if p_line_ids is null or array_length(p_line_ids, 1) is null or not (v_line = any(p_line_ids)) then
        delete from liwa.shift_template_lines
        where org_id      = p_org_id
          and plant_id    = p_plant_id
          and template_id = v_template_id
          and line_id     = v_line;

        v_removed := v_removed + 1;
      end if;
    end loop;
  end if;

  -- 6) Devolver id de la shift_instance + contadores de líneas
  return query
  select v_si_id as si_id,
         v_added as added_cnt,
         v_removed as removed_cnt;
end;
$function$;
```

## liwa.assign_lines_to_today_shift(uuid,uuid,uuid,uuid[])
ACL original: `predeterminada`; SECURITY DEFINER: true.

```sql
CREATE OR REPLACE FUNCTION liwa.assign_lines_to_today_shift(p_org_id uuid, p_plant_id uuid, p_template_id uuid, p_line_ids uuid[])
 RETURNS TABLE(si_id uuid, added_cnt integer, removed_cnt integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'liwa'
AS $function$
declare
  v_today        date := (now() at time zone 'Europe/Madrid')::date;
  v_template_id  uuid;
  v_si_id        uuid;
  v_added        integer := 0;
  v_removed      integer := 0;
  v_existing     uuid[] := '{}';
  v_line         uuid;
begin
  -- 0) Validar que la plantilla existe y pertenece a esa org/planta
  select t.id
  into v_template_id
  from liwa.shift_templates t
  where t.id      = p_template_id
    and t.org_id  = p_org_id
    and t.plant_id = p_plant_id
    and t.is_active = true
  limit 1;

  if v_template_id is null then
    raise exception 'Template % not found or inactive for org % and plant %',
      p_template_id, p_org_id, p_plant_id;
  end if;

  -- 1) Buscar o crear la shift_instance de HOY para esa org/planta/plantilla
  select si.id
  into v_si_id
  from liwa.shift_instances si
  where si.org_id      = p_org_id
    and si.plant_id    = p_plant_id
    and si.template_id = v_template_id
    and si.shift_date  = v_today
  limit 1;

  if not found then
    insert into liwa.shift_instances (org_id, plant_id, template_id, shift_date)
    values (p_org_id, p_plant_id, v_template_id, v_today)
    returning id into v_si_id;
  end if;

  -- 2) Leer líneas actualmente asociadas a esta plantilla en esta planta
  select coalesce(array_agg(stl.line_id), '{}')
  into v_existing
  from liwa.shift_template_lines stl
  where stl.org_id      = p_org_id
    and stl.plant_id    = p_plant_id
    and stl.template_id = v_template_id;

  if v_existing is null then
    v_existing := '{}';
  end if;

  v_added := 0;
  v_removed := 0;

  -- 3) Añadir nuevas líneas: están en p_line_ids pero no en v_existing
  if p_line_ids is not null then
    foreach v_line in array p_line_ids loop
      if v_line is null then
        continue;
      end if;

      if not (v_line = any(v_existing)) then
        insert into liwa.shift_template_lines (org_id, plant_id, template_id, line_id)
        values (p_org_id, p_plant_id, v_template_id, v_line)
        on conflict (template_id, line_id) do nothing;

        v_added := v_added + 1;
      end if;
    end loop;
  end if;

  -- 4) Eliminar líneas que ya no están seleccionadas:
  --    están en v_existing pero no en p_line_ids (o no hay p_line_ids)
  if v_existing is not null and array_length(v_existing, 1) is not null then
    foreach v_line in array v_existing loop
      if p_line_ids is null
         or array_length(p_line_ids, 1) is null
         or not (v_line = any(p_line_ids))
      then
        delete from liwa.shift_template_lines
        where org_id      = p_org_id
          and plant_id    = p_plant_id
          and template_id = v_template_id
          and line_id     = v_line;

        v_removed := v_removed + 1;
      end if;
    end loop;
  end if;

  -- 5) Devolver id de la shift_instance + contadores de líneas
  return query
  select v_si_id as si_id,
         v_added as added_cnt,
         v_removed as removed_cnt;
end;
$function$;
```
