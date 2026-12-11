"""WebSocket por vehículo: ws://localhost:8000/ws/vehiculos/{id_vehiculo}

Autenticación (práctica 4.3), en este orden:
* ``?ticket=wst_…``       navegador: ticket de un solo uso de POST /vehiculos/{id}/ws-ticket.
* ``X-Device-Key: dev_…``  ESP8266: clave propia de la unidad.
* sin credenciales         solo con MODO_LEGADO=1 (comportamiento de la práctica 2.5).

Códigos de cierre: 4401 sin sesión válida · 4403 sin permiso · 4404 no existe · 4503 RDS caída.
Swagger UI no documenta WebSocket; el contrato de mensajes está en README.md.
"""

import asyncio
import json
import logging

import pymysql
from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from app.core.exceptions import ErrorAplicacion, NoAutenticado, Prohibido, RecursoNoEncontrado
from app.core.security import Accion
from app.websocket.eventos import FabricaEventos, TipoEvento

logger = logging.getLogger(__name__)
router = APIRouter()

CIERRE_NO_AUTENTICADO = 4401
CIERRE_PROHIBIDO = 4403
CIERRE_VEHICULO_INEXISTENTE = 4404
CIERRE_BD_NO_DISPONIBLE = 4503


def _identificar(websocket: WebSocket, contenedor, id_vehiculo: int):
    """Actor de la conexión (o None si es anónima). Lanza NoAutenticado/Prohibido/404."""
    ticket = websocket.query_params.get("ticket")
    if ticket:
        actor = contenedor.tickets_ws.canjear(ticket, id_vehiculo)
        if actor is None:
            raise NoAutenticado("Ticket inválido, usado o vencido. Pide uno nuevo.")
    else:
        actor = contenedor.auth.resolver(None, websocket.headers.get("x-api-key"),
                                         websocket.headers.get("x-device-key"))
    contenedor.acceso.autorizar(actor, id_vehiculo, Accion.VER)
    return actor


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

    # 0. Identidad y permiso ANTES de enviar cualquier dato de la unidad.
    try:
        actor = await asyncio.to_thread(_identificar, websocket, contenedor, id_vehiculo)
    except ErrorAplicacion as exc:
        codigo = {NoAutenticado: CIERRE_NO_AUTENTICADO, Prohibido: CIERRE_PROHIBIDO,
                  RecursoNoEncontrado: CIERRE_VEHICULO_INEXISTENTE}.get(type(exc), CIERRE_PROHIBIDO)
        await contenedor.ws.enviar(websocket, FabricaEventos.crear(
            TipoEvento.ERROR, id_vehiculo, mensaje=exc.mensaje, codigo_cierre=codigo))
        await websocket.close(code=codigo)
        return
    except (pymysql.err.OperationalError, pymysql.err.InterfaceError):
        await websocket.close(code=CIERRE_BD_NO_DISPONIBLE)
        return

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
    await contenedor.ws.conectar(id_vehiculo, websocket, actor)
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
