-- SEC-01: cierra la lectura sin sesión (rol anon). No borra ni modifica datos.
-- No cambia los permisos de authenticated ni de service_role.
revoke select on all tables in schema liwa from anon;
revoke select on all tables in schema public from anon;
-- Las tablas y vistas que se creen después tampoco nacen legibles sin sesión.
alter default privileges for role postgres in schema liwa revoke select on tables from anon;
alter default privileges for role postgres in schema public revoke select on tables from anon;
