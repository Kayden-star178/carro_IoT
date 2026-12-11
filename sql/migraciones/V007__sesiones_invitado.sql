-- =====================================================================
-- V007 · Sesiones temporales de invitado con RESERVA EXCLUSIVA por unidad
-- reserva_activa (generada) + UNIQUE: MySQL rechaza una segunda sesión activa
-- sobre la misma unidad aunque dos solicitudes lleguen al mismo tiempo.
-- =====================================================================
USE vehiculo_iot;

CREATE TABLE IF NOT EXISTS sesiones_invitado (
  id_sesion       BIGINT       NOT NULL AUTO_INCREMENT,
  token_hash      CHAR(64)     NOT NULL,
  id_vehiculo     INT          NOT NULL,
  iniciada_en     DATETIME     NOT NULL DEFAULT (UTC_TIMESTAMP()),
  expira_en       DATETIME     NOT NULL,
  finalizada_en   DATETIME     NULL,
  motivo_fin      VARCHAR(20)  NULL,
  reserva_activa  INT          GENERATED ALWAYS AS (CASE WHEN finalizada_en IS NULL THEN id_vehiculo END) STORED,
  PRIMARY KEY (id_sesion),
  UNIQUE KEY uq_invitado_token (token_hash),
  UNIQUE KEY uq_invitado_reserva (reserva_activa),
  KEY ix_invitado_vencimiento (finalizada_en, expira_en),
  CONSTRAINT fk_invitado_vehiculo FOREIGN KEY (id_vehiculo) REFERENCES vehiculos (id_vehiculo)
    ON DELETE RESTRICT ON UPDATE RESTRICT,   -- MySQL 8 no admite CASCADE en la base de una columna generada
  CONSTRAINT ck_invitado_motivo CHECK (motivo_fin IS NULL OR motivo_fin IN ('CERRADA', 'EXPIRADA', 'DESCONEXION', 'ADMIN'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT IGNORE INTO schema_migraciones(version, descripcion) VALUES ('V007', 'Sesiones de invitado');
