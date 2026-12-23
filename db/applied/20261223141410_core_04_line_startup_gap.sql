-- CORE-04: persist line-level delayed start from the first observed running window.
-- Source stays 'auto'; use a stable marker rather than editable notes.
ALTER TABLE liwa.events ADD COLUMN startup_gap boolean NOT NULL DEFAULT false;
CREATE UNIQUE INDEX events_startup_gap_line_shift_uidx
  ON liwa.events (org_id,plant_id,line_id,shift_instance_id)
  WHERE startup_gap;

-- A delayed start is pending operator confirmation, not an automatic microstop.
-- Other events keep exactly the existing microstop trigger and rule.
CREATE OR REPLACE TRIGGER trg_autoclassify_microstops
  BEFORE INSERT OR UPDATE OF ended_at, started_at, is_planned, org_id, plant_id
  ON liwa.events FOR EACH ROW
  WHEN (NOT NEW.startup_gap)
  EXECUTE FUNCTION liwa.fn_autoclassify_microstops();

CREATE FUNCTION liwa.fn_record_startup_gap()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_start timestamptz;
  v_end timestamptz;
  v_first timestamptz;
BEGIN
  -- Ingest endpoint uses service_role. Do not generate automatic events
  -- for user edits, seeds or non-running telemetry.
  IF current_user <> 'service_role' OR NEW.line_id IS NULL OR NEW.machine_id IS NULL
     OR NEW.notes IS DISTINCT FROM 'ingested from Gateway' OR coalesce(NEW.run_time_s,0) <= 0 THEN
    RETURN NEW;
  END IF;

  SELECT s.starts_at,s.ends_at INTO v_start,v_end
  FROM liwa.shift_instances s
  JOIN liwa.lines l ON l.id=NEW.line_id AND l.org_id=s.org_id AND l.plant_id=s.plant_id
  JOIN liwa.machines m ON m.id=NEW.machine_id AND m.line_id=l.id
    AND m.org_id=s.org_id AND m.plant_id=s.plant_id
  WHERE s.id=NEW.shift_instance_id AND s.org_id=NEW.org_id AND s.plant_id=NEW.plant_id;
  IF v_start IS NULL OR v_end IS NULL OR NEW.ts_start >= v_end OR NEW.ts_end <= v_start THEN
    RETURN NEW;
  END IF;

  -- Serialize automatic deductions for one line/shift, even if different machines
  -- send windows concurrently. The unique index is the final duplicate guard.
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    'liwa.startup_gap:' || NEW.line_id::text || ':' || NEW.shift_instance_id::text,0));

  SELECT min(greatest(p.ts_start,v_start)) INTO v_first
  FROM liwa.production p
  JOIN liwa.machines m ON m.id=p.machine_id AND m.line_id=p.line_id AND m.org_id=p.org_id AND m.plant_id=p.plant_id
  WHERE p.org_id=NEW.org_id AND p.plant_id=NEW.plant_id
    AND p.line_id=NEW.line_id AND p.shift_instance_id=NEW.shift_instance_id
    AND p.run_time_s>0 AND p.ts_start<v_end AND p.ts_end>v_start;
  IF v_first IS NULL THEN RETURN NEW; END IF;

  -- Preserve the existing >60 s tolerance. A previously inferred but still
  -- unclassified gap is withdrawn if an earlier measurement disproves it.
  IF v_first <= v_start + interval '60 seconds' THEN
    DELETE FROM liwa.events e
    WHERE e.startup_gap AND e.org_id=NEW.org_id AND e.plant_id=NEW.plant_id
      AND e.line_id=NEW.line_id AND e.shift_instance_id=NEW.shift_instance_id
      AND e.status='pending' AND e.taxonomy_node_id IS NULL AND e.classified_by IS NULL;
    -- Preserve human classification if already classified; correct duration only.
    UPDATE liwa.events e SET ended_at=greatest(e.started_at,v_first)
    WHERE e.startup_gap AND e.org_id=NEW.org_id AND e.plant_id=NEW.plant_id
      AND e.line_id=NEW.line_id AND e.shift_instance_id=NEW.shift_instance_id
      AND e.ended_at>greatest(e.started_at,v_first);
    RETURN NEW;
  END IF;

  INSERT INTO liwa.events AS e
    (org_id,plant_id,line_id,machine_id,shift_instance_id,started_at,ended_at,
     is_planned,status,source,notes,startup_gap)
  VALUES (NEW.org_id,NEW.plant_id,NEW.line_id,NULL,NEW.shift_instance_id,v_start,v_first,
    false,'pending','auto','Sin marcha observada desde inicio del turno; verificar arranque o ausencia de telemetría.',true)
  ON CONFLICT (org_id,plant_id,line_id,shift_instance_id) WHERE startup_gap
  DO UPDATE SET ended_at=greatest(e.started_at,excluded.ended_at)
    WHERE e.ended_at>greatest(e.started_at,excluded.ended_at);
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION liwa.fn_record_startup_gap() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION liwa.fn_record_startup_gap() TO service_role;
CREATE TRIGGER trg_production_startup_gap
  AFTER INSERT ON liwa.production FOR EACH ROW
  WHEN (NEW.notes = 'ingested from Gateway' AND NEW.run_time_s > 0)
  EXECUTE FUNCTION liwa.fn_record_startup_gap();
COMMENT ON COLUMN liwa.events.startup_gap IS 'Inferred line startup gap from earliest observed running production window; pending classification, not a sensor-confirmed stop.';
