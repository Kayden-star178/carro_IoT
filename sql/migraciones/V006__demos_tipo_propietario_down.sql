USE vehiculo_iot;
ALTER TABLE demos DROP FOREIGN KEY fk_demo_propietario, DROP CONSTRAINT ck_demo_tipo;
ALTER TABLE demos DROP INDEX ix_demo_propietario, DROP COLUMN tipo, DROP COLUMN id_propietario, DROP COLUMN eliminado_en;
DELETE FROM schema_migraciones WHERE version = 'V006';
