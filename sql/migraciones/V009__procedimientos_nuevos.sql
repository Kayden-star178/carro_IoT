-- =====================================================================
-- V009 · Procedimientos almacenados NUEVOS (los 21 existentes no se modifican)
-- Así el usuario api_iot conserva solo el privilegio EXECUTE.
-- Todas las fechas nuevas se escriben con UTC_TIMESTAMP() (independiente de la
-- zona de la sesión). Las transacciones las controla el backend.
-- Ejecutar con el usuario ADMINISTRADOR de RDS.
-- =====================================================================
USE vehiculo_iot;

DELIMITER $$

-- ============================ USUARIOS ============================
DROP PROCEDURE IF EXISTS sp_crear_usuario $$
CREATE PROCEDURE sp_crear_usuario(IN p_email VARCHAR(120), IN p_nombre VARCHAR(100),
                                  IN p_password_hash VARCHAR(255), IN p_rol VARCHAR(10))
BEGIN
  INSERT INTO usuarios (email, nombre, password_hash, rol) VALUES (LOWER(p_email), p_nombre, p_password_hash, p_rol);
  SELECT LAST_INSERT_ID() AS id_usuario;
END $$

DROP PROCEDURE IF EXISTS sp_obtener_usuario_por_email $$
CREATE PROCEDURE sp_obtener_usuario_por_email(IN p_email VARCHAR(120))
BEGIN
  -- Uso exclusivo del inicio de sesión (incluye el hash para verificarlo en el servidor).
  SELECT id_usuario, email, nombre, password_hash, rol, activo, eliminado_en
    FROM usuarios WHERE email = LOWER(p_email);
END $$

DROP PROCEDURE IF EXISTS sp_obtener_usuario $$
CREATE PROCEDURE sp_obtener_usuario(IN p_id_usuario INT)
BEGIN
  SELECT id_usuario, email, nombre, rol, activo, creado_en, actualizado_en, eliminado_en
    FROM usuarios WHERE id_usuario = p_id_usuario;
END $$

DROP PROCEDURE IF EXISTS sp_listar_usuarios $$
CREATE PROCEDURE sp_listar_usuarios(IN p_rol VARCHAR(10), IN p_buscar VARCHAR(60),
                                    IN p_limite INT, IN p_desplazamiento INT)
BEGIN
  SELECT u.id_usuario, u.email, u.nombre, u.rol, u.activo, u.creado_en,
         (SELECT COUNT(*) FROM vehiculos v WHERE v.id_propietario = u.id_usuario AND v.eliminado_en IS NULL) AS unidades,
         COUNT(*) OVER () AS total
    FROM usuarios u
   WHERE u.eliminado_en IS NULL
     AND (p_rol IS NULL OR u.rol = p_rol)
     AND (p_buscar IS NULL OR u.email LIKE CONCAT('%', p_buscar, '%') OR u.nombre LIKE CONCAT('%', p_buscar, '%'))
   ORDER BY u.nombre, u.id_usuario
   LIMIT p_limite OFFSET p_desplazamiento;
END $$

DROP PROCEDURE IF EXISTS sp_actualizar_usuario $$
CREATE PROCEDURE sp_actualizar_usuario(IN p_id_usuario INT, IN p_nombre VARCHAR(100),
                                       IN p_rol VARCHAR(10), IN p_activo BOOLEAN)
BEGIN
  DECLARE v_rol_anterior VARCHAR(10);
  SELECT rol INTO v_rol_anterior FROM usuarios WHERE id_usuario = p_id_usuario;
  UPDATE usuarios SET nombre = p_nombre, rol = p_rol, activo = p_activo, actualizado_en = UTC_TIMESTAMP()
   WHERE id_usuario = p_id_usuario AND eliminado_en IS NULL;
  -- Desactivar la cuenta o cambiar su rol invalida de inmediato las sesiones abiertas.
  IF p_activo = 0 OR v_rol_anterior <> p_rol THEN
    UPDATE sesiones SET revocada_en = UTC_TIMESTAMP() WHERE id_usuario = p_id_usuario AND revocada_en IS NULL;
  END IF;
END $$

DROP PROCEDURE IF EXISTS sp_actualizar_password $$
CREATE PROCEDURE sp_actualizar_password(IN p_id_usuario INT, IN p_password_hash VARCHAR(255))
BEGIN
  UPDATE usuarios SET password_hash = p_password_hash, actualizado_en = UTC_TIMESTAMP() WHERE id_usuario = p_id_usuario;
  UPDATE sesiones SET revocada_en = UTC_TIMESTAMP() WHERE id_usuario = p_id_usuario AND revocada_en IS NULL;
END $$

-- ============================ SESIONES ============================
DROP PROCEDURE IF EXISTS sp_crear_sesion $$
CREATE PROCEDURE sp_crear_sesion(IN p_id_usuario INT, IN p_token_hash CHAR(64), IN p_segundos INT)
BEGIN
  INSERT INTO sesiones (token_hash, id_usuario, expira_en)
  VALUES (p_token_hash, p_id_usuario, UTC_TIMESTAMP() + INTERVAL p_segundos SECOND);
  SELECT id_sesion, expira_en FROM sesiones WHERE id_sesion = LAST_INSERT_ID();
END $$

DROP PROCEDURE IF EXISTS sp_validar_sesion $$
CREATE PROCEDURE sp_validar_sesion(IN p_token_hash CHAR(64))
BEGIN
  SELECT s.id_sesion, s.expira_en, u.id_usuario, u.email, u.nombre, u.rol
    FROM sesiones s JOIN usuarios u ON u.id_usuario = s.id_usuario
   WHERE s.token_hash = p_token_hash
     AND s.revocada_en IS NULL
     AND s.expira_en > UTC_TIMESTAMP()
     AND u.activo = 1 AND u.eliminado_en IS NULL;
END $$

DROP PROCEDURE IF EXISTS sp_revocar_sesion $$
CREATE PROCEDURE sp_revocar_sesion(IN p_token_hash CHAR(64))
BEGIN
  UPDATE sesiones SET revocada_en = UTC_TIMESTAMP() WHERE token_hash = p_token_hash AND revocada_en IS NULL;
END $$

DROP PROCEDURE IF EXISTS sp_revocar_sesiones_usuario $$
CREATE PROCEDURE sp_revocar_sesiones_usuario(IN p_id_usuario INT)
BEGIN
  UPDATE sesiones SET revocada_en = UTC_TIMESTAMP() WHERE id_usuario = p_id_usuario AND revocada_en IS NULL;
END $$

-- ============================ MODELOS ============================
DROP PROCEDURE IF EXISTS sp_crear_modelo $$
CREATE PROCEDURE sp_crear_modelo(IN p_nombre VARCHAR(80), IN p_descripcion VARCHAR(500), IN p_imagen VARCHAR(255))
BEGIN
  INSERT INTO modelos (nombre, descripcion, imagen) VALUES (p_nombre, p_descripcion, p_imagen);
  SELECT LAST_INSERT_ID() AS id_modelo;
END $$

DROP PROCEDURE IF EXISTS sp_listar_modelos $$
CREATE PROCEDURE sp_listar_modelos(IN p_solo_activos BOOLEAN)
BEGIN
  SELECT m.id_modelo, m.nombre, m.descripcion, m.imagen, m.activo, m.creado_en,
         (SELECT COUNT(*) FROM vehiculos v WHERE v.id_modelo = m.id_modelo AND v.eliminado_en IS NULL) AS unidades,
         (SELECT COUNT(*) FROM vehiculos v WHERE v.id_modelo = m.id_modelo AND v.eliminado_en IS NULL
                                             AND v.estado_comercial = 'EXHIBICION') AS unidades_exhibicion,
         (SELECT COUNT(*) FROM modelo_capacidades c WHERE c.id_modelo = m.id_modelo) AS capacidades
    FROM modelos m
   WHERE (p_solo_activos = 0 OR m.activo = 1)
   ORDER BY m.nombre;
END $$

DROP PROCEDURE IF EXISTS sp_obtener_modelo $$
CREATE PROCEDURE sp_obtener_modelo(IN p_id_modelo INT)
BEGIN
  SELECT id_modelo, nombre, descripcion, imagen, activo, creado_en FROM modelos WHERE id_modelo = p_id_modelo;
END $$

DROP PROCEDURE IF EXISTS sp_actualizar_modelo $$
CREATE PROCEDURE sp_actualizar_modelo(IN p_id_modelo INT, IN p_nombre VARCHAR(80), IN p_descripcion VARCHAR(500),
                                      IN p_imagen VARCHAR(255), IN p_activo BOOLEAN)
BEGIN
  UPDATE modelos SET nombre = p_nombre, descripcion = p_descripcion, imagen = p_imagen, activo = p_activo
   WHERE id_modelo = p_id_modelo;
END $$

DROP PROCEDURE IF EXISTS sp_guardar_capacidad $$
CREATE PROCEDURE sp_guardar_capacidad(IN p_id_modelo INT, IN p_codigo INT, IN p_nombre VARCHAR(60),
                                      IN p_tipo VARCHAR(10), IN p_duracion_max_ms INT, IN p_permitido_invitado BOOLEAN)
BEGIN
  INSERT INTO modelo_capacidades (id_modelo, codigo, nombre, tipo, duracion_max_ms, permitido_invitado)
  VALUES (p_id_modelo, p_codigo, p_nombre, p_tipo, p_duracion_max_ms, p_permitido_invitado)
  ON DUPLICATE KEY UPDATE nombre = p_nombre, tipo = p_tipo,
                          duracion_max_ms = p_duracion_max_ms, permitido_invitado = p_permitido_invitado;
END $$

DROP PROCEDURE IF EXISTS sp_eliminar_capacidad $$
CREATE PROCEDURE sp_eliminar_capacidad(IN p_id_modelo INT, IN p_codigo INT)
BEGIN
  DELETE FROM modelo_capacidades WHERE id_modelo = p_id_modelo AND codigo = p_codigo;
END $$

DROP PROCEDURE IF EXISTS sp_obtener_capacidades $$
CREATE PROCEDURE sp_obtener_capacidades(IN p_id_modelo INT)
BEGIN
  SELECT id_modelo, codigo, nombre, tipo, duracion_max_ms, permitido_invitado
    FROM modelo_capacidades WHERE id_modelo = p_id_modelo ORDER BY codigo;
END $$

-- ============================ UNIDADES ============================
DROP PROCEDURE IF EXISTS sp_registrar_unidad $$
CREATE PROCEDURE sp_registrar_unidad(IN p_id_modelo INT, IN p_numero_serie VARCHAR(40), IN p_nombre VARCHAR(80),
                                     IN p_descripcion VARCHAR(255), IN p_microcontrolador VARCHAR(50),
                                     IN p_estado_comercial VARCHAR(12))
BEGIN
  DECLARE v_id INT;
  INSERT INTO vehiculos (id_modelo, numero_serie, nombre, modelo, descripcion, microcontrolador, estado_comercial)
  SELECT p_id_modelo, p_numero_serie, p_nombre, m.nombre, p_descripcion, p_microcontrolador, p_estado_comercial
    FROM modelos m WHERE m.id_modelo = p_id_modelo;
  SET v_id = LAST_INSERT_ID();
  -- El catálogo de la unidad se crea con las capacidades del modelo.
  INSERT INTO comandos (id_vehiculo, nombre, codigo, descripcion)
  SELECT v_id, c.nombre, c.codigo, CONCAT('Capacidad del modelo (', c.tipo, ')')
    FROM modelo_capacidades c WHERE c.id_modelo = p_id_modelo;
  SELECT v_id AS id_vehiculo;
END $$

DROP PROCEDURE IF EXISTS sp_listar_unidades $$
CREATE PROCEDURE sp_listar_unidades(IN p_estado VARCHAR(12), IN p_id_modelo INT, IN p_id_propietario INT,
                                    IN p_buscar VARCHAR(60), IN p_limite INT, IN p_desplazamiento INT)
BEGIN
  SELECT v.id_vehiculo, v.numero_serie, v.nombre, v.id_modelo, m.nombre AS modelo_comercial,
         v.estado_comercial, v.activo, v.id_propietario, u.nombre AS propietario, u.email AS propietario_email,
         v.microcontrolador, v.fecha_registro, (v.dispositivo_clave_hash IS NOT NULL) AS tiene_clave_dispositivo,
         COUNT(*) OVER () AS total
    FROM vehiculos v
    LEFT JOIN modelos m ON m.id_modelo = v.id_modelo
    LEFT JOIN usuarios u ON u.id_usuario = v.id_propietario
   WHERE v.eliminado_en IS NULL
     AND (p_estado IS NULL OR v.estado_comercial = p_estado)
     AND (p_id_modelo IS NULL OR v.id_modelo = p_id_modelo)
     AND (p_id_propietario IS NULL OR v.id_propietario = p_id_propietario)
     AND (p_buscar IS NULL OR v.nombre LIKE CONCAT('%', p_buscar, '%') OR v.numero_serie LIKE CONCAT('%', p_buscar, '%'))
   ORDER BY v.id_vehiculo
   LIMIT p_limite OFFSET p_desplazamiento;
END $$

DROP PROCEDURE IF EXISTS sp_obtener_unidad $$
CREATE PROCEDURE sp_obtener_unidad(IN p_id_vehiculo INT)
BEGIN
  SELECT v.id_vehiculo, v.numero_serie, v.nombre, v.descripcion, v.microcontrolador, v.fecha_registro,
         v.id_modelo, m.nombre AS modelo_comercial, v.estado_comercial, v.activo, v.eliminado_en,
         v.id_propietario, u.nombre AS propietario, u.email AS propietario_email,
         (v.dispositivo_clave_hash IS NOT NULL) AS tiene_clave_dispositivo
    FROM vehiculos v
    LEFT JOIN modelos m ON m.id_modelo = v.id_modelo
    LEFT JOIN usuarios u ON u.id_usuario = v.id_propietario
   WHERE v.id_vehiculo = p_id_vehiculo;
END $$

DROP PROCEDURE IF EXISTS sp_actualizar_unidad $$
CREATE PROCEDURE sp_actualizar_unidad(IN p_id_vehiculo INT, IN p_numero_serie VARCHAR(40), IN p_nombre VARCHAR(80),
                                      IN p_descripcion VARCHAR(255), IN p_microcontrolador VARCHAR(50),
                                      IN p_estado_comercial VARCHAR(12))
BEGIN
  -- El paso a/desde ASIGNADO solo ocurre con sp_asignar_unidad / sp_liberar_unidad.
  UPDATE vehiculos
     SET numero_serie = p_numero_serie, nombre = p_nombre, descripcion = p_descripcion,
         microcontrolador = p_microcontrolador, estado_comercial = p_estado_comercial,
         activo = (p_estado_comercial <> 'INACTIVO')
   WHERE id_vehiculo = p_id_vehiculo AND eliminado_en IS NULL;
END $$

DROP PROCEDURE IF EXISTS sp_baja_unidad $$
CREATE PROCEDURE sp_baja_unidad(IN p_id_vehiculo INT)
BEGIN
  -- Baja LÓGICA: no se borra la unidad ni su historial (las FK actuales son CASCADE).
  UPDATE asignaciones SET fin = UTC_TIMESTAMP(), motivo_fin = 'BAJA' WHERE id_vehiculo = p_id_vehiculo AND fin IS NULL;
  UPDATE soporte_autorizaciones SET revocada_en = UTC_TIMESTAMP() WHERE id_vehiculo = p_id_vehiculo AND revocada_en IS NULL;
  UPDATE sesiones_invitado SET finalizada_en = UTC_TIMESTAMP(), motivo_fin = 'ADMIN'
   WHERE id_vehiculo = p_id_vehiculo AND finalizada_en IS NULL;
  UPDATE vehiculos SET estado_comercial = 'INACTIVO', activo = 0, id_propietario = NULL, eliminado_en = UTC_TIMESTAMP()
   WHERE id_vehiculo = p_id_vehiculo AND eliminado_en IS NULL;
END $$

DROP PROCEDURE IF EXISTS sp_guardar_clave_dispositivo $$
CREATE PROCEDURE sp_guardar_clave_dispositivo(IN p_id_vehiculo INT, IN p_hash CHAR(64))
BEGIN
  UPDATE vehiculos SET dispositivo_clave_hash = p_hash WHERE id_vehiculo = p_id_vehiculo;
END $$

DROP PROCEDURE IF EXISTS sp_obtener_clave_dispositivo $$
CREATE PROCEDURE sp_obtener_clave_dispositivo(IN p_id_vehiculo INT)
BEGIN
  SELECT id_vehiculo, dispositivo_clave_hash FROM vehiculos WHERE id_vehiculo = p_id_vehiculo AND eliminado_en IS NULL;
END $$

-- ============================ ASIGNACIONES ============================
DROP PROCEDURE IF EXISTS sp_asignar_unidad $$
CREATE PROCEDURE sp_asignar_unidad(IN p_id_vehiculo INT, IN p_id_usuario INT, IN p_id_admin INT)
BEGIN
  -- Cierra la propiedad anterior, revoca el soporte del titular anterior y abre la nueva.
  UPDATE asignaciones SET fin = UTC_TIMESTAMP(), motivo_fin = 'REASIGNADA'
   WHERE id_vehiculo = p_id_vehiculo AND fin IS NULL;
  UPDATE soporte_autorizaciones SET revocada_en = UTC_TIMESTAMP()
   WHERE id_vehiculo = p_id_vehiculo AND revocada_en IS NULL;
  UPDATE sesiones_invitado SET finalizada_en = UTC_TIMESTAMP(), motivo_fin = 'ADMIN'
   WHERE id_vehiculo = p_id_vehiculo AND finalizada_en IS NULL;
  INSERT INTO asignaciones (id_vehiculo, id_usuario, asignado_por) VALUES (p_id_vehiculo, p_id_usuario, p_id_admin);
  UPDATE vehiculos SET id_propietario = p_id_usuario, estado_comercial = 'ASIGNADO', activo = 1
   WHERE id_vehiculo = p_id_vehiculo AND eliminado_en IS NULL;
  SELECT LAST_INSERT_ID() AS id_asignacion;
END $$

DROP PROCEDURE IF EXISTS sp_liberar_unidad $$
CREATE PROCEDURE sp_liberar_unidad(IN p_id_vehiculo INT)
BEGIN
  UPDATE asignaciones SET fin = UTC_TIMESTAMP(), motivo_fin = 'LIBERADA' WHERE id_vehiculo = p_id_vehiculo AND fin IS NULL;
  UPDATE soporte_autorizaciones SET revocada_en = UTC_TIMESTAMP() WHERE id_vehiculo = p_id_vehiculo AND revocada_en IS NULL;
  UPDATE vehiculos SET id_propietario = NULL, estado_comercial = 'DISPONIBLE'
   WHERE id_vehiculo = p_id_vehiculo AND eliminado_en IS NULL;
END $$

DROP PROCEDURE IF EXISTS sp_listar_asignaciones $$
CREATE PROCEDURE sp_listar_asignaciones(IN p_id_vehiculo INT)
BEGIN
  SELECT a.id_asignacion, a.id_vehiculo, a.id_usuario, u.nombre AS usuario, u.email,
         a.asignado_por, ad.nombre AS asignado_por_nombre, a.inicio, a.fin, a.motivo_fin
    FROM asignaciones a
    JOIN usuarios u ON u.id_usuario = a.id_usuario
    LEFT JOIN usuarios ad ON ad.id_usuario = a.asignado_por
   WHERE a.id_vehiculo = p_id_vehiculo
   ORDER BY a.inicio DESC, a.id_asignacion DESC;
END $$

DROP PROCEDURE IF EXISTS sp_listar_unidades_usuario $$
CREATE PROCEDURE sp_listar_unidades_usuario(IN p_id_usuario INT)
BEGIN
  SELECT v.id_vehiculo, v.numero_serie, v.nombre, v.id_modelo, m.nombre AS modelo_comercial, v.estado_comercial,
         EXISTS (SELECT 1 FROM soporte_autorizaciones s WHERE s.id_vehiculo = v.id_vehiculo
                    AND s.revocada_en IS NULL AND s.expira_en > UTC_TIMESTAMP()) AS soporte_vigente
    FROM vehiculos v LEFT JOIN modelos m ON m.id_modelo = v.id_modelo
   WHERE v.id_propietario = p_id_usuario AND v.eliminado_en IS NULL
   ORDER BY v.nombre, v.id_vehiculo;
END $$

-- ============================ SOPORTE ============================
DROP PROCEDURE IF EXISTS sp_otorgar_soporte $$
CREATE PROCEDURE sp_otorgar_soporte(IN p_id_vehiculo INT, IN p_id_propietario INT, IN p_minutos INT)
BEGIN
  UPDATE soporte_autorizaciones SET revocada_en = UTC_TIMESTAMP() WHERE id_vehiculo = p_id_vehiculo AND revocada_en IS NULL;
  INSERT INTO soporte_autorizaciones (id_vehiculo, id_propietario, expira_en)
  VALUES (p_id_vehiculo, p_id_propietario, UTC_TIMESTAMP() + INTERVAL p_minutos MINUTE);
  SELECT id_soporte, expira_en FROM soporte_autorizaciones WHERE id_soporte = LAST_INSERT_ID();
END $$

DROP PROCEDURE IF EXISTS sp_revocar_soporte $$
CREATE PROCEDURE sp_revocar_soporte(IN p_id_vehiculo INT)
BEGIN
  UPDATE soporte_autorizaciones SET revocada_en = UTC_TIMESTAMP() WHERE id_vehiculo = p_id_vehiculo AND revocada_en IS NULL;
END $$

-- ============================ AUTORIZACIÓN ============================
DROP PROCEDURE IF EXISTS sp_contexto_acceso_unidad $$
CREATE PROCEDURE sp_contexto_acceso_unidad(IN p_id_vehiculo INT)
BEGIN
  -- Datos mínimos para que el backend decida si un actor puede ver/operar la unidad.
  SELECT v.id_vehiculo, v.id_modelo, v.estado_comercial, v.activo, v.id_propietario, v.eliminado_en,
         EXISTS (SELECT 1 FROM soporte_autorizaciones s WHERE s.id_vehiculo = v.id_vehiculo
                    AND s.revocada_en IS NULL AND s.expira_en > UTC_TIMESTAMP()) AS soporte_vigente,
         (SELECT si.id_sesion FROM sesiones_invitado si WHERE si.id_vehiculo = v.id_vehiculo
             AND si.finalizada_en IS NULL AND si.expira_en > UTC_TIMESTAMP() LIMIT 1) AS id_sesion_invitado
    FROM vehiculos v WHERE v.id_vehiculo = p_id_vehiculo;
END $$

-- ============================ DEMOS ============================
DROP PROCEDURE IF EXISTS sp_crear_demo_tipada $$
CREATE PROCEDURE sp_crear_demo_tipada(IN p_id_vehiculo INT, IN p_nombre VARCHAR(80), IN p_descripcion VARCHAR(255),
                                      IN p_tipo VARCHAR(8), IN p_id_propietario INT)
BEGIN
  INSERT INTO demos (id_vehiculo, nombre, descripcion, tipo, id_propietario)
  VALUES (p_id_vehiculo, p_nombre, p_descripcion, p_tipo, p_id_propietario);
  SELECT LAST_INSERT_ID() AS id_demo;
END $$

DROP PROCEDURE IF EXISTS sp_baja_demo $$
CREATE PROCEDURE sp_baja_demo(IN p_id_demo INT)
BEGIN
  UPDATE demos SET activo = 0, eliminado_en = UTC_TIMESTAMP() WHERE id_demo = p_id_demo AND eliminado_en IS NULL;
END $$

-- ============================ INVITADOS ============================
DROP PROCEDURE IF EXISTS sp_listar_exhibicion $$
CREATE PROCEDURE sp_listar_exhibicion()
BEGIN
  -- Catálogo público: solo unidades de exhibición; sin datos de compradores.
  SELECT v.id_vehiculo, v.nombre, v.id_modelo, m.nombre AS modelo_comercial, m.descripcion, m.imagen,
         EXISTS (SELECT 1 FROM sesiones_invitado si WHERE si.id_vehiculo = v.id_vehiculo
                    AND si.finalizada_en IS NULL AND si.expira_en > UTC_TIMESTAMP()) AS ocupada,
         (SELECT GREATEST(0, TIMESTAMPDIFF(SECOND, UTC_TIMESTAMP(), si.expira_en)) FROM sesiones_invitado si
           WHERE si.id_vehiculo = v.id_vehiculo AND si.finalizada_en IS NULL AND si.expira_en > UTC_TIMESTAMP()
           LIMIT 1) AS segundos_para_liberar
    FROM vehiculos v JOIN modelos m ON m.id_modelo = v.id_modelo
   WHERE v.estado_comercial = 'EXHIBICION' AND v.activo = 1 AND v.eliminado_en IS NULL AND m.activo = 1
   ORDER BY m.nombre, v.id_vehiculo;
END $$

DROP PROCEDURE IF EXISTS sp_iniciar_sesion_invitado $$
CREATE PROCEDURE sp_iniciar_sesion_invitado(IN p_id_vehiculo INT, IN p_token_hash CHAR(64), IN p_segundos INT)
BEGIN
  -- Libera una reserva vencida de esa unidad; si otra sigue vigente, el INSERT falla por
  -- uq_invitado_reserva (el backend responde 409 "ocupada").
  UPDATE sesiones_invitado SET finalizada_en = UTC_TIMESTAMP(), motivo_fin = 'EXPIRADA'
   WHERE id_vehiculo = p_id_vehiculo AND finalizada_en IS NULL AND expira_en <= UTC_TIMESTAMP();
  INSERT INTO sesiones_invitado (token_hash, id_vehiculo, expira_en)
  VALUES (p_token_hash, p_id_vehiculo, UTC_TIMESTAMP() + INTERVAL p_segundos SECOND);
  SELECT id_sesion, id_vehiculo, expira_en, p_segundos AS segundos_restantes
    FROM sesiones_invitado WHERE id_sesion = LAST_INSERT_ID();
END $$

DROP PROCEDURE IF EXISTS sp_obtener_sesion_invitado $$
CREATE PROCEDURE sp_obtener_sesion_invitado(IN p_token_hash CHAR(64))
BEGIN
  SELECT id_sesion, id_vehiculo, iniciada_en, expira_en,
         GREATEST(0, TIMESTAMPDIFF(SECOND, UTC_TIMESTAMP(), expira_en)) AS segundos_restantes
    FROM sesiones_invitado
   WHERE token_hash = p_token_hash AND finalizada_en IS NULL AND expira_en > UTC_TIMESTAMP();
END $$

DROP PROCEDURE IF EXISTS sp_finalizar_sesion_invitado $$
CREATE PROCEDURE sp_finalizar_sesion_invitado(IN p_id_sesion BIGINT, IN p_motivo VARCHAR(20))
BEGIN
  UPDATE sesiones_invitado SET finalizada_en = UTC_TIMESTAMP(), motivo_fin = p_motivo
   WHERE id_sesion = p_id_sesion AND finalizada_en IS NULL;
END $$

DROP PROCEDURE IF EXISTS sp_listar_sesiones_invitado_vencidas $$
CREATE PROCEDURE sp_listar_sesiones_invitado_vencidas()
BEGIN
  SELECT id_sesion, id_vehiculo, expira_en FROM sesiones_invitado
   WHERE finalizada_en IS NULL AND expira_en <= UTC_TIMESTAMP();
END $$

-- ============================ AUDITORÍA ============================
DROP PROCEDURE IF EXISTS sp_registrar_auditoria $$
CREATE PROCEDURE sp_registrar_auditoria(IN p_id_actor INT, IN p_rol_actor VARCHAR(10), IN p_accion VARCHAR(40),
                                        IN p_recurso VARCHAR(30), IN p_id_recurso VARCHAR(40),
                                        IN p_resultado VARCHAR(10), IN p_detalle TEXT)
BEGIN
  INSERT INTO auditoria (id_actor, rol_actor, accion, recurso, id_recurso, resultado, detalle)
  VALUES (p_id_actor, p_rol_actor, p_accion, p_recurso, p_id_recurso, p_resultado, p_detalle);
END $$

DROP PROCEDURE IF EXISTS sp_listar_auditoria $$
CREATE PROCEDURE sp_listar_auditoria(IN p_accion VARCHAR(40), IN p_recurso VARCHAR(30), IN p_id_actor INT,
                                     IN p_limite INT, IN p_desplazamiento INT)
BEGIN
  SELECT a.id_auditoria, a.fecha, a.id_actor, u.email AS actor_email, a.rol_actor, a.accion, a.recurso,
         a.id_recurso, a.resultado, a.detalle, COUNT(*) OVER () AS total
    FROM auditoria a LEFT JOIN usuarios u ON u.id_usuario = a.id_actor
   WHERE (p_accion IS NULL OR a.accion = p_accion)
     AND (p_recurso IS NULL OR a.recurso = p_recurso)
     AND (p_id_actor IS NULL OR a.id_actor = p_id_actor)
   ORDER BY a.fecha DESC, a.id_auditoria DESC
   LIMIT p_limite OFFSET p_desplazamiento;
END $$

-- ============================ DASHBOARD ============================
DROP PROCEDURE IF EXISTS sp_dashboard $$
CREATE PROCEDURE sp_dashboard()
BEGIN
  SELECT
    (SELECT COUNT(*) FROM modelos WHERE activo = 1)                                               AS modelos_activos,
    (SELECT COUNT(*) FROM vehiculos WHERE eliminado_en IS NULL)                                   AS unidades,
    (SELECT COUNT(*) FROM vehiculos WHERE eliminado_en IS NULL AND estado_comercial = 'ASIGNADO')   AS unidades_asignadas,
    (SELECT COUNT(*) FROM vehiculos WHERE eliminado_en IS NULL AND estado_comercial = 'DISPONIBLE') AS unidades_disponibles,
    (SELECT COUNT(*) FROM vehiculos WHERE eliminado_en IS NULL AND estado_comercial = 'EXHIBICION') AS unidades_exhibicion,
    (SELECT COUNT(*) FROM vehiculos WHERE estado_comercial = 'INACTIVO')                          AS unidades_inactivas,
    (SELECT COUNT(*) FROM usuarios WHERE rol = 'USUARIO' AND eliminado_en IS NULL)                AS clientes,
    (SELECT COUNT(*) FROM demos WHERE eliminado_en IS NULL AND tipo = 'FABRICA')                  AS demos_fabrica,
    (SELECT COUNT(*) FROM demos WHERE eliminado_en IS NULL AND tipo = 'PRIVADA')                  AS demos_privadas,
    (SELECT COUNT(*) FROM sesiones_invitado WHERE finalizada_en IS NULL AND expira_en > UTC_TIMESTAMP()) AS invitados_activos,
    (SELECT COUNT(*) FROM historial_comandos)                                                     AS movimientos_registrados;
END $$

DELIMITER ;

INSERT IGNORE INTO schema_migraciones(version, descripcion) VALUES ('V009', 'Procedimientos nuevos (41)');
