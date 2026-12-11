USE vehiculo_iot;
ALTER TABLE vehiculos
  DROP FOREIGN KEY fk_vehiculo_modelo,
  DROP FOREIGN KEY fk_vehiculo_propietario,
  DROP CONSTRAINT ck_vehiculo_estado;
ALTER TABLE vehiculos
  DROP INDEX uq_vehiculo_serie,
  DROP INDEX ix_vehiculo_estado,
  DROP INDEX ix_vehiculo_propietario,
  DROP COLUMN id_modelo,
  DROP COLUMN numero_serie,
  DROP COLUMN estado_comercial,
  DROP COLUMN id_propietario,
  DROP COLUMN dispositivo_clave_hash,
  DROP COLUMN eliminado_en;
DELETE FROM schema_migraciones WHERE version = 'V003';
