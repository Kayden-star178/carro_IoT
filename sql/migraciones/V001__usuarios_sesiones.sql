-- =====================================================================
-- V001 · Usuarios (Administrador / Usuario) y sesiones de inicio de sesión
-- No crea ninguna cuenta: el primer administrador se crea en el servidor con
-- un script que pide la contraseña (nunca se guarda una contraseña en SQL).
-- En sesiones solo se guarda el HASH SHA-256 del token, nunca el token.
-- =====================================================================
USE vehiculo_iot;

CREATE TABLE IF NOT EXISTS usuarios (
  id_usuario     INT          NOT NULL AUTO_INCREMENT,
  email          VARCHAR(120) NOT NULL,
  nombre         VARCHAR(100) NOT NULL,
  password_hash  VARCHAR(255) NOT NULL,
  rol            VARCHAR(10)  NOT NULL,
  activo         TINYINT(1)   NOT NULL DEFAULT 1,
  creado_en      DATETIME     NOT NULL DEFAULT (UTC_TIMESTAMP()),
  actualizado_en DATETIME     NULL,
  eliminado_en   DATETIME     NULL,
  PRIMARY KEY (id_usuario),
  UNIQUE KEY uq_usuario_email (email),
  KEY ix_usuario_rol (rol, activo),
  CONSTRAINT ck_usuario_rol CHECK (rol IN ('ADMIN', 'USUARIO'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS sesiones (
  id_sesion    BIGINT     NOT NULL AUTO_INCREMENT,
  token_hash   CHAR(64)   NOT NULL,
  id_usuario   INT        NOT NULL,
  creada_en    DATETIME   NOT NULL DEFAULT (UTC_TIMESTAMP()),
  expira_en    DATETIME   NOT NULL,
  revocada_en  DATETIME   NULL,
  PRIMARY KEY (id_sesion),
  UNIQUE KEY uq_sesion_token (token_hash),
  KEY ix_sesion_usuario (id_usuario, revocada_en),
  CONSTRAINT fk_sesion_usuario FOREIGN KEY (id_usuario) REFERENCES usuarios (id_usuario)
    ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT IGNORE INTO schema_migraciones(version, descripcion) VALUES ('V001', 'Usuarios y sesiones');
