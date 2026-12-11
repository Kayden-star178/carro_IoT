from typing import Any

from app.core.database import SesionBD


class ComandoRepository:
    """sp_crear_comando · sp_obtener_comandos_vehiculo · sp_actualizar_comando ·
    sp_eliminar_comando"""

    def crear(self, s: SesionBD, id_vehiculo: int, nombre: str, codigo: int,
              descripcion: str | None) -> int:
        filas = s.llamar("sp_crear_comando", id_vehiculo, nombre, codigo, descripcion)
        return int(filas[0]["id_comando"])

    def listar_por_vehiculo(self, s: SesionBD, id_vehiculo: int) -> list[dict[str, Any]]:
        return s.llamar("sp_obtener_comandos_vehiculo", id_vehiculo)

    def actualizar(self, s: SesionBD, id_comando: int, nombre: str, codigo: int,
                   descripcion: str | None, activo: bool) -> None:
        s.llamar("sp_actualizar_comando", id_comando, nombre, codigo, descripcion, activo)

    def eliminar(self, s: SesionBD, id_comando: int) -> None:
        s.llamar("sp_eliminar_comando", id_comando)
