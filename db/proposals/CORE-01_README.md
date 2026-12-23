# CORE-01 — Zona horaria por planta (desarrollo)

**Estado:** borrador funcional no aplicado. Rama `dev/liwa-core-timezone`. Main y Supabase de producción intactos.

## Avance validado por consultas de solo lectura (23/12/2026)
- 105 instancias; 97 con ambos límites registrados, 2 de ellas invertidos y 8 sin límites completos.
- 416 ventanas de producción: 360 contenidas en límites absolutos almacenados válidos; 56 requieren la interpretación histórica anterior.
- Reconstruir todos los turnos como Madrid dejaría 8 ventanas fuera. Conservar límites válidos y usar solo como fallback la vista histórica UTC contiene 416/416; todos los 105 límites candidatos son válidos.
- 7 casos de turnos (Madrid invierno/verano, Panamá, noche normal, noches en cambios DST, Panamá de noche): 7/7 correctos con la conversión explícita.
- 3 casos de rango de fecha local (Madrid primavera/otoño: 23/25 h; Panamá: 24 h): 3/3 correctos.
- El usuario aprobó Europe/Madrid para Planta Demo, no para el histórico sin procedencia ni para futuras plantas.

## Qué incluye este commit
`db/proposals/CORE-01_timezone_rehearsal.sql`: ensayo SQL transaccional, NO una migración de instalación, termina en ROLLBACK. Precondiciones, preservación del histórico, nueva zona por planta, materialización de turno, validación de horas locales y actualización de la vista. La lógica de tiempo equivalente está probada mediante SELECT; el DDL y los triggers aún necesitan un PostgreSQL aislado. No ejecutar contra el proyecto de producción.

## Pendiente antes de una PR apta para desplegar
1. Levantar una copia aislada de PostgreSQL/Supabase y reconstruir esquema real, incluyendo políticas, vistas, funciones y datos ficticios. Supabase Free no ofrece branching; no contratar Pro sin autorización. Historial de migraciones remoto vacío.
2. Probar DDL, rollback, alta de turno, cambios de plantilla, turnos que cruzan medianoche/DST y casos de hora inexistente/ambigua; verificar las políticas y grants con dos organizaciones sintéticas. No cambiar permisos del resto de vistas sin auditoría.
3. Actualizar ambas sobrecargas de `assign_lines_to_today_shift`: hoy calculan v_today con Madrid fijo; adaptar a zona de planta tras revisar las comprobaciones de autorización. Comprobar otras rutas de creación y edición. Controlar explícitamente turnos que cruzan una ventana de producción y selección por línea.
4. Implementar selector de zona horaria en configuración de planta y onboarding (no valor silencioso). Al guardar una planta, solo admin autorizado. Los cambios de zona afectan nuevas instancias, no recalculan histórico.
5. Ajustar los filtros de reporting para fecha local: para resumen de turnos usar fecha operativa (`shift_date`), y para eventos diarios convertir medianoche local de cada día a UTC, con fin exclusivo al día siguiente. Verificar los timestamps que se muestran en el dashboard, calendario, Live e informes. Revisar casos sin selector de planta.
6. Verificar 416 ventanas intactas con copia controlada o agregado de integridad; la fecha operativa nula de una instancia y procedencia de turnos legacy quedan señaladas para revisión. No reasignar producción ni modificar eventos.
7. Crear migración versionada una vez superado el ensayo, con Supabase CLI y plan de reversión. No activar automatización de despliegue ni fusionar main hasta aprobación.

## Decisión provisional de modelo temporal
Las plantillas usan reloj y fecha civil local. Una instancia guarda instantes absolutos y su zona de programación para nuevos turnos. Un turno 22:00–06:00 en Madrid dura físicamente 7 h en el cambio a verano y 9 h en el de invierno; confirmar política operativa con Adriana. Para extremos locales ambiguos o inexistentes, bloquear y requerir resolución explícita; no asumir horarios. La compatibilidad histórica conserva la semántica observada, no certifica el huso original.

## Referencias
- https://supabase.com/docs/guides/deployment
- https://supabase.com/docs/guides/database/postgres/row-level-security
