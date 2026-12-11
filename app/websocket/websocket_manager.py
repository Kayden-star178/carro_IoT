"""Registro de clientes WebSocket agrupados por vehículo, con el actor de cada conexión."""

import asyncio
import logging
from collections import defaultdict
from typing import Any

from fastapi import WebSocket
from fastapi.encoders import jsonable_encoder

from app.core.security import Actor

logger = logging.getLogger(__name__)


class WebSocketManager:
    """Cada cliente solo recibe eventos del vehículo que monitorea.

    Un cliente que falla o tarda demasiado se elimina sin afectar a los demás. Se guarda el
    actor de cada conexión para poder cerrarla cuando pierde el acceso (sesión de invitado
    vencida, soporte revocado, cuenta desactivada, unidad reasignada…).
    """

    TIEMPO_MAX_ENVIO_S = 5

    def __init__(self) -> None:
        self._clientes: dict[int, dict[WebSocket, Actor | None]] = defaultdict(dict)
        self._lock = asyncio.Lock()

    async def conectar(self, id_vehiculo: int, websocket: WebSocket, actor: Actor | None = None) -> None:
        async with self._lock:
            self._clientes[id_vehiculo][websocket] = actor
        logger.info("WS conectado a vehículo %s (%s clientes, %s)", id_vehiculo,
                    self.total(id_vehiculo), actor.tipo.value if actor else "anónimo")

    async def desconectar(self, id_vehiculo: int, websocket: WebSocket) -> None:
        async with self._lock:
            clientes = self._clientes.get(id_vehiculo)
            if clientes is not None:
                clientes.pop(websocket, None)
                if not clientes:
                    del self._clientes[id_vehiculo]
        logger.info("WS desconectado de vehículo %s", id_vehiculo)

    def total(self, id_vehiculo: int | None = None) -> int:
        if id_vehiculo is None:
            return sum(len(c) for c in self._clientes.values())
        return len(self._clientes.get(id_vehiculo, ()))

    async def conexiones(self) -> list[tuple[int, WebSocket, Actor | None]]:
        async with self._lock:
            return [(v, ws, a) for v, clientes in self._clientes.items() for ws, a in clientes.items()]

    async def cerrar(self, id_vehiculo: int, websocket: WebSocket, codigo: int, motivo: str) -> None:
        """Avisa al cliente con un evento de error y cierra la conexión."""
        from app.websocket.eventos import FabricaEventos, TipoEvento  # evita import circular

        try:
            await self.enviar(websocket, FabricaEventos.crear(
                TipoEvento.ACCESO_FINALIZADO, id_vehiculo, mensaje=motivo, codigo_cierre=codigo))
            await websocket.close(code=codigo, reason=motivo[:120])
        except Exception:
            pass
        await self.desconectar(id_vehiculo, websocket)

    async def enviar(self, websocket: WebSocket, mensaje: dict[str, Any]) -> None:
        await asyncio.wait_for(websocket.send_json(jsonable_encoder(mensaje)), self.TIEMPO_MAX_ENVIO_S)

    async def publicar(self, id_vehiculo: int, mensaje: dict[str, Any]) -> int:
        """Envía el mensaje en paralelo a los clientes del vehículo. Devuelve cuántos lo recibieron."""
        async with self._lock:
            destinatarios = list(self._clientes.get(id_vehiculo, {}))
        if not destinatarios:
            return 0

        resultados = await asyncio.gather(
            *(self.enviar(ws, mensaje) for ws in destinatarios), return_exceptions=True
        )
        entregados = 0
        for ws, resultado in zip(destinatarios, resultados):
            if isinstance(resultado, Exception):
                logger.info("Cliente WS retirado por error de envío: %s", type(resultado).__name__)
                await self.desconectar(id_vehiculo, ws)
            else:
                entregados += 1
        return entregados
