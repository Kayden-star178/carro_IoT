from app.core.database import BaseDatos
from app.core.exceptions import ConflictoNegocio, ReglaNegocioInvalida
from app.models.demo import (
    Demo,
    DemoActualizar,
    DemoCrear,
    MovimientoDemo,
    MovimientoDemoActualizar,
    MovimientoDemoCrear,
)
from app.repositories.comando_repository import ComandoRepository
from app.repositories.demo_repository import DemoRepository, MovimientoDemoRepository
from app.services.validador import ValidadorRelaciones


class DemoService:
    """CRUD de DEMO y de sus movimientos. La ejecución vive en DemoExecutor."""

    def __init__(self, db: BaseDatos, validador: ValidadorRelaciones, demos: DemoRepository,
                 movimientos: MovimientoDemoRepository, comandos: ComandoRepository):
        self._db = db
        self._validar = validador
        self._demos = demos
        self._movimientos = movimientos
        self._comandos = comandos

    # ---------- DEMO ----------
    def listar(self, id_vehiculo: int) -> list[Demo]:
        with self._db.sesion() as s:
            self._validar.vehiculo(s, id_vehiculo)
            return [Demo.model_validate(d) for d in self._demos.listar_por_vehiculo(s, id_vehiculo)]

    def crear(self, id_vehiculo: int, datos: DemoCrear) -> Demo:
        with self._db.transaccion() as s:
            self._validar.vehiculo(s, id_vehiculo)
            nuevo_id = self._demos.crear(s, id_vehiculo, datos.nombre, datos.descripcion)
            return Demo.model_validate(self._validar.demo(s, id_vehiculo, nuevo_id))

    def actualizar(self, id_vehiculo: int, id_demo: int, cambios: DemoActualizar) -> Demo:
        with self._db.transaccion() as s:
            self._validar.vehiculo(s, id_vehiculo)
            actual = self._validar.demo(s, id_vehiculo, id_demo)
            final = {**actual, **cambios.model_dump(exclude_unset=True)}
            self._demos.actualizar(s, id_demo, final["nombre"], final["descripcion"], bool(final["activo"]))
            return Demo.model_validate(self._validar.demo(s, id_vehiculo, id_demo))

    def eliminar(self, id_vehiculo: int, id_demo: int) -> None:
        with self._db.transaccion() as s:
            self._validar.vehiculo(s, id_vehiculo)
            self._validar.demo(s, id_vehiculo, id_demo)
            self._demos.eliminar(s, id_demo)

    # ---------- movimientos de la DEMO ----------
    def listar_movimientos(self, id_vehiculo: int, id_demo: int) -> list[MovimientoDemo]:
        with self._db.sesion() as s:
            self._validar.vehiculo(s, id_vehiculo)
            self._validar.demo(s, id_vehiculo, id_demo)
            return [MovimientoDemo.model_validate(m) for m in self._movimientos.listar(s, id_demo)]

    def agregar_movimiento(self, id_vehiculo: int, id_demo: int,
                           datos: MovimientoDemoCrear) -> MovimientoDemo:
        with self._db.transaccion() as s:
            self._validar.vehiculo(s, id_vehiculo)
            self._validar.demo(s, id_vehiculo, id_demo)
            self._comando_del_vehiculo(s, id_vehiculo, datos.id_comando)
            # Un orden repetido viola uq_demo_orden -> IntegrityError -> 409.
            self._movimientos.agregar(s, id_demo, datos.id_comando, datos.orden,
                                      datos.duracion_ms, datos.pausa_ms)
            # sp_agregar_movimiento_demo no devuelve el id: se localiza por su orden (único).
            for m in self._movimientos.listar(s, id_demo):
                if m["orden"] == datos.orden:
                    return MovimientoDemo.model_validate(m)
        raise RuntimeError("No se pudo recuperar el movimiento recién agregado.")

    def actualizar_movimiento(self, id_vehiculo: int, id_demo: int, id_movimiento: int,
                              cambios: MovimientoDemoActualizar) -> MovimientoDemo:
        with self._db.transaccion() as s:
            self._validar.vehiculo(s, id_vehiculo)
            self._validar.demo(s, id_vehiculo, id_demo)
            actual = self._validar.movimiento_demo(s, id_demo, id_movimiento)
            final = {**actual, **cambios.model_dump(exclude_unset=True)}
            if "id_comando" in cambios.model_fields_set:
                self._comando_del_vehiculo(s, id_vehiculo, final["id_comando"])
            self._movimientos.actualizar(s, id_movimiento, final["id_comando"], final["orden"],
                                         final["duracion_ms"], final["pausa_ms"])
            return MovimientoDemo.model_validate(self._validar.movimiento_demo(s, id_demo, id_movimiento))

    def eliminar_movimiento(self, id_vehiculo: int, id_demo: int, id_movimiento: int) -> None:
        with self._db.transaccion() as s:
            self._validar.vehiculo(s, id_vehiculo)
            self._validar.demo(s, id_vehiculo, id_demo)
            self._validar.movimiento_demo(s, id_demo, id_movimiento)
            self._movimientos.eliminar(s, id_movimiento)

    # ---------- preparación de la ejecución ----------
    def preparar_ejecucion(self, id_vehiculo: int, id_demo: int) -> tuple[Demo, list[MovimientoDemo]]:
        """Valida vehículo activo, DEMO activa del vehículo y lee sus N movimientos."""
        with self._db.sesion() as s:
            self._validar.vehiculo(s, id_vehiculo, exigir_activo=True)
            demo = self._validar.demo(s, id_vehiculo, id_demo)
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
