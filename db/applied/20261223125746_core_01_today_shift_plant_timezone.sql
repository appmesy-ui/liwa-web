-- CORE-01 — fecha local por planta para las dos RPC existentes.
-- No modifica el histórico. El único caller del repositorio usa el cliente del servidor.
BEGIN;
SET LOCAL TIME ZONE 'UTC';
SET LOCAL lock_timeout = '4s';
CREATE OR REPLACE FUNCTION liwa.assign_lines_to_today_shift(p_org_id uuid, p_plant_id uuid, p_line_ids uuid[])
 RETURNS TABLE(si_id uuid, added_cnt integer, removed_cnt integer)
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path TO 'pg_catalog', 'liwa'
AS $function$
declare
  v_today        date;
  v_timezone     text;
  v_template_id  uuid;
  v_si_id        uuid;
  v_added        integer := 0;
  v_removed      integer := 0;
  v_existing     uuid[] := '{}';
  v_line         uuid;
begin
  -- La fecha de operación pertenece a la planta, no al navegador ni a Madrid.
  select p.timezone into v_timezone from liwa.plants p
    where p.id = p_plant_id and p.org_id = p_org_id;
  if v_timezone is null then
    raise exception 'Configura la zona horaria IANA de la planta antes de asignar turnos.';
  end if;
  v_today := (now() at time zone v_timezone)::date;

  -- Nunca aceptar líneas de otra planta, incluso en llamadas internas.
  if exists (
    select 1 from unnest(coalesce(p_line_ids, '{}'::uuid[])) as u(line_id)
    where u.line_id is not null and not exists (
      select 1 from liwa.lines l where l.id = u.line_id
        and l.org_id = p_org_id and l.plant_id = p_plant_id
    )
  ) then raise exception 'Las líneas no pertenecen a la planta/organización solicitada.'; end if;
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

CREATE OR REPLACE FUNCTION liwa.assign_lines_to_today_shift(p_org_id uuid, p_plant_id uuid, p_template_id uuid, p_line_ids uuid[])
 RETURNS TABLE(si_id uuid, added_cnt integer, removed_cnt integer)
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path TO 'pg_catalog', 'liwa'
AS $function$
declare
  v_today        date;
  v_timezone     text;
  v_template_id  uuid;
  v_si_id        uuid;
  v_added        integer := 0;
  v_removed      integer := 0;
  v_existing     uuid[] := '{}';
  v_line         uuid;
begin
  -- La fecha de operación pertenece a la planta, no al navegador ni a Madrid.
  select p.timezone into v_timezone from liwa.plants p
    where p.id = p_plant_id and p.org_id = p_org_id;
  if v_timezone is null then
    raise exception 'Configura la zona horaria IANA de la planta antes de asignar turnos.';
  end if;
  v_today := (now() at time zone v_timezone)::date;

  -- Nunca aceptar líneas de otra planta, incluso en llamadas internas.
  if exists (
    select 1 from unnest(coalesce(p_line_ids, '{}'::uuid[])) as u(line_id)
    where u.line_id is not null and not exists (
      select 1 from liwa.lines l where l.id = u.line_id
        and l.org_id = p_org_id and l.plant_id = p_plant_id
    )
  ) then raise exception 'Las líneas no pertenecen a la planta/organización solicitada.'; end if;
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

REVOKE EXECUTE ON FUNCTION liwa.assign_lines_to_today_shift(uuid,uuid,uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION liwa.assign_lines_to_today_shift(uuid,uuid,uuid[]) TO service_role;
REVOKE EXECUTE ON FUNCTION liwa.assign_lines_to_today_shift(uuid,uuid,uuid,uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION liwa.assign_lines_to_today_shift(uuid,uuid,uuid,uuid[]) TO service_role;
-- Prueba real con las credenciales de base del servidor, revertida internamente.
SET LOCAL ROLE service_role;
DO $$
DECLARE p record; t record; r record; original_shifts bigint; original_template_lines bigint; original_instance_lines bigint; keep_lines uuid[];
BEGIN
  SELECT count(*) INTO original_shifts FROM liwa.shift_instances;
  SELECT count(*) INTO original_template_lines FROM liwa.shift_template_lines;
  SELECT count(*) INTO original_instance_lines FROM liwa.shift_instance_lines;
  SELECT id, org_id, timezone INTO STRICT p FROM liwa.plants WHERE timezone IS NOT NULL ORDER BY id LIMIT 1;
  SELECT id INTO STRICT t FROM liwa.shift_templates WHERE plant_id=p.id AND org_id=p.org_id AND is_active ORDER BY starts_at,id LIMIT 1;
  SELECT coalesce(array_agg(line_id),'{}'::uuid[]) INTO keep_lines FROM liwa.shift_template_lines
    WHERE plant_id=p.id AND org_id=p.org_id AND template_id=t.id;
  BEGIN
    SELECT * INTO STRICT r FROM liwa.assign_lines_to_today_shift(p.org_id,p.id,t.id,keep_lines);
    IF NOT EXISTS (SELECT 1 FROM liwa.shift_instances s WHERE s.id=r.si_id AND s.shift_date=(now() AT TIME ZONE p.timezone)::date) THEN
      RAISE EXCEPTION 'CORE01: fecha local incorrecta en firma de cuatro parámetros';
    END IF;
    SELECT * INTO STRICT r FROM liwa.assign_lines_to_today_shift(p.org_id,p.id,keep_lines);
    IF NOT EXISTS (SELECT 1 FROM liwa.shift_instances s WHERE s.id=r.si_id AND s.shift_date=(now() AT TIME ZONE p.timezone)::date) THEN
      RAISE EXCEPTION 'CORE01: fecha local incorrecta en firma de tres parámetros';
    END IF;
    RAISE EXCEPTION 'CORE01_RPC_TEST_ROLLBACK';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'CORE01_RPC_TEST_ROLLBACK' THEN RAISE; END IF;
  END;
  IF (SELECT count(*) FROM liwa.shift_instances)<>original_shifts OR (SELECT count(*) FROM liwa.shift_template_lines)<>original_template_lines OR (SELECT count(*) FROM liwa.shift_instance_lines)<>original_instance_lines THEN
    RAISE EXCEPTION 'CORE01: prueba de asignación no revertida';
  END IF;
  IF (timestamptz '2026-07-15 02:00:00+00' AT TIME ZONE 'America/Panama')::date<>date '2026-07-14' OR
     (timestamptz '2026-07-15 02:00:00+00' AT TIME ZONE 'Europe/Madrid')::date<>date '2026-07-15' THEN
     RAISE EXCEPTION 'CORE01: prueba de fecha local falló';
  END IF;
END $$;
RESET ROLE;
COMMIT;
