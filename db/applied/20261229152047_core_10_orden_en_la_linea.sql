-- CORE-10: posición de cada máquina en su línea, para verlas en el orden real.
-- Sin valor, va al final por código. Solo es orden de lectura: no toca producción, paros ni OEE.
alter table liwa.machines add column if not exists line_position smallint;
