-- =====================================================================
-- V006 · Demos de fábrica (empresa) y privadas (comprador), con baja lógica
-- Las DEMO existentes quedan como FABRICA. sp_crear_demo sigue funcionando
-- (las columnas nuevas tienen valor por omisión o admiten NULL).
-- =====================================================================
USE vehiculo_iot;

ALTER TABLE demos
  ADD COLUMN tipo            VARCHAR(8) NOT NULL DEFAULT 'FABRICA' AFTER descripcion,
  ADD COLUMN id_propietario  INT        NULL AFTER tipo,
  ADD COLUMN eliminado_en    DATETIME   NULL AFTER activo,
  ADD KEY ix_demo_propietario (id_propietario),
  ADD CONSTRAINT fk_demo_propietario FOREIGN KEY (id_propietario) REFERENCES usuarios (id_usuario)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT ck_demo_tipo CHECK (tipo IN ('FABRICA', 'PRIVADA'));

INSERT IGNORE INTO schema_migraciones(version, descripcion) VALUES ('V006', 'Demos de fábrica y privadas');
