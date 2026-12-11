USE vehiculo_iot;
DROP TABLE IF EXISTS auditoria;
DELETE FROM schema_migraciones WHERE version = 'V008';
