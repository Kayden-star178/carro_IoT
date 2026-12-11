-- =====================================================================
-- V008 · Bitácora de auditoría (sin contraseñas, tokens ni secretos)
-- =====================================================================
USE vehiculo_iot;

CREATE TABLE IF NOT EXISTS auditoria (
  id_auditoria  BIGINT       NOT NULL AUTO_INCREMENT,
  fecha         DATETIME     NOT NULL DEFAULT (UTC_TIMESTAMP()),
  id_actor      INT          NULL,
  rol_actor     VARCHAR(10)  NOT NULL,
  accion        VARCHAR(40)  NOT NULL,
  recurso       VARCHAR(30)  NOT NULL,
  id_recurso    VARCHAR(40)  NULL,
  resultado     VARCHAR(10)  NOT NULL,
  detalle       JSON         NULL,
  PRIMARY KEY (id_auditoria),
  KEY ix_auditoria_fecha (fecha),
  KEY ix_auditoria_recurso (recurso, id_recurso),
  KEY ix_auditoria_actor (id_actor),
  CONSTRAINT fk_auditoria_actor FOREIGN KEY (id_actor) REFERENCES usuarios (id_usuario)
    ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT ck_auditoria_rol CHECK (rol_actor IN ('ADMIN', 'USUARIO', 'INVITADO', 'SISTEMA')),
  CONSTRAINT ck_auditoria_resultado CHECK (resultado IN ('OK', 'RECHAZADO', 'ERROR'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT IGNORE INTO schema_migraciones(version, descripcion) VALUES ('V008', 'Auditoría');
