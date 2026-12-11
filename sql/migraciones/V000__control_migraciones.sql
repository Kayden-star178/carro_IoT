-- =====================================================================
-- V000 · Tabla de control de migraciones
-- Registra qué versiones se aplicaron. Antes de ejecutar cualquier Vnnn, consulta:
--   SELECT * FROM schema_migraciones ORDER BY version;
-- Ejecutar con el usuario ADMINISTRADOR de RDS (no con api_iot).
-- =====================================================================
USE vehiculo_iot;

CREATE TABLE IF NOT EXISTS schema_migraciones (
  version      VARCHAR(10)  NOT NULL,
  descripcion  VARCHAR(120) NOT NULL,
  aplicada_en  DATETIME     NOT NULL DEFAULT (UTC_TIMESTAMP()),
  PRIMARY KEY (version)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT IGNORE INTO schema_migraciones(version, descripcion) VALUES ('V000', 'Control de migraciones');
