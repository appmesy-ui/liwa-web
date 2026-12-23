# CORE-01 — calendario, reporting y turno Live (23-12-2026)

La migración `20261223122531` ya fue aplicada a Supabase. Esta entrega de código utiliza sus límites canónicos y la zona horaria configurada de cada planta.

- Calendario: usa starts_at/ends_at guardados, no la hora actual de la plantilla; agrupa por shift_date y muestra la fecha completa en el detalle. Permite configurar por primera vez la zona horaria de la planta (RLS: administrador de organización).
- Informes de resumen y paros: desde/hasta inclusivos en el calendario local, traducidos a UTC [inicio, fin). Se filtra por **inicio local** del turno/evento, no por solapamiento ni por fecha del turno asociado al evento. CSV conserva los instantes y añade la zona.
- Las rutas de informes y calendario verifican la sesión y la planta con RLS antes de consultar por organización/planta. Esto no sustituye la auditoría CORE-07.
- Live: usa los límites materializados, zona del turno (o de la planta si es histórico), fin exclusivo y, si no se selecciona una planta, la primera planta visible del usuario. La telemetría MQTT de demostración no se modifica.

## Pruebas
Ejecutar desde la raíz con Node 24 (sin dependencias adicionales):

```sh
node --experimental-strip-types --test tests/plant-time.test.mjs tests/plant-routes.test.mjs
```

9 pruebas de calendario × 3 zonas del host (Madrid, Panamá, UTC) y 5 pruebas de contrato de las rutas con transporte simulado: 32 ejecuciones correctas. Comprobación adicional de sintaxis de los archivos TypeScript sin JSX con el parser de Node. En lectura de la BD, 30 de 314 eventos de paro cambiaban de fecha civil entre UTC y Madrid; las 91 filas de resumen quedaban en la misma fecha. Los datos no se modificaron.

## Pendiente antes de cerrar CORE-01
- Build completo de Next.js y prueba navegando con sesión real; comparar pantallas de calendario, informes y Live con un turno de control. No publicar main sin esta validación.
- Las RPC `assign_lines_to_today_shift` (dos firmas) aún construyen HOY con Madrid; corregir separadamente, sin alterar los enlaces históricos.
- El dashboard histórico por rango móvil y la telemetría MQTT mantienen su lógica previa; revisar etiquetas/timestamps y agrupación por día de planta.
- Las fechas de inicio se filtran en la zona actual de la planta. No habilitar cambios de una zona ya configurada sin política de histórico; nuevas instancias guardan schedule_timezone.
- CORE-02: no se han modificado los minutos de paro, cálculos OEE ni los registros de producción.
