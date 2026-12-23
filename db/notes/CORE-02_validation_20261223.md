# LIWA CORE-01 RPC / CORE-02 — 23 de diciembre de 2026

## Corrección aplicada a Supabase

- `20261223125746`: ambas firmas de assign_lines_to_today_shift usan la zona configurada de la planta, validan el ámbito de las líneas y son SECURITY INVOKER, con permiso EXECUTE únicamente para service_role. Prueba real de ambas funciones bajo service_role revertida dentro de la transacción; los datos históricos no se modificaron. Se conservaron los 105 turnos, 92 asociaciones turno-línea, 5 asociaciones plantilla-línea, 416 registros de producción y 314 eventos. Las definiciones previas están en CORE-01_rpc_before_20261223.md. La ruta de asignación de la rama valida sesión, ámbito, admin activo o plant_manager, y cuerpo de la solicitud. No es una auditoría de seguridad completa.
- `20261223125948`: vista nueva v_reporting_shift_summary_v2, SECURITY INVOKER, SELECT sólo service_role. No modifica v_reporting_shift_summary ni registros. Verifica los 91 registros contra los KPIs y conteos de la vista previa; no hay diferencias ni errores en la identidad planificado = marcha + no marcha. Prueba de recorte/solape: dos máquinas y un turno, 20 min-máquina de eventos, no 20 min de línea. La vista se consulta desde el informe de turno de la rama.

## Resultado contrastado con Supabase

| Métrica | Antes (vista anterior) | Después (v2, minutos-máquina) |
| --- | ---: | ---: |
| Filas turno/línea | 91 | 91 |
| Planificado | 43.680 (min de línea mezclados) | 174.720 |
| Marcha | 141.783,65 (min-máquina) | 141.783,65 |
| Diferencia planificado menos marcha | Ocultada / 0 | 32.936,35 |
| Paros registrados no planificados | 0 (incorrecto) | 3.025,358 |
| Filas con paros registrados | 0 | 91 |

Paros: 305 eventos cerrados, asociados a turno, marcados no planificados; se recortan al turno asociado y se unen solapes por máquina. Se eliminan 20 minutos de solape de la suma bruta de 3.045,358 min; 9 eventos sin turno (uno abierto) se excluyen. No se asignan eventos retroactivamente ni se atribuye la diferencia sin marcha a paros reales. Independientemente, hay nueve ventanas de producción con run_time_s superior a la duración observada: se investigarán junto a ingesta/reenvíos.

Ejemplo histórico: turno del 01/09/2026, 22:00–06:00 hora Madrid (UTC 20:00–04:00); 4 máquinas con producción. Planificado 1.920 min-máquina, marcha 1.605,6, sin marcha 314,4, paro registrado 30. A/P/Q/OEE anteriores conservados como agregados provisionales y conteos de máquina, no producción efectiva de línea.

## Pruebas y pendientes
- 20 pruebas locales correctas (calendario, rutas, resumen y permisos de asignación con transporte simulado). Las tarjetas del informe resumen las mismas filas que tabla y CSV. Las comprobaciones de migración se ejecutaron contra la BD real.
- Las métricas de línea, solapamiento entre distintas máquinas, cambios de producto, paros abiertos/arranque tardío, diferencias de cobertura y reenvíos requieren decisión posterior. No interpretar min-máquina como min de línea ni la diferencia sin marcha como evento real.
- Queda validar navegador con sesión de usuario y publicar main. El dashboard histórico / MQTT y la metodología OEE de línea no se modifican. Se detectaron inconsistencias previas de permisos: is_org_admin usa engineering, mientras los roles reales incluyen admin y viewer; no se cambian políticas de toda la base. Revisar antes de incorporar clientes.
