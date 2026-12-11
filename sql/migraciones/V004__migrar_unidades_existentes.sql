-- =====================================================================
-- V004 · Migración de datos existentes (sin borrar ni cambiar IDs)
-- 1. Crea el modelo "Excavadora IoT" con las capacidades reales del hardware
--    (códigos del catálogo cargado en la práctica 3.1).
-- 2. Liga las unidades actuales cuyo nombre contiene "Excavadora" a ese modelo,
--    les genera número de serie y estado comercial.
-- 3. Deja la unidad de exhibición indicada en @unidad_exhibicion.
-- Revisa @unidad_exhibicion antes de ejecutar.
-- =====================================================================
USE vehiculo_iot;
-- Workbench activa "Safe Updates" por omisión y bloquearía estos UPDATE/DELETE por nombre.
-- Solo afecta a esta sesión.
SET SQL_SAFE_UPDATES = 0;

SET @unidad_exhibicion = 2;   -- id_vehiculo que quedará en EXHIBICION (invitados)

INSERT INTO modelos (nombre, descripcion, imagen)
SELECT 'Excavadora IoT',
       'Mini excavadora a control remoto: avance, giro de orugas y cabina, brazo, luz y sonido.',
       'assets/img/modelos/excavadora.svg'
WHERE NOT EXISTS (SELECT 1 FROM modelos WHERE nombre = 'Excavadora IoT');

SET @modelo_excavadora = (SELECT id_modelo FROM modelos WHERE nombre = 'Excavadora IoT');

-- Capacidades: (código, nombre, tipo, duración máx. ms, permitido a invitado)
-- Invitado: todo menos VELOCIDAD (decisión del proyecto); las DEMO se restringen en el backend.
INSERT IGNORE INTO modelo_capacidades (id_modelo, codigo, nombre, tipo, duracion_max_ms, permitido_invitado) VALUES
  (@modelo_excavadora,  0, 'DETENER',                'PARO',        0, 1),
  (@modelo_excavadora,  1, 'ADELANTE',               'MANTENER', 5000, 1),
  (@modelo_excavadora,  2, 'ATRAS',                  'MANTENER', 5000, 1),
  (@modelo_excavadora,  3, 'GIRAR_IZQUIERDA',        'MANTENER', 5000, 1),
  (@modelo_excavadora,  4, 'GIRAR_DERECHA',          'MANTENER', 5000, 1),
  (@modelo_excavadora,  7, 'SUBIR_BRAZO',            'MANTENER', 5000, 1),
  (@modelo_excavadora,  8, 'BAJAR_BRAZO',            'MANTENER', 5000, 1),
  (@modelo_excavadora,  9, 'LUZ',                    'PULSO',    1000, 1),
  (@modelo_excavadora, 10, 'ACTIVAR_SONIDO',         'PULSO',    1000, 1),
  (@modelo_excavadora, 11, 'DESACTIVAR_SONIDO',      'PULSO',    1000, 1),
  (@modelo_excavadora, 13, 'GIRAR_CABINA_IZQUIERDA', 'MANTENER', 5000, 1),
  (@modelo_excavadora, 14, 'GIRAR_CABINA_DERECHA',   'MANTENER', 5000, 1),
  (@modelo_excavadora, 15, 'VELOCIDAD',              'PULSO',    1000, 0);

-- Unidades existentes de excavadora: modelo, número de serie y estado comercial.
UPDATE vehiculos
   SET id_modelo = @modelo_excavadora,
       numero_serie = COALESCE(numero_serie, CONCAT('EXC-', LPAD(id_vehiculo, 4, '0')))
 WHERE id_modelo IS NULL
   AND nombre LIKE '%Excavadora%';

UPDATE vehiculos SET estado_comercial = 'INACTIVO'
 WHERE activo = 0 AND estado_comercial = 'DISPONIBLE';

UPDATE vehiculos SET estado_comercial = 'EXHIBICION'
 WHERE id_vehiculo = @unidad_exhibicion AND activo = 1;

INSERT IGNORE INTO schema_migraciones(version, descripcion) VALUES ('V004', 'Migración de unidades existentes');

-- Resultado para revisar
SELECT id_vehiculo, nombre, id_modelo, numero_serie, estado_comercial FROM vehiculos ORDER BY id_vehiculo;
