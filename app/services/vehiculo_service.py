from typing import Any

from app.core.database import BaseDatos
from app.models.comando import Comando
from app.models.demo import Demo
from app.models.estado import EstadoVehiculo
from app.models.vehiculo import Vehiculo, VehiculoActualizar, VehiculoCrear
from app.repositories.comando_repository import ComandoRepository
from app.repositories.demo_repository import DemoRepository
from app.repositories.estado_repository import EstadoRepository
from app.repositories.vehiculo_repository import VehiculoRepository
from app.services.validador import ValidadorRelaciones


class VehiculoService:
    def __init__(self, db: BaseDatos, validador: ValidadorRelaciones,
                 vehiculos: VehiculoRepository, comandos: ComandoRepository,
                 estados: EstadoRepository, demos: DemoRepository):
        self._db = db
        self._validar = validador
        self._vehiculos = vehiculos
        self._comandos = comandos
        self._estados = estados
        self._demos = demos

    def listar(self) -> list[Vehiculo]:
        with self._db.sesion() as s:
            return [Vehiculo.model_validate(f) for f in self._vehiculos.listar(s)]

    def obtener(self, id_vehiculo: int) -> Vehiculo:
        with self._db.sesion() as s:
            return Vehiculo.model_validate(self._validar.vehiculo(s, id_vehiculo))

    def resumen(self, id_vehiculo: int) -> dict[str, Any]:
        """Vehículo + catálogo de comandos + último estado + DEMO asociadas."""
        with self._db.sesion() as s:
            vehiculo = self._validar.vehiculo(s, id_vehiculo)
            comandos = self._comandos.listar_por_vehiculo(s, id_vehiculo)
            estado = self._estados.obtener(s, id_vehiculo)
            demos = self._demos.listar_por_vehiculo(s, id_vehiculo)
        return {
            "vehiculo": Vehiculo.model_validate(vehiculo),
            "comandos": [Comando.model_validate(c) for c in comandos],
            "estado": EstadoVehiculo.model_validate(estado) if estado else None,
            "demos": [Demo.model_validate(d) for d in demos],
        }

    def crear(self, datos: VehiculoCrear) -> Vehiculo:
        with self._db.transaccion() as s:
            nuevo_id = self._vehiculos.crear(
                s, datos.nombre, datos.modelo, datos.descripcion, datos.microcontrolador
            )
            return Vehiculo.model_validate(self._vehiculos.obtener(s, nuevo_id))

    def actualizar(self, id_vehiculo: int, cambios: VehiculoActualizar) -> Vehiculo:
        with self._db.transaccion() as s:
            actual = self._validar.vehiculo(s, id_vehiculo)
            final = {**actual, **cambios.model_dump(exclude_unset=True)}
            self._vehiculos.actualizar(
                s, id_vehiculo, final["nombre"], final["modelo"], final["descripcion"],
                final["microcontrolador"], bool(final["activo"]),
            )
            return Vehiculo.model_validate(self._vehiculos.obtener(s, id_vehiculo))

    def eliminar(self, id_vehiculo: int) -> None:
        with self._db.transaccion() as s:
            self._validar.vehiculo(s, id_vehiculo)
            self._vehiculos.eliminar(s, id_vehiculo)
