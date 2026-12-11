from typing import Any

from app.core.database import BaseDatos
from app.core.exceptions import ConflictoNegocio, Prohibido, RecursoNoEncontrado, ReglaNegocioInvalida
from app.core.security import Actor, TipoActor
from app.models.demo import (
    Demo,
    DemoActualizar,
    DemoCrear,
    MovimientoDemo,
    MovimientoDemoActualizar,
    MovimientoDemoCrear,
)
from app.repositories.catalogo_repository import ModeloRepository, UnidadRepository
from app.repositories.comando_repository import ComandoRepository
from app.repositories.demo_repository import DemoRepository, MovimientoDemoRepository
from app.services.validador import ValidadorRelaciones


MAX_DEMOS_PRIVADAS_POR_UNIDAD = 20
MAX_MOVIMIENTOS_POR_DEMO = 50


class DemoService:
    """CRUD de DEMO y de sus movimientos. La ejecución vive en DemoExecutor.

    Práctica 4.3: hay DEMO de FÁBRICA (visibles para quien puede ver la unidad; solo las edita un
    Administrador) y PRIVADAS (de un comprador: solo él las ve, edita y ejecuta). Eliminar una
    privada es una baja lógica. La duración de cada paso no puede superar la duración máxima que
    el modelo define para ese comando.
    """

    def __init__(self, db: BaseDatos, validador: ValidadorRelaciones, demos: DemoRepository,
                 movimientos: MovimientoDemoRepository, comandos: ComandoRepository,
                 unidades: UnidadRepository | None = None, modelos: ModeloRepository | None = None):
        self._db = db
        self._validar = validador
        self._demos = demos
        self._movimientos = movimientos
        self._comandos = comandos
        self._unidades = unidades or UnidadRepository()
        self._modelos = modelos or ModeloRepository()

    # ---------- reglas de propiedad ----------
    @staticmethod
    def visible(actor: Actor | None, demo: dict[str, Any]) -> bool:
        if demo.get("eliminado_en"):
            return False
        if (demo.get("tipo") or "FABRICA") == "FABRICA":
            return True
        return bool(actor and actor.tipo is TipoActor.USUARIO and demo.get("id_propietario") == actor.id_usuario)

    @classmethod
    def editable(cls, actor: Actor | None, demo: dict[str, Any]) -> bool:
        if actor is None or not cls.visible(actor, demo):
            return False
        if (demo.get("tipo") or "FABRICA") == "FABRICA":
            return actor.es_admin or actor.es_legado
        return True   # privada visible => es del comprador

    def _demo_autorizada(self, s, actor: Actor | None, id_vehiculo: int, id_demo: int,
                         editar: bool) -> dict[str, Any]:
        demo = self._validar.demo(s, id_vehiculo, id_demo)
        if not self.visible(actor, demo):
            raise RecursoNoEncontrado(f"La DEMO {id_demo} no existe en el vehículo {id_vehiculo}.")
        if editar and not self.editable(actor, demo):
            raise Prohibido("Las DEMO de fábrica solo las edita un Administrador. Crea tu propia DEMO.")
        return demo

    def autorizar(self, actor: Actor | None, id_vehiculo: int, id_demo: int, editar: bool = False) -> dict[str, Any]:
        with self._db.sesion() as s:
            self._validar.vehiculo(s, id_vehiculo)
            return self._demo_autorizada(s, actor, id_vehiculo, id_demo, editar)

    def _salida(self, actor: Actor | None, demo: dict[str, Any]) -> Demo:
        return Demo.model_validate({**demo, "editable": self.editable(actor, demo)})

    # ---------- DEMO ----------
    def listar(self, id_vehiculo: int, actor: Actor | None = None) -> list[Demo]:
        with self._db.sesion() as s:
            self._validar.vehiculo(s, id_vehiculo)
            return [self._salida(actor, d) for d in self._demos.listar_por_vehiculo(s, id_vehiculo)
                    if self.visible(actor, d)]

    def crear(self, id_vehiculo: int, datos: DemoCrear, actor: Actor | None = None) -> Demo:
        with self._db.transaccion() as s:
            self._validar.vehiculo(s, id_vehiculo)
            if actor is not None and actor.tipo is TipoActor.USUARIO:
                propias = [d for d in self._demos.listar_por_vehiculo(s, id_vehiculo)
                           if self.visible(actor, d) and d.get("tipo") == "PRIVADA"]
                if len(propias) >= MAX_DEMOS_PRIVADAS_POR_UNIDAD:
                    raise ReglaNegocioInvalida(
                        f"Máximo {MAX_DEMOS_PRIVADAS_POR_UNIDAD} DEMO propias por unidad. Elimina alguna.")
                filas = s.llamar("sp_crear_demo_tipada", id_vehiculo, datos.nombre, datos.descripcion,
                                 "PRIVADA", actor.id_usuario)
                nuevo_id = int(filas[0]["id_demo"])
            else:
                nuevo_id = self._demos.crear(s, id_vehiculo, datos.nombre, datos.descripcion)
            return self._salida(actor, self._validar.demo(s, id_vehiculo, nuevo_id))

    def actualizar(self, id_vehiculo: int, id_demo: int, cambios: DemoActualizar,
                   actor: Actor | None = None) -> Demo:
        with self._db.transaccion() as s:
            self._validar.vehiculo(s, id_vehiculo)
            actual = self._demo_autorizada(s, actor, id_vehiculo, id_demo, editar=True)
            final = {**actual, **cambios.model_dump(exclude_unset=True)}
            self._demos.actualizar(s, id_demo, final["nombre"], final["descripcion"], bool(final["activo"]))
            return self._salida(actor, self._validar.demo(s, id_vehiculo, id_demo))

    def eliminar(self, id_vehiculo: int, id_demo: int, actor: Actor | None = None) -> None:
        """Privada: baja lógica (sp_baja_demo). Fábrica: solo Administrador (sp_eliminar_demo)."""
        with self._db.transaccion() as s:
            self._validar.vehiculo(s, id_vehiculo)
            demo = self._demo_autorizada(s, actor, id_vehiculo, id_demo, editar=True)
            if demo.get("tipo") == "PRIVADA":
                s.llamar("sp_baja_demo", id_demo)
            elif actor is None or actor.tipo not in (TipoActor.ADMIN, TipoActor.LEGADO_ADMIN):
                raise Prohibido("Eliminar una DEMO de fábrica requiere un Administrador.")
            else:
                self._demos.eliminar(s, id_demo)

    # ---------- movimientos de la DEMO ----------
    def listar_movimientos(self, id_vehiculo: int, id_demo: int,
                           actor: Actor | None = None) -> list[MovimientoDemo]:
        with self._db.sesion() as s:
            self._validar.vehiculo(s, id_vehiculo)
            self._demo_autorizada(s, actor, id_vehiculo, id_demo, editar=False)
            return [MovimientoDemo.model_validate(m) for m in self._movimientos.listar(s, id_demo)]

    def _duracion_permitida(self, s, id_vehiculo: int, id_comando: int, duracion_ms: int) -> None:
        """La duración de un paso no supera la duración máxima del comando en el modelo."""
        comando = next((c for c in self._comandos.listar_por_vehiculo(s, id_vehiculo)
                        if c["id_comando"] == id_comando), None)
        ctx = self._unidades.contexto(s, id_vehiculo)
        if not comando or not ctx or not ctx["id_modelo"]:
            return   # vehículos de la práctica 2.5 sin modelo: rige el límite general (60 s)
        cap = next((c for c in self._modelos.capacidades(s, ctx["id_modelo"])
                    if c["codigo"] == comando["codigo"]), None)
        if cap and cap["tipo"] != "PARO" and duracion_ms > cap["duracion_max_ms"]:
            raise ReglaNegocioInvalida(
                f"{comando['nombre']} admite como máximo {cap['duracion_max_ms']} ms por paso.")

    def agregar_movimiento(self, id_vehiculo: int, id_demo: int,
                           datos: MovimientoDemoCrear, actor: Actor | None = None) -> MovimientoDemo:
        with self._db.transaccion() as s:
            self._validar.vehiculo(s, id_vehiculo)
            self._demo_autorizada(s, actor, id_vehiculo, id_demo, editar=True)
            self._comando_del_vehiculo(s, id_vehiculo, datos.id_comando)
            if len(self._movimientos.listar(s, id_demo)) >= MAX_MOVIMIENTOS_POR_DEMO:
                raise ReglaNegocioInvalida(f"Una DEMO admite como máximo {MAX_MOVIMIENTOS_POR_DEMO} pasos.")
            self._duracion_permitida(s, id_vehiculo, datos.id_comando, datos.duracion_ms)
            # Un orden repetido viola uq_demo_orden -> IntegrityError -> 409.
            self._movimientos.agregar(s, id_demo, datos.id_comando, datos.orden,
                                      datos.duracion_ms, datos.pausa_ms)
            # sp_agregar_movimiento_demo no devuelve el id: se localiza por su orden (único).
            for m in self._movimientos.listar(s, id_demo):
                if m["orden"] == datos.orden:
                    return MovimientoDemo.model_validate(m)
        raise RuntimeError("No se pudo recuperar el movimiento recién agregado.")

    def actualizar_movimiento(self, id_vehiculo: int, id_demo: int, id_movimiento: int,
                              cambios: MovimientoDemoActualizar,
                              actor: Actor | None = None) -> MovimientoDemo:
        with self._db.transaccion() as s:
            self._validar.vehiculo(s, id_vehiculo)
            self._demo_autorizada(s, actor, id_vehiculo, id_demo, editar=True)
            actual = self._validar.movimiento_demo(s, id_demo, id_movimiento)
            final = {**actual, **cambios.model_dump(exclude_unset=True)}
            if "id_comando" in cambios.model_fields_set:
                self._comando_del_vehiculo(s, id_vehiculo, final["id_comando"])
            if {"id_comando", "duracion_ms"} & cambios.model_fields_set:
                self._duracion_permitida(s, id_vehiculo, final["id_comando"], final["duracion_ms"])
            self._movimientos.actualizar(s, id_movimiento, final["id_comando"], final["orden"],
                                         final["duracion_ms"], final["pausa_ms"])
            return MovimientoDemo.model_validate(self._validar.movimiento_demo(s, id_demo, id_movimiento))

    def eliminar_movimiento(self, id_vehiculo: int, id_demo: int, id_movimiento: int,
                            actor: Actor | None = None) -> None:
        with self._db.transaccion() as s:
            self._validar.vehiculo(s, id_vehiculo)
            self._demo_autorizada(s, actor, id_vehiculo, id_demo, editar=True)
            self._validar.movimiento_demo(s, id_demo, id_movimiento)
            self._movimientos.eliminar(s, id_movimiento)

    # ---------- preparación de la ejecución ----------
    def preparar_ejecucion(self, id_vehiculo: int, id_demo: int) -> tuple[Demo, list[MovimientoDemo]]:
        """Valida vehículo activo, DEMO activa del vehículo y lee sus N movimientos."""
        with self._db.sesion() as s:
            self._validar.vehiculo(s, id_vehiculo, exigir_activo=True)
            demo = self._validar.demo(s, id_vehiculo, id_demo)
            if demo.get("eliminado_en"):
                raise RecursoNoEncontrado(f"La DEMO {id_demo} no existe en el vehículo {id_vehiculo}.")
            if not demo["activo"]:
                raise ConflictoNegocio(f"La DEMO {id_demo} está inactiva.")
            movimientos = self._movimientos.listar(s, id_demo)
            if not movimientos:
                raise ReglaNegocioInvalida(f"La DEMO {id_demo} no tiene movimientos registrados.")
            activos = {c["id_comando"]: c["activo"] for c in self._comandos.listar_por_vehiculo(s, id_vehiculo)}
        inactivos = [m["comando"] for m in movimientos if not activos.get(m["id_comando"], False)]
        if inactivos:
            raise ConflictoNegocio(
                "La DEMO incluye comandos inactivos o de otro vehículo: " + ", ".join(inactivos)
            )
        return Demo.model_validate(demo), [MovimientoDemo.model_validate(m) for m in movimientos]

    def _comando_del_vehiculo(self, s, id_vehiculo: int, id_comando: int) -> None:
        for c in self._comandos.listar_por_vehiculo(s, id_vehiculo):
            if c["id_comando"] == id_comando:
                return
        raise ReglaNegocioInvalida(
            f"El comando {id_comando} no pertenece al catálogo del vehículo {id_vehiculo}."
        )
