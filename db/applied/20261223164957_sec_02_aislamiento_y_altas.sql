-- LIWA SEC-02 — cada cuenta solo ve y cambia los datos de su empresa; altas e invitaciones.
BEGIN;
SET LOCAL lock_timeout = '4s';

-- 1) Pertenencia: una única definición, y siempre con la membresía activa.
CREATE OR REPLACE FUNCTION liwa.is_org_member(p_org uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'liwa','public' SET row_security TO 'off' AS $$
  select exists(select 1 from liwa.org_members m
    where m.org_id = p_org and m.user_id = auth.uid() and m.status = 'active')
$$;
CREATE OR REPLACE FUNCTION liwa.is_member(p_org uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$ select liwa.is_org_member(p_org) $$;
CREATE OR REPLACE FUNCTION liwa.is_org_admin(p_org uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'liwa','public' SET row_security TO 'off' AS $$
  select exists(select 1 from liwa.org_members m
    where m.org_id = p_org and m.user_id = auth.uid() and m.status = 'active' and m.role = 'admin')
$$;
CREATE OR REPLACE FUNCTION liwa.has_plant_role(p_plant uuid, roles text[]) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'liwa','public' SET row_security TO 'off' AS $$
  select exists(select 1 from liwa.plant_members pm join liwa.plants p on p.id = pm.plant_id
    where pm.plant_id = p_plant and pm.user_id = auth.uid() and pm.role = any(roles)
      and liwa.is_org_member(p.org_id))
$$;
CREATE OR REPLACE FUNCTION liwa.is_plant_member(p_plant uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'liwa','public' SET row_security TO 'off' AS $$
  select exists(select 1 from liwa.plant_members pm join liwa.plants p on p.id = pm.plant_id
    where pm.plant_id = p_plant and pm.user_id = auth.uid() and liwa.is_org_member(p.org_id))
$$;

-- 2) Las vistas leen con los permisos de quien consulta, no con los del propietario.
DO $$
DECLARE v regclass;
BEGIN
  FOR v IN SELECT c.oid::regclass FROM pg_class c
           WHERE c.relnamespace = 'liwa'::regnamespace AND c.relkind = 'v' LOOP
    EXECUTE format('ALTER VIEW %s SET (security_invoker = true)', v);
  END LOOP;
END $$;

-- 3) Tablas sin protección por fila.
REVOKE ALL ON liwa._org_members_backup FROM PUBLIC, anon, authenticated;
ALTER TABLE liwa._org_members_backup ENABLE ROW LEVEL SECURITY;
ALTER TABLE liwa.microstop_defaults ENABLE ROW LEVEL SECURITY;
ALTER TABLE liwa.shift_template_lines ENABLE ROW LEVEL SECURITY;
CREATE POLICY microstop_defaults_select ON liwa.microstop_defaults FOR SELECT TO authenticated
  USING (liwa.is_org_member(org_id));
CREATE POLICY microstop_defaults_write ON liwa.microstop_defaults FOR ALL TO authenticated
  USING (liwa.is_org_admin(org_id)) WITH CHECK (liwa.is_org_admin(org_id));
CREATE POLICY shift_template_lines_select ON liwa.shift_template_lines FOR SELECT TO authenticated
  USING (liwa.is_org_member(org_id));
CREATE POLICY shift_template_lines_write ON liwa.shift_template_lines FOR ALL TO authenticated
  USING (liwa.is_org_admin(org_id) OR liwa.has_plant_role(plant_id, ARRAY['plant_manager']))
  WITH CHECK (liwa.is_org_admin(org_id) OR liwa.has_plant_role(plant_id, ARRAY['plant_manager']));

-- 4) planned_windows dependía de un dato del token que no existe.
DROP POLICY planned_windows_select_same_org ON liwa.planned_windows;
DROP POLICY planned_windows_insert_same_org ON liwa.planned_windows;
DROP POLICY planned_windows_update_same_org ON liwa.planned_windows;
DROP POLICY planned_windows_delete_same_org ON liwa.planned_windows;
CREATE POLICY planned_windows_select ON liwa.planned_windows FOR SELECT TO authenticated
  USING (liwa.is_org_member(org_id));
CREATE POLICY planned_windows_write ON liwa.planned_windows FOR ALL TO authenticated
  USING (liwa.is_org_admin(org_id)) WITH CHECK (liwa.is_org_admin(org_id));

-- 5) Configurar líneas, máquinas y turnos: administradores y responsables de planta.
--    Quedan las políticas *_write_admin_or_manager y *_select_scope que ya existían.
DROP POLICY lines_insert ON liwa.lines;
DROP POLICY lines_update ON liwa.lines;
DROP POLICY lines_delete ON liwa.lines;
DROP POLICY machines_insert ON liwa.machines;
DROP POLICY machines_update ON liwa.machines;
DROP POLICY machines_delete ON liwa.machines;
DROP POLICY st_insert ON liwa.shift_templates;
DROP POLICY st_update ON liwa.shift_templates;
DROP POLICY st_delete ON liwa.shift_templates;

-- 6) Ninguna fila puede mezclar piezas de dos empresas (planta, línea, máquina, turno, causa).
CREATE FUNCTION liwa.fn_check_same_org() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' SET row_security TO 'off' AS $$
DECLARE
  j jsonb := to_jsonb(NEW);
  o uuid := NEW.org_id;
BEGIN
  IF (j->>'plant_id' IS NOT NULL AND NOT EXISTS (SELECT 1 FROM liwa.plants x WHERE x.id=(j->>'plant_id')::uuid AND x.org_id=o))
  OR (j->>'line_id' IS NOT NULL AND NOT EXISTS (SELECT 1 FROM liwa.lines x WHERE x.id=(j->>'line_id')::uuid AND x.org_id=o))
  OR (j->>'machine_id' IS NOT NULL AND NOT EXISTS (SELECT 1 FROM liwa.machines x WHERE x.id=(j->>'machine_id')::uuid AND x.org_id=o))
  OR (j->>'template_id' IS NOT NULL AND NOT EXISTS (SELECT 1 FROM liwa.shift_templates x WHERE x.id=(j->>'template_id')::uuid AND x.org_id=o))
  OR (j->>'parent_id' IS NOT NULL AND NOT EXISTS (SELECT 1 FROM liwa.taxonomy_nodes x WHERE x.id=(j->>'parent_id')::uuid AND x.org_id=o))
  THEN
    RAISE EXCEPTION 'Los datos enlazados pertenecen a otra organización' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION liwa.fn_check_same_org() FROM PUBLIC, anon, authenticated;
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['lines','machines','taxonomy_nodes','shift_templates','shift_instances',
                           'shift_template_lines','planned_windows','events','production'] LOOP
    EXECUTE format('CREATE TRIGGER zz_same_org BEFORE INSERT OR UPDATE ON liwa.%I
      FOR EACH ROW EXECUTE FUNCTION liwa.fn_check_same_org()', t);
  END LOOP;
END $$;

-- 7) Miembros: el administrador cambia rol y estado, nada más, y siempre queda uno.
DROP POLICY org_members_manage_admin ON liwa.org_members;
REVOKE INSERT, UPDATE, DELETE ON liwa.org_members FROM authenticated;
GRANT UPDATE (role, status) ON liwa.org_members TO authenticated;
CREATE FUNCTION liwa.fn_keep_one_admin() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' SET row_security TO 'off' AS $$
BEGIN
  IF OLD.role = 'admin' AND OLD.status = 'active' AND (NEW.role <> 'admin' OR NEW.status <> 'active') THEN
    PERFORM 1 FROM liwa.orgs o WHERE o.id = OLD.org_id FOR UPDATE; -- serializa cambios simultáneos
    IF NOT EXISTS (SELECT 1 FROM liwa.org_members m WHERE m.org_id = OLD.org_id
        AND m.user_id <> OLD.user_id AND m.role = 'admin' AND m.status = 'active') THEN
      RAISE EXCEPTION 'La empresa no puede quedarse sin administradores.' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION liwa.fn_keep_one_admin() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER trg_keep_one_admin BEFORE UPDATE OF role, status ON liwa.org_members
  FOR EACH ROW EXECUTE FUNCTION liwa.fn_keep_one_admin();

-- 8) Alta de empresa: empresa, administrador y primera planta, todo o nada.
DROP POLICY orgs_insert_auth ON liwa.orgs;
CREATE FUNCTION liwa.create_org_with_plant(p_org_name text, p_plant_name text, p_timezone text)
RETURNS TABLE(org_id uuid, plant_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' SET row_security TO 'off' AS $$
#variable_conflict use_column
DECLARE
  v_user uuid := auth.uid();
  v_email text;
  v_org uuid;
  v_plant uuid;
BEGIN
  SELECT u.email INTO v_email FROM auth.users u WHERE u.id = v_user AND u.email_confirmed_at IS NOT NULL;
  IF v_email IS NULL THEN RAISE EXCEPTION 'Confirma tu email antes de crear la empresa.'; END IF;
  IF length(btrim(coalesce(p_org_name,''))) NOT BETWEEN 2 AND 120
     OR length(btrim(coalesce(p_plant_name,''))) NOT BETWEEN 2 AND 120 THEN
    RAISE EXCEPTION 'Escribe el nombre de la empresa y el de la planta.';
  END IF;
  IF p_timezone IS NULL THEN RAISE EXCEPTION 'Elige la zona horaria de la planta.'; END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('liwa.membership:' || v_user::text, 0));
  IF EXISTS (SELECT 1 FROM liwa.org_members m WHERE m.user_id = v_user AND m.status = 'active') THEN
    RAISE EXCEPTION 'Tu cuenta ya pertenece a una empresa.';
  END IF;
  INSERT INTO liwa.orgs(name, created_by) VALUES (btrim(p_org_name), v_user) RETURNING id INTO v_org;
  INSERT INTO liwa.org_members(org_id, user_id, role, status, email)
    VALUES (v_org, v_user, 'admin', 'active', v_email)
    ON CONFLICT (org_id, user_id) DO UPDATE SET role = 'admin', status = 'active', email = excluded.email;
  INSERT INTO liwa.plants(org_id, name, timezone) VALUES (v_org, btrim(p_plant_name), p_timezone) RETURNING id INTO v_plant;
  RETURN QUERY SELECT v_org, v_plant;
END $$;
REVOKE ALL ON FUNCTION liwa.create_org_with_plant(text,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION liwa.create_org_with_plant(text,text,text) TO authenticated;

-- 9) Aceptar invitación: solo la persona invitada, con su email confirmado y en plazo.
CREATE FUNCTION liwa.accept_invitation(p_id uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' SET row_security TO 'off' AS $$
DECLARE
  v_user uuid := auth.uid();
  v_email text;
  i liwa.invitations%ROWTYPE;
BEGIN
  SELECT u.email INTO v_email FROM auth.users u WHERE u.id = v_user AND u.email_confirmed_at IS NOT NULL;
  IF v_email IS NULL THEN RAISE EXCEPTION 'Confirma tu email antes de aceptar la invitación.'; END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('liwa.membership:' || v_user::text, 0));
  SELECT * INTO i FROM liwa.invitations x WHERE x.id = p_id FOR UPDATE;
  IF NOT FOUND OR lower(btrim(i.email)) <> lower(v_email) THEN
    RAISE EXCEPTION 'Esta invitación no corresponde a tu cuenta.' USING ERRCODE = '42501';
  END IF;
  IF i.status <> 'pending' THEN RAISE EXCEPTION 'Esta invitación ya no está disponible.'; END IF;
  IF i.expires_at IS NULL OR i.expires_at <= now() THEN RAISE EXCEPTION 'La invitación ha caducado.'; END IF;
  IF i.role NOT IN ('admin','viewer','operario') THEN RAISE EXCEPTION 'La invitación tiene un rol no válido.'; END IF;
  IF EXISTS (SELECT 1 FROM liwa.org_members m WHERE m.user_id = v_user AND m.status = 'active' AND m.org_id <> i.org_id) THEN
    RAISE EXCEPTION 'Tu cuenta ya pertenece a otra empresa.';
  END IF;
  -- Si ya es miembro activo se conserva su rol; una invitación no puede cambiarlo.
  IF NOT EXISTS (SELECT 1 FROM liwa.org_members m WHERE m.org_id = i.org_id AND m.user_id = v_user AND m.status = 'active') THEN
    INSERT INTO liwa.org_members(org_id, user_id, role, status, email)
      VALUES (i.org_id, v_user, CASE WHEN i.role = 'admin' THEN 'admin' ELSE 'viewer' END, 'active', v_email)
      ON CONFLICT (org_id, user_id) DO UPDATE SET role = excluded.role, status = 'active', email = excluded.email;
    -- Operario: ve la empresa y además puede registrar y clasificar paros en sus plantas.
    IF i.role = 'operario' THEN
      INSERT INTO liwa.plant_members(plant_id, user_id, role)
        SELECT p.id, v_user, 'operator' FROM liwa.plants p WHERE p.org_id = i.org_id
        ON CONFLICT (plant_id, user_id) DO NOTHING;
    END IF;
  END IF;
  UPDATE liwa.invitations x SET status = 'accepted', accepted_at = now() WHERE x.id = i.id;
  RETURN i.org_id;
END $$;
REVOKE ALL ON FUNCTION liwa.accept_invitation(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION liwa.accept_invitation(uuid) TO authenticated;
ALTER TABLE liwa.invitations DROP CONSTRAINT invitations_role_check;
ALTER TABLE liwa.invitations ADD CONSTRAINT invitations_role_check CHECK (role IN ('admin','viewer','operario'));

-- 10) Un paro reenviado por el gateway no se guarda dos veces.
CREATE UNIQUE INDEX events_gateway_start_uidx ON liwa.events (org_id, plant_id, machine_id, started_at)
  WHERE source IN ('auto','api') AND machine_id IS NOT NULL AND NOT startup_gap;

-- 11) Objetos heredados que la aplicación no usa: fuera del alcance de las cuentas.
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated;
REVOKE ALL ON FUNCTION liwa.fn_bootstrap_org_plant(uuid,text,text) FROM PUBLIC, anon, authenticated;
DO $$
DECLARE f regprocedure;
BEGIN
  FOR f IN SELECT p.oid::regprocedure FROM pg_proc p
           WHERE p.pronamespace = 'public'::regnamespace AND p.prosecdef
             AND p.proname IN ('fn_kpis','fn_kpis_series') LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
  END LOOP;
END $$;
COMMIT;
