"""Comprobaciones de existencia y pertenencia reutilizadas por todos los servicios."""

from typing import Any

from app.core.database import SesionBD
from app.core.exceptions import ConflictoNegocio, RecursoNoEncontrado
from app.repositories.comando_repository import ComandoRepository
from app.repositories.demo_repository import DemoRepository, MovimientoDemoRepository
from app.repositories.vehiculo_repository import VehiculoRepository


class ValidadorRelaciones:
    def __init__(self, vehiculos: VehiculoRepository, comandos: ComandoRepository,
                 demos: DemoRepository, movimientos: MovimientoDemoRepository):
        self._vehiculos = vehiculos
        self._comandos = comandos
        self._demos = demos
        self._movimientos = movimientos

    def vehiculo(self, s: SesionBD, id_vehiculo: int, exigir_activo: bool = False) -> dict[str, Any]:
        vehiculo = self._vehiculos.obtener(s, id_vehiculo)
        if vehiculo is None:
            raise RecursoNoEncontrado(f"El vehículo {id_vehiculo} no existe.")
        if exigir_activo and not vehiculo["activo"]:
            raise ConflictoNegocio(f"El vehículo {id_vehiculo} está inactivo.")
        return vehiculo

    def comando(self, s: SesionBD, id_vehiculo: int, id_comando: int) -> dict[str, Any]:
        for comando in self._comandos.listar_por_vehiculo(s, id_vehiculo):
            if comando["id_comando"] == id_comando:
                return comando
        raise RecursoNoEncontrado(
            f"El comando {id_comando} no existe en el catálogo del vehículo {id_vehiculo}."
        )

    def demo(self, s: SesionBD, id_vehiculo: int, id_demo: int) -> dict[str, Any]:
        for demo in self._demos.listar_por_vehiculo(s, id_vehiculo):
            if demo["id_demo"] == id_demo:
                return demo
        raise RecursoNoEncontrado(f"La DEMO {id_demo} no existe para el vehículo {id_vehiculo}.")

    def movimiento_demo(self, s: SesionBD, id_demo: int, id_movimiento: int) -> dict[str, Any]:
        for movimiento in self._movimientos.listar(s, id_demo):
            if movimiento["id_demo_movimiento"] == id_movimiento:
                return movimiento
        raise RecursoNoEncontrado(
            f"El movimiento {id_movimiento} no pertenece a la DEMO {id_demo}."
        )
