-- =====================================================================
-- V003 · vehiculos pasa a representar la UNIDAD física
-- Solo AGREGA columnas que admiten NULL o tienen valor por omisión, para que
-- sp_crear_vehiculo y los demás SP existentes sigan funcionando sin cambios.
-- id_vehiculo NO cambia (lo usan Control, Monitoreo, WSS y el firmware).
-- NOTA: en MySQL cada ALTER TABLE hace commit implícito.
-- =====================================================================
USE vehiculo_iot;

ALTER TABLE vehiculos
  ADD COLUMN id_modelo              INT          NULL AFTER id_vehiculo,
  ADD COLUMN numero_serie           VARCHAR(40)  NULL AFTER id_modelo,
  ADD COLUMN estado_comercial       VARCHAR(12)  NOT NULL DEFAULT 'DISPONIBLE' AFTER activo,
  ADD COLUMN id_propietario         INT          NULL AFTER estado_comercial,
  ADD COLUMN dispositivo_clave_hash CHAR(64)     NULL AFTER id_propietario,
  ADD COLUMN eliminado_en           DATETIME     NULL AFTER dispositivo_clave_hash,
  ADD UNIQUE KEY uq_vehiculo_serie (numero_serie),
  ADD KEY ix_vehiculo_estado (estado_comercial),
  ADD KEY ix_vehiculo_propietario (id_propietario),
  ADD CONSTRAINT fk_vehiculo_modelo FOREIGN KEY (id_modelo) REFERENCES modelos (id_modelo)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT fk_vehiculo_propietario FOREIGN KEY (id_propietario) REFERENCES usuarios (id_usuario)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT ck_vehiculo_estado CHECK (estado_comercial IN ('DISPONIBLE', 'ASIGNADO', 'EXHIBICION', 'INACTIVO'));

INSERT IGNORE INTO schema_migraciones(version, descripcion) VALUES ('V003', 'vehiculos como unidad física');
