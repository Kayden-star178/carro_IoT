"""WebSocket por vehículo: ws://localhost:8000/ws/vehiculos/{id_vehiculo}

Swagger UI no documenta WebSocket; el contrato de mensajes está en README.md.
"""

import asyncio
import json
import logging

import pymysql
from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from app.core.exceptions import RecursoNoEncontrado
from app.websocket.eventos import FabricaEventos, TipoEvento

logger = logging.getLogger(__name__)
router = APIRouter()

CIERRE_VEHICULO_INEXISTENTE = 4404
CIERRE_BD_NO_DISPONIBLE = 4503


async def _enviar_estado(websocket: WebSocket, contenedor, id_vehiculo: int) -> None:
    estado = await asyncio.to_thread(contenedor.estados.estado_actual, id_vehiculo)
    await contenedor.ws.enviar(websocket, FabricaEventos.crear(
        TipoEvento.ESTADO_ACTUAL, id_vehiculo,
        comando=estado.comando if estado else None,
        codigo=estado.codigo if estado else None,
        registrado=estado is not None,
        conectado=estado.conectado if estado else False,
        fecha_actualizacion=estado.fecha_actualizacion if estado else None,
        demo=contenedor.ejecutor_demos.info(id_vehiculo).model_dump(mode="json"),
    ))


@router.websocket("/ws/vehiculos/{id_vehiculo}")
async def websocket_vehiculo(websocket: WebSocket, id_vehiculo: int):
    contenedor = websocket.app.state.contenedor
    await websocket.accept()

    # 1. Al conectar se consulta RDS y se envía el último estado.
    try:
        await _enviar_estado(websocket, contenedor, id_vehiculo)
    except RecursoNoEncontrado as exc:
        await contenedor.ws.enviar(websocket, FabricaEventos.crear(
            TipoEvento.ERROR, id_vehiculo, mensaje=exc.mensaje))
        await websocket.close(code=CIERRE_VEHICULO_INEXISTENTE)
        return
    except (pymysql.err.OperationalError, pymysql.err.InterfaceError):
        logger.warning("RDS no disponible al abrir WebSocket", exc_info=True)
        await contenedor.ws.enviar(websocket, FabricaEventos.crear(
            TipoEvento.ERROR, id_vehiculo, mensaje="Base de datos no disponible."))
        await websocket.close(code=CIERRE_BD_NO_DISPONIBLE)
        return

    # 2. A partir de aquí recibe eventos de su vehículo (y solo de él).
    await contenedor.ws.conectar(id_vehiculo, websocket)
    try:
        while True:
            texto = await websocket.receive_text()
            await _atender_mensaje(websocket, contenedor, id_vehiculo, texto)
    except WebSocketDisconnect:
        pass
    except Exception:
        logger.warning("Error en WebSocket del vehículo %s", id_vehiculo, exc_info=True)
    finally:
        await contenedor.ws.desconectar(id_vehiculo, websocket)


async def _atender_mensaje(websocket: WebSocket, contenedor, id_vehiculo: int, texto: str) -> None:
    """Mensajes aceptados del cliente: "ping", {"accion": "ping"} o {"accion": "estado"}."""
    accion = texto.strip().lower()
    if accion.startswith("{"):
        try:
            accion = str(json.loads(texto).get("accion", "")).lower()
        except (json.JSONDecodeError, AttributeError):
            accion = ""

    if accion == "ping":
        await contenedor.ws.enviar(websocket, FabricaEventos.crear(TipoEvento.PONG, id_vehiculo))
    elif accion == "estado":
        try:
            await _enviar_estado(websocket, contenedor, id_vehiculo)
        except Exception:
            await contenedor.ws.enviar(websocket, FabricaEventos.crear(
                TipoEvento.ERROR, id_vehiculo, mensaje="No se pudo consultar el estado."))
    else:
        await contenedor.ws.enviar(websocket, FabricaEventos.crear(
            TipoEvento.ERROR, id_vehiculo,
            mensaje='Acción no reconocida. Usa "ping" o {"accion": "estado"}. '
                    "Los movimientos se envían por HTTP POST."))
