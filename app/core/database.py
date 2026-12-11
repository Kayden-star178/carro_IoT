"""Acceso a Amazon RDS (MySQL) exclusivamente mediante los 21 Stored Procedures."""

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
