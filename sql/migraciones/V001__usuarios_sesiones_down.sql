USE vehiculo_iot;
DROP TABLE IF EXISTS sesiones;
DROP TABLE IF EXISTS usuarios;
DELETE FROM schema_migraciones WHERE version = 'V001';
