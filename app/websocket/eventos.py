"""Formato único de los mensajes JSON enviados por WebSocket."""

from datetime import datetime, timezone
from enum import Enum
from typing import Any


class TipoEvento(str, Enum):
    ESTADO_ACTUAL = "estado_actual"            # al conectar o al pedir {"accion": "estado"}
    MOVIMIENTO = "movimiento_individual"       # POST /movimientos confirmado en RDS
    CONEXION = "conexion_actualizada"          # POST /estado/conexion
    DEMO_INICIO = "demo_inicio"
    DEMO_MOVIMIENTO = "demo_movimiento"
    DEMO_FIN = "demo_fin"
    DEMO_CANCELADA = "demo_cancelada"
    DEMO_ERROR = "demo_error"
    DETENER = "detener"                        # finalización segura (DEMO, invitado, baja)
    SESION_INVITADO = "sesion_invitado"        # inicio/fin de la sesión de invitado en la unidad
    ACCESO_FINALIZADO = "acceso_finalizado"    # el servidor cierra la conexión (4401/4403)
    ERROR = "error"
    PONG = "pong"


class FabricaEventos:
    @staticmethod
    def crear(tipo: TipoEvento, id_vehiculo: int, comando: str | None = None,
              codigo: int | None = None, **datos: Any) -> dict[str, Any]:
        return {
            "tipo": tipo.value,
            "id_vehiculo": id_vehiculo,
            "comando": comando,
            "codigo": codigo,
            "marca_temporal": datetime.now(timezone.utc).isoformat(timespec="milliseconds"),
            "datos": datos,
        }
