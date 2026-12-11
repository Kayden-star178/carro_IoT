-- =====================================================================
-- V005 · Historial de propiedad y autorizaciones de soporte
-- asignaciones: una fila por periodo de propiedad (fin NULL = vigente).
--   asignacion_vigente (generada) + UNIQUE impide dos dueños vigentes a la vez.
-- soporte_autorizaciones: el COMPRADOR autoriza al administrador a operar su
--   unidad por tiempo limitado; sin esto el admin no controla unidades vendidas.
-- =====================================================================
USE vehiculo_iot;

CREATE TABLE IF NOT EXISTS asignaciones (
  id_asignacion       INT          NOT NULL AUTO_INCREMENT,
  id_vehiculo         INT          NOT NULL,
  id_usuario          INT          NOT NULL,
  asignado_por        INT          NULL,
  inicio              DATETIME     NOT NULL DEFAULT (UTC_TIMESTAMP()),
  fin                 DATETIME     NULL,
  motivo_fin          VARCHAR(40)  NULL,
  asignacion_vigente  INT          GENERATED ALWAYS AS (CASE WHEN fin IS NULL THEN id_vehiculo END) STORED,
  PRIMARY KEY (id_asignacion),
  UNIQUE KEY uq_asignacion_vigente (asignacion_vigente),
  KEY ix_asignacion_vehiculo (id_vehiculo, inicio),
  KEY ix_asignacion_usuario (id_usuario, fin),
  CONSTRAINT fk_asignacion_vehiculo FOREIGN KEY (id_vehiculo) REFERENCES vehiculos (id_vehiculo)
    ON DELETE RESTRICT ON UPDATE RESTRICT,   -- MySQL 8 no admite CASCADE en la base de una columna generada
  CONSTRAINT fk_asignacion_usuario FOREIGN KEY (id_usuario) REFERENCES usuarios (id_usuario)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_asignacion_admin FOREIGN KEY (asignado_por) REFERENCES usuarios (id_usuario)
    ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS soporte_autorizaciones (
  id_soporte      INT       NOT NULL AUTO_INCREMENT,
  id_vehiculo     INT       NOT NULL,
  id_propietario  INT       NOT NULL,
  otorgada_en     DATETIME  NOT NULL DEFAULT (UTC_TIMESTAMP()),
  expira_en       DATETIME  NOT NULL,
  revocada_en     DATETIME  NULL,
  PRIMARY KEY (id_soporte),
  KEY ix_soporte_vehiculo (id_vehiculo, revocada_en, expira_en),
  CONSTRAINT fk_soporte_vehiculo FOREIGN KEY (id_vehiculo) REFERENCES vehiculos (id_vehiculo)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_soporte_propietario FOREIGN KEY (id_propietario) REFERENCES usuarios (id_usuario)
    ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT IGNORE INTO schema_migraciones(version, descripcion) VALUES ('V005', 'Asignaciones y soporte');
