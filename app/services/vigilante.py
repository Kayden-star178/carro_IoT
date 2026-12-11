"""Tareas en segundo plano del proceso (un solo worker).

* Tickets de WebSocket: el navegador no puede enviar encabezados al abrir un WebSocket, así que
  pide un ticket de un solo uso (30 s) con su sesión y lo pasa en la URL. El token de sesión
  nunca viaja en la URL ni queda en los registros de Caddy.
* Vigilante: cada pocos segundos
    1. termina las sesiones de invitado vencidas → DETENER + cierra su WebSocket;
    2. revalida las conexiones WebSocket autenticadas y cierra las que perdieron el acceso
       (sesión cerrada, rol cambiado, soporte vencido, unidad reasignada o dada de baja).
"""

import asyncio
import logging
import secrets
import time
from dataclasses import dataclass

from app.core.exceptions import ErrorAplicacion
from app.core.security import Accion, Actor, TipoActor
from app.websocket.eventos import FabricaEventos, TipoEvento

logger = logging.getLogger(__name__)

CIERRE_NO_AUTENTICADO = 4401
CIERRE_PROHIBIDO = 4403


@dataclass
class _Ticket:
    actor: Actor
    id_vehiculo: int
    expira: float


class TicketsWebSocket:
    VIGENCIA_S = 30

    def __init__(self) -> None:
        self._tickets: dict[str, _Ticket] = {}

    def emitir(self, actor: Actor, id_vehiculo: int) -> str:
        self._purgar()
        ticket = "wst_" + secrets.token_urlsafe(24)
        self._tickets[ticket] = _Ticket(actor, id_vehiculo, time.monotonic() + self.VIGENCIA_S)
        return ticket

    def canjear(self, ticket: str, id_vehiculo: int) -> Actor | None:
        """Un solo uso: se elimina al canjearlo aunque no corresponda a la unidad."""
        datos = self._tickets.pop(ticket, None)
        if not datos or datos.expira < time.monotonic() or datos.id_vehiculo != id_vehiculo:
            return None
        return datos.actor

    def _purgar(self) -> None:
        ahora = time.monotonic()
        for t in [t for t, d in self._tickets.items() if d.expira < ahora]:
            del self._tickets[t]


class Vigilante:
    INTERVALO_S = 3
    REVALIDAR_CADA_S = 15

    def __init__(self, contenedor):
        self._c = contenedor
        self._tarea: asyncio.Task | None = None
        self._ultima_revalidacion = 0.0
        self._paros: dict[int, asyncio.TimerHandle] = {}   # «hombre muerto» de invitados

    def iniciar(self) -> None:
        self._tarea = asyncio.create_task(self._bucle(), name="vigilante")

    # ---------- paro por inactividad (invitados) ----------
    def programar_paro(self, id_vehiculo: int, milisegundos: int) -> None:
        """Si no llega otro comando en `milisegundos`, la unidad se detiene sola.

        El joystick reenvía la dirección cada ~0.9 s mientras se mantiene presionado, así que el
        control normal no se interrumpe; si el invitado cierra la pestaña o pierde la señal con la
        unidad en movimiento, se detiene al cumplirse la duración máxima del comando.
        """
        self.cancelar_paro(id_vehiculo)
        loop = asyncio.get_running_loop()
        self._paros[id_vehiculo] = loop.call_later(
            milisegundos / 1000, lambda: asyncio.create_task(self._paro_por_inactividad(id_vehiculo)))

    def cancelar_paro(self, id_vehiculo: int) -> None:
        manejador = self._paros.pop(id_vehiculo, None)
        if manejador:
            manejador.cancel()

    async def _paro_por_inactividad(self, id_vehiculo: int) -> None:
        self._paros.pop(id_vehiculo, None)
        logger.info("Unidad %s detenida por inactividad del invitado", id_vehiculo)
        await self.detener_unidad(id_vehiculo, "invitado_sin_actividad")

    async def detener(self) -> None:
        for v in list(self._paros):
            self.cancelar_paro(v)
        if self._tarea:
            self._tarea.cancel()
            try:
                await self._tarea
            except asyncio.CancelledError:
                pass

    async def _bucle(self) -> None:
        while True:
            try:
                await self.ciclo()
            except asyncio.CancelledError:
                raise
            except Exception:
                logger.warning("Fallo en el vigilante; se reintenta", exc_info=True)
            await asyncio.sleep(self.INTERVALO_S)

    async def ciclo(self, forzar_revalidacion: bool = False) -> None:
        for sesion in await asyncio.to_thread(self._c.invitados.vencidas):
            await self.terminar_invitado(sesion["id_sesion"], sesion["id_vehiculo"], "EXPIRADA", None)
        ahora = time.monotonic()
        if forzar_revalidacion or ahora - self._ultima_revalidacion >= self.REVALIDAR_CADA_S:
            self._ultima_revalidacion = ahora
            await self.revalidar_conexiones()

    async def terminar_invitado(self, id_sesion: int, id_vehiculo: int, motivo: str,
                                actor: Actor | None) -> None:
        """Cierra la sesión en RDS, deja la unidad en DETENER y desconecta al invitado."""
        self.cancelar_paro(id_vehiculo)
        await asyncio.to_thread(self._c.invitados.finalizar, actor, id_sesion, id_vehiculo, motivo)
        await self.detener_unidad(id_vehiculo, f"invitado_{motivo.lower()}")
        await self._c.ws.publicar(id_vehiculo, FabricaEventos.crear(
            TipoEvento.SESION_INVITADO, id_vehiculo, activa=False, motivo=motivo, id_sesion=id_sesion))
        for v, ws, a in await self._c.ws.conexiones():
            if v == id_vehiculo and a and a.tipo is TipoActor.INVITADO and a.id_sesion == id_sesion:
                await self._c.ws.cerrar(v, ws, CIERRE_NO_AUTENTICADO,
                                        "Tu sesión de invitado terminó.")

    async def detener_unidad(self, id_vehiculo: int, motivo: str) -> None:
        if self._c.ejecutor_demos.en_ejecucion(id_vehiculo):
            await self._c.ejecutor_demos.cancelar(id_vehiculo)   # ya publica DETENER
            return
        comando = None
        try:
            comando = await asyncio.to_thread(self._c.estados.finalizar_seguro, id_vehiculo)
        except Exception:
            logger.warning("No se pudo registrar DETENER (%s)", motivo, exc_info=True)
        await self._c.ws.publicar(id_vehiculo, FabricaEventos.crear(
            TipoEvento.DETENER, id_vehiculo,
            comando=comando.nombre if comando else "DETENER",
            codigo=comando.codigo if comando else None, motivo=motivo))

    async def revalidar_conexiones(self, id_vehiculo: int | None = None) -> None:
        for v, ws, actor in await self._c.ws.conexiones():
            if actor is None or actor.es_legado or (id_vehiculo is not None and v != id_vehiculo):
                continue
            motivo = await asyncio.to_thread(self._motivo_cierre, actor, v)
            if motivo:
                codigo = CIERRE_NO_AUTENTICADO if motivo.startswith("Sesión") else CIERRE_PROHIBIDO
                await self._c.ws.cerrar(v, ws, codigo, motivo)

    def _motivo_cierre(self, actor: Actor, id_vehiculo: int) -> str | None:
        try:
            if self._c.auth.revalidar(actor) is None:
                return "Sesión cerrada o expirada."
            self._c.acceso.autorizar(actor, id_vehiculo, Accion.VER)
        except ErrorAplicacion as exc:
            return exc.mensaje
        return None
