"""Registro de clientes WebSocket agrupados por vehículo."""

import asyncio
import logging
from collections import defaultdict
from typing import Any

from fastapi import WebSocket
from fastapi.encoders import jsonable_encoder

logger = logging.getLogger(__name__)


class WebSocketManager:
    """Cada cliente solo recibe eventos del vehículo que monitorea.

    Un cliente que falla o tarda demasiado se elimina sin afectar a los demás.
    """

    TIEMPO_MAX_ENVIO_S = 5

    def __init__(self) -> None:
        self._clientes: dict[int, set[WebSocket]] = defaultdict(set)
        self._lock = asyncio.Lock()

    async def conectar(self, id_vehiculo: int, websocket: WebSocket) -> None:
        async with self._lock:
            self._clientes[id_vehiculo].add(websocket)
        logger.info("WS conectado a vehículo %s (%s clientes)", id_vehiculo, self.total(id_vehiculo))

    async def desconectar(self, id_vehiculo: int, websocket: WebSocket) -> None:
        async with self._lock:
            clientes = self._clientes.get(id_vehiculo)
            if clientes is not None:
                clientes.discard(websocket)
                if not clientes:
                    del self._clientes[id_vehiculo]
        logger.info("WS desconectado de vehículo %s", id_vehiculo)

    def total(self, id_vehiculo: int) -> int:
        return len(self._clientes.get(id_vehiculo, ()))

    async def enviar(self, websocket: WebSocket, mensaje: dict[str, Any]) -> None:
        await asyncio.wait_for(websocket.send_json(jsonable_encoder(mensaje)), self.TIEMPO_MAX_ENVIO_S)

    async def publicar(self, id_vehiculo: int, mensaje: dict[str, Any]) -> int:
        """Envía el mensaje en paralelo a los clientes del vehículo. Devuelve cuántos lo recibieron."""
        async with self._lock:
            destinatarios = list(self._clientes.get(id_vehiculo, ()))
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
