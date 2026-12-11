"""Sesiones de invitado: 5 minutos, una unidad en exhibición, reserva exclusiva."""

from typing import Any

import pymysql

from app.core.config import Configuracion
from app.core.database import BaseDatos
from app.core.exceptions import ConflictoNegocio, DemasiadosIntentos, RecursoNoEncontrado, ReglaNegocioInvalida
from app.core.security import PREFIJO_INVITADO, Actor, TipoActor, generar_token
from app.repositories.catalogo_repository import InvitadoRepository, UnidadRepository
from app.services.acceso_service import AccesoService
from app.services.auditoria_service import AuditoriaService
from app.services.limitador import LimitadorIntentos


class InvitadoService:
    def __init__(self, db: BaseDatos, config: Configuracion, invitados: InvitadoRepository,
                 unidades: UnidadRepository, acceso: AccesoService, auditoria: AuditoriaService):
        self._db = db
        self._cfg = config
        self._repo = invitados
        self._unidades = unidades
        self._acceso = acceso
        self._aud = auditoria
        self._por_ip = LimitadorIntentos(maximo=10, ventana_s=600)

    def exhibicion(self) -> list[dict[str, Any]]:
        with self._db.sesion() as s:
            return self._repo.exhibicion(s)

    def iniciar(self, id_vehiculo: int, ip: str, demo_en_curso: bool) -> dict[str, Any]:
        if self._por_ip.bloqueado(ip):
            raise DemasiadosIntentos("Demasiadas sesiones de invitado desde tu red. Espera unos minutos.")
        with self._db.sesion() as s:
            ctx = self._unidades.contexto(s, id_vehiculo)
        if not ctx or ctx["eliminado_en"] or ctx["estado_comercial"] != "EXHIBICION":
            raise RecursoNoEncontrado("Esa unidad no está en exhibición.")
        if not ctx["activo"]:
            raise ReglaNegocioInvalida("La unidad está fuera de servicio.")
        if demo_en_curso:
            raise ConflictoNegocio("La unidad está ejecutando una DEMO. Intenta en un momento.")

        token, token_hash = generar_token(PREFIJO_INVITADO)
        try:
            with self._db.transaccion() as s:
                fila = self._repo.iniciar(s, id_vehiculo, token_hash, self._cfg.invitado_segundos)
        except pymysql.err.IntegrityError as exc:
            if exc.args and exc.args[0] == 1062:   # uq_invitado_reserva: ya hay un invitado
                raise ConflictoNegocio("La unidad está ocupada por otro invitado. Intenta más tarde.") from exc
            raise
        self._por_ip.registrar(ip)
        actor = Actor(tipo=TipoActor.INVITADO, id_vehiculo=id_vehiculo, id_sesion=fila["id_sesion"])
        self._aud.registrar(actor, "INICIAR_INVITADO", "unidad", id_vehiculo,
                            detalle={"id_sesion": fila["id_sesion"], "ip": ip})
        return {**fila, "token": token,
                "comandos_permitidos": self._acceso.capacidades_invitado(id_vehiculo)}

    def obtener(self, actor: Actor) -> dict[str, Any]:
        with self._db.sesion() as s:
            fila = self._repo.obtener(s, actor.credencial_hash)
        if not fila:
            raise RecursoNoEncontrado("Tu sesión de invitado terminó.")
        return {**fila, "comandos_permitidos": self._acceso.capacidades_invitado(fila["id_vehiculo"])}

    def finalizar(self, actor: Actor | None, id_sesion: int, id_vehiculo: int, motivo: str) -> None:
        with self._db.transaccion() as s:
            self._repo.finalizar(s, id_sesion, motivo)
        self._aud.registrar(actor, "FINALIZAR_INVITADO", "unidad", id_vehiculo,
                            detalle={"id_sesion": id_sesion, "motivo": motivo})

    def vencidas(self) -> list[dict[str, Any]]:
        with self._db.sesion() as s:
            return self._repo.vencidas(s)
