# SEC-01 — Cierre de la lectura sin sesión (23 de diciembre de 2026)

Migración aplicada: `20261223161831_sec_01_close_anon_read`.

- Antes: el rol `anon` podía leer las vistas de `liwa` y `public`, que no aplican RLS.
- Ahora: `anon` no tiene SELECT en ninguna tabla ni vista de esos esquemas, tampoco en las que se creen después.
- Comprobado: usuario con sesión y `service_role` siguen leyendo; 416 producciones, 314 eventos y 105 turnos sin cambios. En las 24 h previas, los registros no muestran lecturas de datos con `anon`.

## Deshacer
Devuelve la lectura a `anon` (`v_reporting_shift_summary_v2` nunca la tuvo):

```sql
grant select on all tables in schema liwa to anon;
revoke select on liwa.v_reporting_shift_summary_v2 from anon;
grant select on all tables in schema public to anon;
alter default privileges for role postgres in schema liwa grant select on tables to anon;
alter default privileges for role postgres in schema public grant select on tables to anon;
```
