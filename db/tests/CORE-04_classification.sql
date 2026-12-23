BEGIN;
SET LOCAL ROLE service_role;
DO $$
DECLARE s record; m uuid; e uuid; t uuid;
BEGIN
SELECT si.id,si.org_id,si.plant_id,si.starts_at,l.id AS line_id,pm.user_id INTO STRICT s
FROM liwa.shift_instances si JOIN liwa.lines l ON l.org_id=si.org_id AND l.plant_id=si.plant_id
JOIN liwa.plant_members pm ON pm.plant_id=si.plant_id AND pm.role='plant_manager'
WHERE si.ends_at-si.starts_at>interval '1 hour' AND NOT EXISTS(SELECT 1 FROM liwa.production p WHERE p.shift_instance_id=si.id AND p.line_id=l.id)
AND NOT EXISTS(SELECT 1 FROM liwa.events e WHERE e.shift_instance_id=si.id AND e.line_id=l.id)
AND EXISTS(SELECT 1 FROM liwa.machines m WHERE m.line_id=l.id AND m.plant_id=si.plant_id)
AND EXISTS(SELECT 1 FROM liwa.taxonomy_nodes t WHERE t.org_id=si.org_id AND (t.plant_id IS NULL OR t.plant_id=si.plant_id) AND t.is_active AND NOT EXISTS(SELECT 1 FROM liwa.taxonomy_nodes c WHERE c.parent_id=t.id))
ORDER BY si.starts_at,l.id LIMIT 1;
SELECT id INTO m FROM liwa.machines WHERE line_id=s.line_id AND plant_id=s.plant_id ORDER BY id LIMIT 1;
SELECT id INTO t FROM liwa.taxonomy_nodes t WHERE t.org_id=s.org_id AND (t.plant_id IS NULL OR t.plant_id=s.plant_id) AND t.is_active AND NOT EXISTS(SELECT 1 FROM liwa.taxonomy_nodes c WHERE c.parent_id=t.id) ORDER BY id LIMIT 1;
INSERT INTO liwa.production(org_id,plant_id,line_id,machine_id,shift_instance_id,ts_start,ts_end,good_units,scrap_units,planned_time_s,run_time_s,notes)
VALUES(s.org_id,s.plant_id,s.line_id,m,s.id,s.starts_at+interval '23 minutes',s.starts_at+interval '24 minutes',500,0,60,60,'ingested from Gateway');
SELECT id INTO STRICT e FROM liwa.events WHERE startup_gap AND shift_instance_id=s.id AND line_id=s.line_id AND status='pending' AND duration_s=1380;
PERFORM set_config('test.event',e::text,true);
PERFORM set_config('test.taxonomy',t::text,true);
PERFORM set_config('request.jwt.claim.sub',s.user_id::text,true);
PERFORM set_config('request.jwt.claims',json_build_object('sub',s.user_id,'role','authenticated')::text,true);
END $$;
RESET ROLE;
SET LOCAL ROLE authenticated;
DO $$
DECLARE n integer;
BEGIN
IF NOT EXISTS(SELECT 1 FROM liwa.events WHERE id=current_setting('test.event')::uuid AND startup_gap AND status='pending' AND duration_s=1380) THEN RAISE EXCEPTION 'Plant manager cannot see startup event'; END IF;
UPDATE liwa.events SET taxonomy_node_id=current_setting('test.taxonomy')::uuid,status='classified',classified_by=auth.uid(),classified_at=now() WHERE id=current_setting('test.event')::uuid;
GET DIAGNOSTICS n=ROW_COUNT;
IF n<>1 OR NOT EXISTS(SELECT 1 FROM liwa.events WHERE id=current_setting('test.event')::uuid AND status='classified' AND startup_gap AND duration_s=1380 AND classified_by=auth.uid()) THEN RAISE EXCEPTION 'Classification did not persist'; END IF;
END $$;
RESET ROLE;
ROLLBACK;
SELECT 'PASS: plant manager authenticated RLS read and classification; rolled back' AS result;