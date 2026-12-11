-- =====================================================================
-- 00 · Inventario de SOLO LECTURA (no modifica nada).
-- Ejecútalo ANTES de las migraciones y otra vez DESPUÉS.
-- Las 6 tablas originales deben dar el MISMO número de filas y la MISMA
-- huella (MD5 de todo su contenido). Si cambia una huella, detente.
-- =====================================================================
USE vehiculo_iot;
SET SESSION group_concat_max_len = 100000000;

SELECT VERSION() AS version_mysql, DATABASE() AS base, UTC_TIMESTAMP() AS fecha_utc;

SELECT 'vehiculos' AS tabla, COUNT(*) AS filas, MD5(GROUP_CONCAT(CONCAT_WS('|',id_vehiculo,nombre,modelo,descripcion,microcontrolador,fecha_registro,activo) ORDER BY id_vehiculo)) AS huella FROM vehiculos
UNION ALL SELECT 'comandos', COUNT(*), MD5(GROUP_CONCAT(CONCAT_WS('|',id_comando,id_vehiculo,nombre,codigo,descripcion,activo) ORDER BY id_comando)) FROM comandos
UNION ALL SELECT 'estado_vehiculo', COUNT(*), MD5(GROUP_CONCAT(CONCAT_WS('|',id_estado,id_vehiculo,id_comando,fecha_actualizacion,conectado) ORDER BY id_estado)) FROM estado_vehiculo
UNION ALL SELECT 'historial_comandos', COUNT(*), MD5(GROUP_CONCAT(CONCAT_WS('|',id_historial,id_vehiculo,id_comando,fecha_hora,origen) ORDER BY id_historial)) FROM historial_comandos
UNION ALL SELECT 'demos', COUNT(*), MD5(GROUP_CONCAT(CONCAT_WS('|',id_demo,id_vehiculo,nombre,descripcion,activo) ORDER BY id_demo)) FROM demos
UNION ALL SELECT 'demo_movimientos', COUNT(*), MD5(GROUP_CONCAT(CONCAT_WS('|',id_demo_movimiento,id_demo,id_comando,orden,duracion_ms,pausa_ms) ORDER BY id_demo_movimiento)) FROM demo_movimientos;

SELECT table_name AS tabla FROM information_schema.tables
 WHERE table_schema = 'vehiculo_iot' ORDER BY table_name;

SELECT COUNT(*) AS procedimientos FROM information_schema.routines
 WHERE routine_schema = 'vehiculo_iot' AND routine_type = 'PROCEDURE';

SELECT id_vehiculo, nombre, activo FROM vehiculos ORDER BY id_vehiculo;
