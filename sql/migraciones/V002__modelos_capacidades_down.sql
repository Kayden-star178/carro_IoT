USE vehiculo_iot;
DROP TABLE IF EXISTS modelo_capacidades;
DROP TABLE IF EXISTS modelos;
DELETE FROM schema_migraciones WHERE version = 'V002';
