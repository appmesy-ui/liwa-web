# SEC-02 — Aislamiento por empresa, altas e invitaciones (23 de diciembre de 2026)

Migración aplicada: `20261223164957_sec_02_aislamiento_y_altas`.

- Cada cuenta lee y cambia solo los datos de las empresas donde su membresía está activa, también en las vistas (`security_invoker`).
- Líneas, máquinas y turnos: los configuran administradores y responsables de planta.
- `create_org_with_plant` y `accept_invitation` son la única vía para crear una empresa o entrar en ella.
- Una empresa conserva siempre un administrador activo.
- Un paro repetido por el gateway no se guarda dos veces.

Comprobado en la base real, solo con lecturas: 314 eventos y 416 producciones sin cambios; una cuenta sin empresa no ve ninguna fila en las 48 tablas y vistas; una cuenta de la empresa conserva su lectura. Las escrituras se probaron en una copia local.
