USE vehiculo_iot;
DROP TABLE IF EXISTS soporte_autorizaciones;
DROP TABLE IF EXISTS asignaciones;
DELETE FROM schema_migraciones WHERE version = 'V005';
