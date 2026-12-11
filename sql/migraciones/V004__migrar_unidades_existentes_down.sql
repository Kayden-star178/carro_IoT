-- Reversión de datos de V004 (solo en pruebas). No toca historial ni comandos.
USE vehiculo_iot;
-- Workbench activa "Safe Updates" por omisión y bloquearía estos UPDATE/DELETE por nombre.
-- Solo afecta a esta sesión.
SET SQL_SAFE_UPDATES = 0;
UPDATE vehiculos SET id_modelo = NULL, numero_serie = NULL, estado_comercial = 'DISPONIBLE';
DELETE mc FROM modelo_capacidades mc JOIN modelos m ON m.id_modelo = mc.id_modelo WHERE m.nombre = 'Excavadora IoT';
DELETE FROM modelos WHERE nombre = 'Excavadora IoT';
DELETE FROM schema_migraciones WHERE version = 'V004';
