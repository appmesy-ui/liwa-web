-- LIWA CORE-01 — corrección de límites de turnos, aprobada 23/12/2026.
-- Conserva el histórico; ninguna escritura a producción/eventos.
BEGIN;
SET LOCAL TIME ZONE 'UTC';
SET LOCAL lock_timeout = '4s';
LOCK TABLE liwa.plants, liwa.shift_instances IN SHARE ROW EXCLUSIVE MODE;
DO $$
BEGIN
 IF (SELECT count(*) FROM liwa.shift_instances) <> 105
 OR (SELECT count(*) FROM liwa.plants) <> 1
 OR (SELECT count(*) FROM liwa.plants WHERE name='Planta Demo') <> 1
 OR (SELECT count(*) FROM liwa.production) <> 416
 OR (SELECT count(*) FROM liwa.events) <> 314 THEN
   RAISE EXCEPTION 'CORE-01: datos cambiaron desde respaldo; detener y volver a verificar';
 END IF;
END $$;

-- Capturar el significado anterior ANTES de cambiar la vista.
-- Conservar límites absolutos válidos; si faltan o están invertidos, usar la interpretación UTC anterior.
CREATE TEMP TABLE core01_legacy_snapshot ON COMMIT DROP AS
SELECT s.id,
       CASE WHEN s.starts_at IS NOT NULL AND s.ends_at > s.starts_at
            THEN s.starts_at ELSE v.starts_at END AS starts_at,
       CASE WHEN s.starts_at IS NOT NULL AND s.ends_at > s.starts_at
            THEN s.ends_at ELSE v.ends_at END AS ends_at,
       CASE WHEN s.starts_at IS NOT NULL AND s.ends_at > s.starts_at
            THEN 'legacy_stored' ELSE 'legacy_view_utc' END AS time_basis
FROM liwa.shift_instances s
LEFT JOIN liwa.v_shift_instances_resolved v ON v.shift_instance_id = s.id;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM core01_legacy_snapshot
      WHERE starts_at IS NULL OR ends_at IS NULL OR ends_at <= starts_at) THEN
    RAISE EXCEPTION 'CORE-01: límite histórico sin solución; revisar en vez de reinterpretar';
  END IF;
  IF EXISTS (
      SELECT 1 FROM liwa.production p
      LEFT JOIN core01_legacy_snapshot s ON s.id = p.shift_instance_id
      WHERE s.id IS NULL OR p.ts_start < s.starts_at OR p.ts_end > s.ends_at
  ) THEN
    RAISE EXCEPTION 'CORE-01: hay producción que quedaría fuera de turno; revisar excepciones';
  END IF;
END $$;

-- La zona de nuevas plantas debe elegirse explícitamente. No hay valor por defecto global.
ALTER TABLE liwa.plants ADD COLUMN timezone text;
ALTER TABLE liwa.shift_instances
  ADD COLUMN schedule_timezone text,
  ADD COLUMN time_basis text CHECK (time_basis IN ('legacy_stored','legacy_view_utc','plant_local'));

CREATE FUNCTION liwa.validate_plant_timezone() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, liwa AS $$
BEGIN
  IF NEW.timezone IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_timezone_names tz WHERE tz.name = NEW.timezone
  ) THEN
    RAISE EXCEPTION 'Zona horaria IANA no válida: %', NEW.timezone;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER core01_plant_timezone
BEFORE INSERT OR UPDATE OF timezone ON liwa.plants
FOR EACH ROW EXECUTE FUNCTION liwa.validate_plant_timezone();

-- La aprobación de Martín se refiere únicamente a Planta Demo.
-- Si no existe en una base sintética, no inferir zona de ninguna otra planta.
DO $$
DECLARE n integer;
BEGIN
  SELECT count(*) INTO n FROM liwa.plants WHERE name = 'Planta Demo';
  IF n > 1 THEN RAISE EXCEPTION 'Identidad de Planta Demo ambigua'; END IF;
  IF n = 1 THEN
    UPDATE liwa.plants SET timezone = 'Europe/Madrid' WHERE name = 'Planta Demo';
  END IF;
END $$;

-- No se cambia producción ni eventos. Materializar el límite histórico una sola vez.
-- schedule_timezone queda NULL si no se conoce de hecho el huso del turno histórico.
UPDATE liwa.shift_instances s
SET starts_at = x.starts_at, ends_at = x.ends_at, time_basis = x.time_basis
FROM core01_legacy_snapshot x WHERE s.id = x.id;

-- Conversión explícita: la fecha de operación y reloj local determinan instantes UTC.
-- Si la hora de cierre es anterior o igual, pertenece al día siguiente.
-- Se rechaza una hora inexistente o ambigua (la decisión del offset debe ser explícita).
ALTER TABLE liwa.shift_instances ALTER COLUMN time_basis SET NOT NULL;

CREATE FUNCTION liwa.resolve_local_shift_bounds(
  p_day date, p_start time, p_end time, p_zone text
) RETURNS TABLE(starts_at timestamptz, ends_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = pg_catalog, liwa AS $$
DECLARE
  st_wall timestamp; en_wall timestamp; st_utc timestamptz; en_utc timestamptz;
BEGIN
  IF p_day IS NULL OR p_start IS NULL OR p_end IS NULL OR p_zone IS NULL
      OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_timezone_names WHERE name = p_zone)
  THEN RAISE EXCEPTION 'Turno: fecha, horas y zona válida de planta son obligatorias'; END IF;
  st_wall := p_day + p_start;
  en_wall := (p_day + CASE WHEN p_end <= p_start THEN 1 ELSE 0 END) + p_end;
  st_utc := st_wall AT TIME ZONE p_zone;
  en_utc := en_wall AT TIME ZONE p_zone;
  IF (st_utc AT TIME ZONE p_zone) <> st_wall OR (en_utc AT TIME ZONE p_zone) <> en_wall THEN
     RAISE EXCEPTION 'Hora local inexistente por cambio de zona horaria';
  END IF;
  -- Examinar offsets cercanos: detecta horas repetidas en transiciones modernas
  -- sin asumir que todos los cambios son de 60 minutos. No certifica zonas históricas raras.
  IF EXISTS (
    SELECT 1 FROM generate_series(-180,180) AS m(minutes)
    WHERE m.minutes <> 0 AND
      ((st_utc + make_interval(mins=>m.minutes)) AT TIME ZONE p_zone = st_wall
       OR (en_utc + make_interval(mins=>m.minutes)) AT TIME ZONE p_zone = en_wall)
  ) THEN RAISE EXCEPTION 'Hora local ambigua por cambio de zona horaria'; END IF;
  IF en_utc <= st_utc THEN RAISE EXCEPTION 'Límites de turno inválidos'; END IF;
  RETURN QUERY SELECT st_utc,en_utc;
END $$;

CREATE FUNCTION liwa.materialize_shift_bounds() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, liwa AS $$
DECLARE z text; start_local time; end_local time; start_absolute timestamptz; end_absolute timestamptz;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.org_id IS NOT DISTINCT FROM OLD.org_id
       AND NEW.plant_id IS NOT DISTINCT FROM OLD.plant_id
       AND NEW.template_id IS NOT DISTINCT FROM OLD.template_id
       AND NEW.shift_date IS NOT DISTINCT FROM OLD.shift_date THEN
      IF NEW.starts_at IS DISTINCT FROM OLD.starts_at OR NEW.ends_at IS DISTINCT FROM OLD.ends_at
         OR NEW.schedule_timezone IS DISTINCT FROM OLD.schedule_timezone
         OR NEW.time_basis IS DISTINCT FROM OLD.time_basis
      THEN RAISE EXCEPTION 'No editar directamente límites canónicos de turno'; END IF;
      RETURN NEW;
    END IF;
    -- Conservar historia y evitar reasignar registros ya capturados.
    IF OLD.starts_at <= now() OR EXISTS (
        SELECT 1 FROM liwa.production p WHERE p.shift_instance_id = OLD.id
      ) OR EXISTS (
        SELECT 1 FROM liwa.events e WHERE e.shift_instance_id = OLD.id
      )
    THEN RAISE EXCEPTION 'No modificar un turno iniciado o con registros sin procedimiento de corrección'; END IF;
  END IF;

  SELECT p.timezone,t.starts_at,t.ends_at INTO z,start_local,end_local
    FROM liwa.plants p JOIN liwa.shift_templates t ON t.plant_id = p.id AND t.org_id = p.org_id
   WHERE p.id = NEW.plant_id AND p.org_id = NEW.org_id AND t.id = NEW.template_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Plantilla no pertenece a la organización/planta'; END IF;
  SELECT b.starts_at,b.ends_at INTO start_absolute,end_absolute
  FROM liwa.resolve_local_shift_bounds(NEW.shift_date,start_local,end_local,z) b;
  NEW.starts_at := start_absolute;
  NEW.ends_at := end_absolute;
  NEW.schedule_timezone := z;
  NEW.time_basis := 'plant_local';
  RETURN NEW;
END $$;
CREATE TRIGGER core01_shift_bounds
BEFORE INSERT OR UPDATE OF org_id,plant_id,template_id,shift_date,starts_at,ends_at,schedule_timezone,time_basis
ON liwa.shift_instances
FOR EACH ROW EXECUTE FUNCTION liwa.materialize_shift_bounds();

-- Mantener columnas y orden de la vista. Usar permisos del usuario, no del propietario.
-- Verificar grants y RLS de las vistas dependientes en el entorno de prueba antes del despliegue.
CREATE OR REPLACE VIEW liwa.v_shift_instances_resolved
WITH (security_invoker = true) AS
SELECT s.id AS shift_instance_id,s.org_id,s.plant_id,s.template_id,s.shift_date,
       t.name AS template_name,s.starts_at,s.ends_at
FROM liwa.shift_instances s
JOIN liwa.shift_templates t ON t.id=s.template_id;

-- Prueba posterior: todos los límites de la vista deben ser los aprobados en el snapshot.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM core01_legacy_snapshot x
    LEFT JOIN liwa.v_shift_instances_resolved v ON v.shift_instance_id = x.id
    WHERE v.shift_instance_id IS NULL OR v.starts_at IS DISTINCT FROM x.starts_at
      OR v.ends_at IS DISTINCT FROM x.ends_at
  ) THEN RAISE EXCEPTION 'CORE-01: histórico alterado de forma inesperada'; END IF;
  IF EXISTS (
    SELECT 1 FROM liwa.production p
    LEFT JOIN liwa.v_shift_instances_resolved v ON v.shift_instance_id=p.shift_instance_id
    WHERE v.shift_instance_id IS NULL OR p.ts_start<v.starts_at OR p.ts_end>v.ends_at
  ) THEN RAISE EXCEPTION 'CORE-01: producción fuera de turno tras corrección'; END IF;
END $$;

-- Pruebas obligatorias. Cualquier fallo aborta la transacción completa.
DO $$
DECLARE failures integer;
BEGIN
WITH cases(label,zone,day,st,en,want_s,want_e) AS (VALUES
 ('Madrid invierno','Europe/Madrid',date '2026-01-15',time '06:00',time '14:00',timestamptz '2026-01-15 05:00+00',timestamptz '2026-01-15 13:00+00'),
 ('Madrid verano','Europe/Madrid',date '2026-07-15',time '06:00',time '14:00',timestamptz '2026-07-15 04:00+00',timestamptz '2026-07-15 12:00+00'),
 ('Panamá','America/Panama',date '2026-07-15',time '06:00',time '14:00',timestamptz '2026-07-15 11:00+00',timestamptz '2026-07-15 19:00+00'),
 ('Madrid noche marzo','Europe/Madrid',date '2026-03-28',time '22:00',time '06:00',timestamptz '2026-03-28 21:00+00',timestamptz '2026-03-29 04:00+00'),
 ('Madrid noche octubre','Europe/Madrid',date '2026-10-24',time '22:00',time '06:00',timestamptz '2026-10-24 20:00+00',timestamptz '2026-10-25 05:00+00')
)
SELECT count(*) INTO failures FROM cases c CROSS JOIN LATERAL liwa.resolve_local_shift_bounds(c.day,c.st,c.en,c.zone) b
WHERE b.starts_at IS DISTINCT FROM c.want_s OR b.ends_at IS DISTINCT FROM c.want_e;
IF failures <> 0 THEN RAISE EXCEPTION 'CORE-01: fixture de horario falló'; END IF;
BEGIN
  PERFORM * FROM liwa.resolve_local_shift_bounds(date '2026-03-29',time '02:30',time '06:00','Europe/Madrid');
  RAISE EXCEPTION 'CORE-01: se aceptó hora inexistente';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> 'Hora local inexistente por cambio de zona horaria' THEN RAISE; END IF;
END;
BEGIN
  PERFORM * FROM liwa.resolve_local_shift_bounds(date '2026-10-25',time '02:30',time '06:00','Europe/Madrid');
  RAISE EXCEPTION 'CORE-01: se aceptó hora ambigua';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> 'Hora local ambigua por cambio de zona horaria' THEN RAISE; END IF;
END;
END $$;

-- Probar la inserción real de un turno con los mismos campos que la API.
-- La subtransacción revierte el turno de prueba antes del commit.
DO $$
DECLARE t record; r record; b record; test_date date := date '2098-01-15';
BEGIN
 SELECT st.org_id,st.plant_id,st.id,st.starts_at,st.ends_at INTO STRICT t
 FROM liwa.shift_templates st JOIN liwa.plants p ON p.id=st.plant_id AND p.org_id=st.org_id
 WHERE p.name='Planta Demo' AND st.is_active ORDER BY st.id LIMIT 1;
 SELECT * INTO STRICT b FROM liwa.resolve_local_shift_bounds(test_date,t.starts_at,t.ends_at,'Europe/Madrid');
 BEGIN
   INSERT INTO liwa.shift_instances(org_id,plant_id,template_id,shift_date)
   VALUES(t.org_id,t.plant_id,t.id,test_date)
   RETURNING starts_at,ends_at,schedule_timezone,time_basis INTO r;
   IF r.starts_at IS DISTINCT FROM b.starts_at OR r.ends_at IS DISTINCT FROM b.ends_at
       OR r.schedule_timezone IS DISTINCT FROM 'Europe/Madrid' OR r.time_basis IS DISTINCT FROM 'plant_local'
   THEN RAISE EXCEPTION 'CORE-01: trigger no materializó el turno'; END IF;
   RAISE EXCEPTION 'CORE01_TEST_INSERT_ROLLBACK';
 EXCEPTION WHEN raise_exception THEN
   IF SQLERRM <> 'CORE01_TEST_INSERT_ROLLBACK' THEN RAISE; END IF;
 END;
 IF (SELECT count(*) FROM liwa.shift_instances) <> 105 THEN
   RAISE EXCEPTION 'CORE-01: discrepancia de turnos tras prueba';
 END IF;
END $$;
COMMIT;
