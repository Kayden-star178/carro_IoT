-- =====================================================================
-- V002 · Modelos comerciales y capacidades reales del hardware por modelo
-- modelo_capacidades: qué códigos admite el modelo, su tipo, duración máxima
-- y si un invitado puede usarlos. Un comando de unidad o paso de DEMO fuera de
-- estas capacidades se rechaza en el backend.
-- =====================================================================
USE vehiculo_iot;

CREATE TABLE IF NOT EXISTS modelos (
  id_modelo    INT          NOT NULL AUTO_INCREMENT,
  nombre       VARCHAR(80)  NOT NULL,
  descripcion  VARCHAR(500) NULL,
  imagen       VARCHAR(255) NULL,
  activo       TINYINT(1)   NOT NULL DEFAULT 1,
  creado_en    DATETIME     NOT NULL DEFAULT (UTC_TIMESTAMP()),
  PRIMARY KEY (id_modelo),
  UNIQUE KEY uq_modelo_nombre (nombre)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS modelo_capacidades (
  id_modelo           INT          NOT NULL,
  codigo              INT          NOT NULL,
  nombre              VARCHAR(60)  NOT NULL,
  tipo                VARCHAR(10)  NOT NULL,
  duracion_max_ms     INT UNSIGNED NOT NULL DEFAULT 5000,
  permitido_invitado  TINYINT(1)   NOT NULL DEFAULT 0,
  PRIMARY KEY (id_modelo, codigo),
  UNIQUE KEY uq_capacidad_nombre (id_modelo, nombre),
  CONSTRAINT fk_capacidad_modelo FOREIGN KEY (id_modelo) REFERENCES modelos (id_modelo)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT ck_capacidad_tipo CHECK (tipo IN ('MANTENER', 'PULSO', 'PARO')),
  CONSTRAINT ck_capacidad_duracion CHECK (duracion_max_ms BETWEEN 0 AND 60000)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT IGNORE INTO schema_migraciones(version, descripcion) VALUES ('V002', 'Modelos y capacidades');
