from typing import Any

from app.core.database import SesionBD


class VehiculoRepository:
    """sp_crear_vehiculo · sp_obtener_vehiculos · sp_obtener_vehiculo ·
    sp_actualizar_vehiculo · sp_eliminar_vehiculo"""

    def crear(self, s: SesionBD, nombre: str, modelo: str | None,
              descripcion: str | None, microcontrolador: str | None) -> int:
        filas = s.llamar("sp_crear_vehiculo", nombre, modelo, descripcion, microcontrolador)
        return int(filas[0]["id_vehiculo"])

    def listar(self, s: SesionBD) -> list[dict[str, Any]]:
        return s.llamar("sp_obtener_vehiculos")

    def obtener(self, s: SesionBD, id_vehiculo: int) -> dict[str, Any] | None:
        filas = s.llamar("sp_obtener_vehiculo", id_vehiculo)
        return filas[0] if filas else None

    def actualizar(self, s: SesionBD, id_vehiculo: int, nombre: str, modelo: str | None,
                   descripcion: str | None, microcontrolador: str | None, activo: bool) -> None:
        s.llamar("sp_actualizar_vehiculo", id_vehiculo, nombre, modelo,
                 descripcion, microcontrolador, activo)

    def eliminar(self, s: SesionBD, id_vehiculo: int) -> None:
        s.llamar("sp_eliminar_vehiculo", id_vehiculo)
