"""Ejecución asíncrona de DEMO: N movimientos leídos de RDS, emitidos por WebSocket.

Reglas:
- Una sola DEMO a la vez por vehículo (409 si ya hay una).
- Respeta orden, duracion_ms y pausa_ms de cada movimiento.
- Actualiza estado con sp_actualizar_estado; NUNCA llama a sp_registrar_historial.
- La cancelación interrumpe la espera en curso de inmediato.
- Ante cualquier error termina de forma controlada y emite 'detener'.
- Los accesos a RDS se hacen en hilos (asyncio.to_thread) para no bloquear el event loop.
"""

import asyncio
import logging
from dataclasses import dataclass, field
from datetime import datetime, timezone

from app.core.exceptions import ConflictoNegocio
from app.models.demo import Demo, EjecucionDemo, MovimientoDemo
from app.services.demo_service import DemoService
from app.services.estado_service import EstadoService
from app.websocket.eventos import FabricaEventos, TipoEvento
from app.websocket.websocket_manager import WebSocketManager

logger = logging.getLogger(__name__)


class DemoCancelada(Exception):
    pass


@dataclass
class _Ejecucion:
    id_vehiculo: int
    demo: Demo
    movimientos: list[MovimientoDemo]
    cancelar: asyncio.Event = field(default_factory=asyncio.Event)
    iniciada: datetime = field(default_factory=lambda: datetime.now(timezone.utc))
    movimiento_actual: int = 0
    emitidos: int = 0
    tarea: asyncio.Task | None = None


class DemoExecutor:
    def __init__(self, demos: DemoService, estados: EstadoService, ws: WebSocketManager):
        self._demos = demos
        self._estados = estados
        self._ws = ws
        self._ejecuciones: dict[int, _Ejecucion] = {}
        self._lock = asyncio.Lock()

    # ---------- consultas ----------
    def en_ejecucion(self, id_vehiculo: int) -> bool:
        return id_vehiculo in self._ejecuciones

    def total_en_ejecucion(self) -> int:
        return len(self._ejecuciones)

    def demo_en_ejecucion(self, id_demo: int) -> bool:
        return any(e.demo.id_demo == id_demo for e in self._ejecuciones.values())

    def info(self, id_vehiculo: int) -> EjecucionDemo:
        e = self._ejecuciones.get(id_vehiculo)
        if e is None:
            return EjecucionDemo(en_ejecucion=False, id_vehiculo=id_vehiculo)
        return EjecucionDemo(
            en_ejecucion=True, id_vehiculo=id_vehiculo, id_demo=e.demo.id_demo,
            nombre=e.demo.nombre, movimiento_actual=e.movimiento_actual,
            total_movimientos=len(e.movimientos), iniciada=e.iniciada,
        )

    # ---------- control ----------
    async def iniciar(self, id_vehiculo: int, id_demo: int) -> tuple[Demo, list[MovimientoDemo]]:
        async with self._lock:
            if id_vehiculo in self._ejecuciones:
                raise ConflictoNegocio(
                    f"El vehículo {id_vehiculo} ya ejecuta la DEMO "
                    f"{self._ejecuciones[id_vehiculo].demo.id_demo}. Cancélala primero."
                )
            demo, movimientos = await asyncio.to_thread(
                self._demos.preparar_ejecucion, id_vehiculo, id_demo
            )
            ejecucion = _Ejecucion(id_vehiculo=id_vehiculo, demo=demo, movimientos=movimientos)
            self._ejecuciones[id_vehiculo] = ejecucion
            ejecucion.tarea = asyncio.create_task(
                self._ejecutar(ejecucion), name=f"demo-{id_vehiculo}-{id_demo}"
            )
        return demo, movimientos

    async def cancelar(self, id_vehiculo: int) -> EjecucionDemo:
        ejecucion = self._ejecuciones.get(id_vehiculo)
        if ejecucion is None:
            raise ConflictoNegocio(f"El vehículo {id_vehiculo} no tiene una DEMO en ejecución.")
        info = self.info(id_vehiculo)
        ejecucion.cancelar.set()
        if ejecucion.tarea is not None:
            # Espera breve a que la tarea emita 'demo_cancelada' y 'detener'.
            await asyncio.wait({ejecucion.tarea}, timeout=5)
        return info

    async def cancelar_todas(self) -> None:
        for id_vehiculo in list(self._ejecuciones):
            try:
                await self.cancelar(id_vehiculo)
            except ConflictoNegocio:
                pass

    # ---------- ciclo de la DEMO ----------
    async def _ejecutar(self, e: _Ejecucion) -> None:
        idv, demo, total = e.id_vehiculo, e.demo, len(e.movimientos)
        try:
            await self._ws.publicar(idv, FabricaEventos.crear(
                TipoEvento.DEMO_INICIO, idv, id_demo=demo.id_demo, nombre=demo.nombre,
                total_movimientos=total,
                duracion_estimada_ms=sum(m.duracion_ms + m.pausa_ms for m in e.movimientos),
            ))

            for indice, mov in enumerate(e.movimientos, start=1):
                self._verificar_cancelacion(e)
                e.movimiento_actual = indice

                # Persistir el último comando (sin historial).
                await asyncio.to_thread(self._estados.aplicar_comando_demo, idv, mov.id_comando)
                self._verificar_cancelacion(e)

                await self._ws.publicar(idv, FabricaEventos.crear(
                    TipoEvento.DEMO_MOVIMIENTO, idv, comando=mov.comando, codigo=mov.codigo,
                    id_demo=demo.id_demo, indice=indice, total=total, orden=mov.orden,
                    duracion_ms=mov.duracion_ms, pausa_ms=mov.pausa_ms,
                ))
                e.emitidos = indice

                await self._esperar(e, mov.duracion_ms)
                await self._esperar(e, mov.pausa_ms)

            await self._ws.publicar(idv, FabricaEventos.crear(
                TipoEvento.DEMO_FIN, idv, id_demo=demo.id_demo, nombre=demo.nombre,
                movimientos_emitidos=total,
            ))
        except DemoCancelada:
            await self._publicar_seguro(idv, FabricaEventos.crear(
                TipoEvento.DEMO_CANCELADA, idv, id_demo=demo.id_demo,
                movimientos_emitidos=e.emitidos, total=total,
            ))
        except asyncio.CancelledError:
            # Apagado del servidor: se cierra limpio y se propaga.
            await self._publicar_seguro(idv, FabricaEventos.crear(
                TipoEvento.DEMO_CANCELADA, idv, id_demo=demo.id_demo, motivo="servidor_detenido",
            ))
            raise
        except Exception:
            logger.exception("Error durante la DEMO %s del vehículo %s", demo.id_demo, idv)
            await self._publicar_seguro(idv, FabricaEventos.crear(
                TipoEvento.DEMO_ERROR, idv, id_demo=demo.id_demo,
                mensaje="La DEMO se detuvo por un error al acceder a datos o al enviar eventos.",
                movimiento=e.movimiento_actual,
            ))
        finally:
            await self._finalizar(e)

    async def _finalizar(self, e: _Ejecucion) -> None:
        comando_detener = None
        try:
            comando_detener = await asyncio.to_thread(self._estados.finalizar_seguro, e.id_vehiculo)
        except Exception:
            logger.warning("No se pudo registrar DETENER al finalizar la DEMO", exc_info=True)
        await self._publicar_seguro(e.id_vehiculo, FabricaEventos.crear(
            TipoEvento.DETENER, e.id_vehiculo,
            comando=comando_detener.nombre if comando_detener else "DETENER",
            codigo=comando_detener.codigo if comando_detener else None,
            id_demo=e.demo.id_demo, motivo="fin_de_demo",
        ))
        self._ejecuciones.pop(e.id_vehiculo, None)

    async def _publicar_seguro(self, id_vehiculo: int, mensaje: dict) -> None:
        try:
            await self._ws.publicar(id_vehiculo, mensaje)
        except Exception:
            logger.warning("No se pudo publicar %s", mensaje.get("tipo"), exc_info=True)

    @staticmethod
    def _verificar_cancelacion(e: _Ejecucion) -> None:
        if e.cancelar.is_set():
            raise DemoCancelada()

    @staticmethod
    async def _esperar(e: _Ejecucion, milisegundos: int) -> None:
        """Duerme `milisegundos` pero despierta al instante si se cancela."""
        if milisegundos <= 0:
            DemoExecutor._verificar_cancelacion(e)
            return
        try:
            await asyncio.wait_for(e.cancelar.wait(), timeout=milisegundos / 1000)
        except asyncio.TimeoutError:
            return
        raise DemoCancelada()
