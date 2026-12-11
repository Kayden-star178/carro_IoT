"""Acceso a Amazon RDS (MySQL) exclusivamente mediante Stored Procedures (21 originales + 41 de la 4.3)."""

import logging
from collections.abc import Iterator
from contextlib import contextmanager
from typing import Any

import pymysql
from pymysql.cursors import DictCursor

from app.core.config import Configuracion

logger = logging.getLogger(__name__)

# Lista blanca: nombre del SP -> número de parámetros IN.
# Ningún nombre de procedimiento llega desde el exterior; los valores
# siempre se envían como parámetros enlazados (%s), nunca concatenados.
PROCEDIMIENTOS: dict[str, int] = {
    # Vehículos
    "sp_crear_vehiculo": 4,
    "sp_obtener_vehiculos": 0,
    "sp_obtener_vehiculo": 1,
    "sp_actualizar_vehiculo": 6,
    "sp_eliminar_vehiculo": 1,
    # Comandos
    "sp_crear_comando": 4,
    "sp_obtener_comandos_vehiculo": 1,
    "sp_actualizar_comando": 5,
    "sp_eliminar_comando": 1,
    # Estado
    "sp_actualizar_estado": 3,
    "sp_obtener_estado": 1,
    # Historial
    "sp_registrar_historial": 3,
    "sp_obtener_historial": 1,
    # DEMO
    "sp_crear_demo": 3,
    "sp_obtener_demos": 1,
    "sp_actualizar_demo": 4,
    "sp_eliminar_demo": 1,
    # Movimientos DEMO
    "sp_agregar_movimiento_demo": 5,
    "sp_obtener_movimientos_demo": 1,
    "sp_actualizar_movimiento_demo": 5,
    "sp_eliminar_movimiento_demo": 1,
    # ---- Práctica 4.3 (V009): usuarios, catálogo, asignaciones, invitados, auditoría ----
    "sp_crear_usuario": 4,
    "sp_obtener_usuario_por_email": 1,
    "sp_obtener_usuario": 1,
    "sp_listar_usuarios": 4,
    "sp_actualizar_usuario": 4,
    "sp_actualizar_password": 2,
    "sp_crear_sesion": 3,
    "sp_validar_sesion": 1,
    "sp_revocar_sesion": 1,
    "sp_revocar_sesiones_usuario": 1,
    "sp_crear_modelo": 3,
    "sp_listar_modelos": 1,
    "sp_obtener_modelo": 1,
    "sp_actualizar_modelo": 5,
    "sp_guardar_capacidad": 6,
    "sp_eliminar_capacidad": 2,
    "sp_obtener_capacidades": 1,
    "sp_registrar_unidad": 6,
    "sp_listar_unidades": 6,
    "sp_obtener_unidad": 1,
    "sp_actualizar_unidad": 6,
    "sp_baja_unidad": 1,
    "sp_guardar_clave_dispositivo": 2,
    "sp_obtener_clave_dispositivo": 1,
    "sp_asignar_unidad": 3,
    "sp_liberar_unidad": 1,
    "sp_listar_asignaciones": 1,
    "sp_listar_unidades_usuario": 1,
    "sp_otorgar_soporte": 3,
    "sp_revocar_soporte": 1,
    "sp_contexto_acceso_unidad": 1,
    "sp_crear_demo_tipada": 5,
    "sp_baja_demo": 1,
    "sp_listar_exhibicion": 0,
    "sp_iniciar_sesion_invitado": 3,
    "sp_obtener_sesion_invitado": 1,
    "sp_finalizar_sesion_invitado": 2,
    "sp_listar_sesiones_invitado_vencidas": 0,
    "sp_registrar_auditoria": 7,
    "sp_listar_auditoria": 5,
    "sp_dashboard": 0,
}


class SesionBD:
    """Una conexión abierta sobre la que se ejecutan procedimientos almacenados."""

    def __init__(self, conexion: pymysql.connections.Connection):
        self._conexion = conexion

    def llamar(self, procedimiento: str, *parametros: Any) -> list[dict[str, Any]]:
        esperados = PROCEDIMIENTOS.get(procedimiento)
        if esperados is None:
            raise ValueError(f"Procedimiento no permitido: {procedimiento}")
        if len(parametros) != esperados:
            raise ValueError(
                f"{procedimiento} espera {esperados} parámetros y recibió {len(parametros)}"
            )

        marcadores = ", ".join(["%s"] * esperados)
        sql = f"CALL `{procedimiento}`({marcadores})"

        with self._conexion.cursor(DictCursor) as cursor:
            cursor.execute(sql, parametros)
            filas = list(cursor.fetchall()) if cursor.description else []
            # Un CALL devuelve un result set adicional de estado: se consume
            # para dejar la conexión lista para el siguiente procedimiento.
            while cursor.nextset():
                pass
        return filas


class BaseDatos:
    """Crea conexiones a RDS y delimita transacciones atómicas."""

    def __init__(self, configuracion: Configuracion):
        self._cfg = configuracion

    def _conectar(self) -> pymysql.connections.Connection:
        opciones: dict[str, Any] = {
            "host": self._cfg.db_host,
            "port": self._cfg.db_port,
            "user": self._cfg.db_user,
            "password": self._cfg.db_password,
            "database": self._cfg.db_name,
            "charset": "utf8mb4",
            "autocommit": False,
            "cursorclass": DictCursor,
            "connect_timeout": self._cfg.db_connect_timeout,
            "read_timeout": 15,
            "write_timeout": 15,
            # Las marcas de tiempo se devuelven en UTC.
            "init_command": "SET time_zone = '+00:00'",
        }
        if self._cfg.db_ssl_ca:
            opciones["ssl"] = {"ca": self._cfg.db_ssl_ca}
        return pymysql.connect(**opciones)

    @contextmanager
    def transaccion(self) -> Iterator[SesionBD]:
        """Todo lo ejecutado dentro se confirma junto o se revierte junto."""
        conexion = self._conectar()
        try:
            conexion.begin()
            yield SesionBD(conexion)
            conexion.commit()
        except Exception:
            try:
                conexion.rollback()
            except Exception:  # la conexión pudo haberse perdido
                logger.warning("No se pudo ejecutar ROLLBACK; la conexión se cerrará.")
            raise
        finally:
            conexion.close()

    # Las lecturas usan el mismo mecanismo: una conexión, se libera al final.
    sesion = transaccion

    def comprobar(self) -> bool:
        conexion = self._conectar()
        try:
            conexion.ping(reconnect=False)
            return True
        finally:
            conexion.close()
