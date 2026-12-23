-- CORE-03: one production increment per machine and exact measurement window.
-- No data changes; the preflight aborts if ambiguous historical windows exist.
do $$
begin
  if exists (
    select 1 from liwa.production where machine_id is not null
    group by org_id,plant_id,machine_id,ts_start,ts_end
    having count(*) > 1
  ) then
    raise exception 'CORE-03: duplicate machine windows require review; no rows removed';
  end if;
end $$;
create unique index production_machine_window_uidx
  on liwa.production (org_id,plant_id,machine_id,ts_start,ts_end);
