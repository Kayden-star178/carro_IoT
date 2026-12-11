-- =====================================================================
-- V010 · Verificación posterior (solo lectura). Ejecutar ANTES (paso 0) y DESPUÉS
-- de las migraciones y comparar los conteos de las 6 tablas originales: deben ser iguales.
-- =====================================================================
USE vehiculo_iot;

-- 1. Conteos de las tablas originales (deben coincidir con los tomados antes)
SELECT 'vehiculos' AS tabla, COUNT(*) AS filas FROM vehiculos
UNION ALL SELECT 'comandos', COUNT(*) FROM comandos
UNION ALL SELECT 'estado_vehiculo', COUNT(*) FROM estado_vehiculo
UNION ALL SELECT 'historial_comandos', COUNT(*) FROM historial_comandos
UNION ALL SELECT 'demos', COUNT(*) FROM demos
UNION ALL SELECT 'demo_movimientos', COUNT(*) FROM demo_movimientos;

-- 2. Rango de IDs del historial (no debe cambiar)
SELECT MIN(id_historial) AS primer_id, MAX(id_historial) AS ultimo_id FROM historial_comandos;

-- 3. Los 21 procedimientos originales siguen presentes (esperado: 21)
SELECT COUNT(*) AS sp_originales FROM information_schema.routines
 WHERE routine_schema = 'vehiculo_iot' AND routine_type = 'PROCEDURE' AND routine_name IN ('sp_crear_vehiculo','sp_obtener_vehiculos','sp_obtener_vehiculo','sp_actualizar_vehiculo','sp_eliminar_vehiculo','sp_crear_comando','sp_obtener_comandos_vehiculo','sp_actualizar_comando','sp_eliminar_comando','sp_actualizar_estado','sp_obtener_estado','sp_registrar_historial','sp_obtener_historial','sp_crear_demo','sp_obtener_demos','sp_actualizar_demo','sp_eliminar_demo','sp_agregar_movimiento_demo','sp_obtener_movimientos_demo','sp_actualizar_movimiento_demo','sp_eliminar_movimiento_demo');

-- 4. Procedimientos nuevos (esperado: 41)
SELECT COUNT(*) AS sp_nuevos FROM information_schema.routines
 WHERE routine_schema = 'vehiculo_iot' AND routine_type = 'PROCEDURE' AND routine_name IN ('sp_crear_usuario','sp_obtener_usuario_por_email','sp_obtener_usuario','sp_listar_usuarios','sp_actualizar_usuario','sp_actualizar_password','sp_crear_sesion','sp_validar_sesion','sp_revocar_sesion','sp_revocar_sesiones_usuario','sp_crear_modelo','sp_listar_modelos','sp_obtener_modelo','sp_actualizar_modelo','sp_guardar_capacidad','sp_eliminar_capacidad','sp_obtener_capacidades','sp_registrar_unidad','sp_listar_unidades','sp_obtener_unidad','sp_actualizar_unidad','sp_baja_unidad','sp_guardar_clave_dispositivo','sp_obtener_clave_dispositivo','sp_asignar_unidad','sp_liberar_unidad','sp_listar_asignaciones','sp_listar_unidades_usuario','sp_otorgar_soporte','sp_revocar_soporte','sp_contexto_acceso_unidad','sp_crear_demo_tipada','sp_baja_demo','sp_listar_exhibicion','sp_iniciar_sesion_invitado','sp_obtener_sesion_invitado','sp_finalizar_sesion_invitado','sp_listar_sesiones_invitado_vencidas','sp_registrar_auditoria','sp_listar_auditoria','sp_dashboard');

-- 5. Integridad: referencias huérfanas (esperado: 0 en todas)
SELECT 'historial sin vehiculo' AS revision, COUNT(*) AS casos FROM historial_comandos h LEFT JOIN vehiculos v USING(id_vehiculo) WHERE v.id_vehiculo IS NULL
UNION ALL SELECT 'comandos sin vehiculo', COUNT(*) FROM comandos c LEFT JOIN vehiculos v USING(id_vehiculo) WHERE v.id_vehiculo IS NULL
UNION ALL SELECT 'pasos sin demo', COUNT(*) FROM demo_movimientos dm LEFT JOIN demos d USING(id_demo) WHERE d.id_demo IS NULL
UNION ALL SELECT 'vehiculos con modelo inexistente', COUNT(*) FROM vehiculos v LEFT JOIN modelos m USING(id_modelo) WHERE v.id_modelo IS NOT NULL AND m.id_modelo IS NULL
UNION ALL SELECT 'propietario inexistente', COUNT(*) FROM vehiculos v LEFT JOIN usuarios u ON u.id_usuario = v.id_propietario WHERE v.id_propietario IS NOT NULL AND u.id_usuario IS NULL;

-- 6. Unidades sin modelo (revisar y asignar desde Administración)
SELECT id_vehiculo, nombre, estado_comercial FROM vehiculos WHERE id_modelo IS NULL AND eliminado_en IS NULL;

-- 7. Comandos de unidades que NO están en las capacidades de su modelo (revisar)
SELECT c.id_vehiculo, c.codigo, c.nombre
  FROM comandos c JOIN vehiculos v USING(id_vehiculo)
  LEFT JOIN modelo_capacidades mc ON mc.id_modelo = v.id_modelo AND mc.codigo = c.codigo
 WHERE v.id_modelo IS NOT NULL AND mc.codigo IS NULL;

-- 8. Estado de las unidades y migraciones aplicadas
SELECT id_vehiculo, numero_serie, nombre, id_modelo, estado_comercial, id_propietario FROM vehiculos ORDER BY id_vehiculo;
SELECT * FROM schema_migraciones ORDER BY version;
