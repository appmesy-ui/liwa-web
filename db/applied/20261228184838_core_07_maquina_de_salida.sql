-- CORE-07: cuál es la última máquina de cada línea. Las unidades terminadas de la línea
-- son las buenas de esa máquina; la suma de todas cuenta cada pieza una vez por estación.
-- Solo añade un dato: no toca producción, paros ni el cálculo del OEE.
alter table liwa.machines add column if not exists is_line_output boolean not null default false;

-- Al marcar una, las demás de su línea dejan de serlo.
create or replace function liwa.fn_machines_single_output()
returns trigger
language plpgsql
set search_path to ''
as $function$
begin
  update liwa.machines m
  set is_line_output = false
  where m.line_id = new.line_id and m.org_id = new.org_id
    and m.id <> new.id and m.is_line_output;
  return new;
end;
$function$;

revoke all on function liwa.fn_machines_single_output() from public, anon, authenticated;

drop trigger if exists trg_machines_single_output on liwa.machines;
create trigger trg_machines_single_output
  before insert or update of is_line_output, line_id on liwa.machines
  for each row
  when (new.is_line_output and new.line_id is not null)
  execute function liwa.fn_machines_single_output();

create unique index if not exists machines_line_output_uidx
  on liwa.machines (line_id) where is_line_output;
