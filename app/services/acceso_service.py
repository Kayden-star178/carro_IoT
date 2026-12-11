"""Autorización por recurso: ¿este actor puede hacer esta acción sobre ESTA unidad?

| Actor            | Reglas                                                                    |
|------------------|---------------------------------------------------------------------------|
| Administrador    | Unidad sin dueño: todo. Unidad de un cliente: solo su ficha/administración |
|                  | y, para ver/controlar/DEMO, únicamente con soporte autorizado por el dueño. |
| Usuario          | Solo sus unidades asignadas: ver, controlar, ver y ejecutar DEMO.         |
| Invitado         | Solo la unidad que reservó, mientras su sesión esté vigente: ver y        |
|                  | controlar con los comandos que el modelo permite a invitados. Sin DEMO.   |
| Dispositivo      | Solo su propia unidad (X-Device-Key): ver e informar conexión.            |
| Legado (API key) | Como en la práctica 2.5 (solo con MODO_LEGADO=1).                         |
"""

import logging
import secrets
from typing import Any

from app.core.config import Configuracion
from app.core.database import BaseDatos
from app.core.exceptions import NoAutenticado, Prohibido, RecursoNoEncontrado, ReglaNegocioInvalida
from app.core.security import Accion, Actor, TipoActor
from app.models.estado import MovimientoSolicitud
from app.repositories.catalogo_repository import ModeloRepository, UnidadRepository
from app.repositories.comando_repository import ComandoRepository
from app.services.auditoria_service import AuditoriaService

logger = logging.getLogger(__name__)

# Lo que cada tipo de actor puede hacer sobre una unidad a la que tiene acceso.
PERMISOS: dict[TipoActor, frozenset[Accion]] = {
    TipoActor.LEGADO_ADMIN: frozenset(Accion),
    TipoActor.LEGADO_OPERADOR: frozenset(Accion) - {Accion.ELIMINAR},
    TipoActor.ADMIN: frozenset(Accion),
    # DEMO_EDITAR en su unidad: DemoService limita la edición a SUS DEMO privadas.
    TipoActor.USUARIO: frozenset({Accion.FICHA, Accion.VER, Accion.CONTROLAR,
                                  Accion.DEMO_VER, Accion.DEMO_EJECUTAR, Accion.DEMO_EDITAR}),
    TipoActor.INVITADO: frozenset({Accion.FICHA, Accion.VER, Accion.CONTROLAR}),
    TipoActor.DISPOSITIVO: frozenset({Accion.FICHA, Accion.VER, Accion.CONEXION}),
}
# Sin credenciales y con MODO_LEGADO=1 se conserva la lectura pública de la práctica 2.5.
ANONIMO_LEGADO = frozenset({Accion.FICHA, Accion.VER, Accion.DEMO_VER})
# El administrador puede hacer esto en unidades de clientes SIN autorización de soporte.
ADMIN_SIN_SOPORTE = frozenset({Accion.FICHA, Accion.ADMINISTRAR, Accion.ELIMINAR})
# Rechazos que vale la pena dejar en la bitácora.
AUDITAR_RECHAZO = frozenset({Accion.CONTROLAR, Accion.DEMO_EJECUTAR, Accion.DEMO_EDITAR,
                             Accion.ADMINISTRAR, Accion.ELIMINAR})


class AccesoService:
    def __init__(self, db: BaseDatos, config: Configuracion, unidades: UnidadRepository,
                 modelos: ModeloRepository, comandos: ComandoRepository,
                 auditoria: AuditoriaService):
        self._db = db
        self._cfg = config
        self._unidades = unidades
        self._modelos = modelos
        self._comandos = comandos
        self._auditoria = auditoria

    def autorizar(self, actor: Actor | None, id_vehiculo: int, accion: Accion) -> dict[str, Any] | None:
        """Devuelve el contexto de la unidad o lanza 401/403/404."""
        if actor is None:
            if self._cfg.modo_legado and accion in ANONIMO_LEGADO:
                return None
            raise NoAutenticado("Inicia sesión para acceder a esta unidad.")
        if actor.es_legado:
            if accion not in PERMISOS[actor.tipo]:
                raise Prohibido("Esta operación requiere la clave de administrador.")
            return None

        with self._db.sesion() as s:
            ctx = self._unidades.contexto(s, id_vehiculo)
            clave_guardada = (self._unidades.clave_hash(s, id_vehiculo)
                              if ctx and actor.tipo is TipoActor.DISPOSITIVO else None)
        if ctx is None or (ctx["eliminado_en"] and actor.tipo is not TipoActor.ADMIN):
            raise RecursoNoEncontrado(f"El vehículo {id_vehiculo} no existe.")

        motivo = self._motivo_rechazo(actor, ctx, accion, clave_guardada)
        if motivo:
            if accion in AUDITAR_RECHAZO:
                self._auditoria.registrar(actor, f"ACCESO_{accion.value}", "unidad", id_vehiculo,
                                          "RECHAZADO", {"motivo": motivo})
            # A un Usuario no se le confirma que existen unidades ajenas.
            if actor.tipo is TipoActor.USUARIO and ctx["id_propietario"] != actor.id_usuario:
                raise RecursoNoEncontrado(f"El vehículo {id_vehiculo} no existe.")
            raise Prohibido(motivo)
        return ctx

    @staticmethod
    def _motivo_rechazo(actor: Actor, ctx: dict[str, Any], accion: Accion,
                        clave_guardada: str | None) -> str | None:
        tipo = actor.tipo
        if tipo is TipoActor.ADMIN:
            if ctx["id_propietario"] and accion not in ADMIN_SIN_SOPORTE and not ctx["soporte_vigente"]:
                return "La unidad pertenece a un cliente: necesitas su autorización de soporte."
            return None
        if tipo is TipoActor.USUARIO:
            if ctx["id_propietario"] != actor.id_usuario:
                return "La unidad no está asignada a tu cuenta."
        elif tipo is TipoActor.INVITADO:
            if (actor.id_vehiculo != ctx["id_vehiculo"] or ctx["estado_comercial"] != "EXHIBICION"
                    or ctx["id_sesion_invitado"] != actor.id_sesion):
                return "Tu sesión de invitado no corresponde a esta unidad o ya terminó."
        elif tipo is TipoActor.DISPOSITIVO:
            if not clave_guardada or not secrets.compare_digest(clave_guardada, actor.credencial_hash or ""):
                return "La clave del dispositivo no corresponde a esta unidad."
        if accion not in PERMISOS[tipo]:
            return "Tu rol no permite esta operación."
        return None

    # ---------------- comandos permitidos a invitados ----------------
    def capacidades_invitado(self, id_vehiculo: int) -> list[dict[str, Any]]:
        with self._db.sesion() as s:
            ctx = self._unidades.contexto(s, id_vehiculo)
            if not ctx or not ctx["id_modelo"]:
                return []
            return [c for c in self._modelos.capacidades(s, ctx["id_modelo"]) if c["permitido_invitado"]]

    def verificar_comando(self, actor: Actor | None, id_vehiculo: int,
                          solicitud: MovimientoSolicitud) -> MovimientoSolicitud:
        """Invitados: solo comandos con permitido_invitado=1 (VELOCIDAD no). Fuerza origen INVITADO."""
        if actor is None or actor.tipo is not TipoActor.INVITADO:
            return solicitud
        permitidos = {c["codigo"] for c in self.capacidades_invitado(id_vehiculo)}
        codigo = solicitud.codigo
        if codigo is None:
            with self._db.sesion() as s:
                codigo = next((c["codigo"] for c in self._comandos.listar_por_vehiculo(s, id_vehiculo)
                               if c["id_comando"] == solicitud.id_comando), None)
        if codigo not in permitidos:
            self._auditoria.registrar(actor, "ACCESO_CONTROLAR", "unidad", id_vehiculo, "RECHAZADO",
                                      {"motivo": "comando no permitido a invitados", "codigo": codigo})
            raise ReglaNegocioInvalida("Ese comando no está disponible en la sesión de invitado.")
        return solicitud.model_copy(update={"origen": "INVITADO"})
