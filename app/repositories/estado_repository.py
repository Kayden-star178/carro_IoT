from typing import Any

from app.core.database import SesionBD


class EstadoRepository:
    """sp_actualizar_estado · sp_obtener_estado"""

    def actualizar(self, s: SesionBD, id_vehiculo: int, id_comando: int | None,
                   conectado: bool) -> None:
        s.llamar("sp_actualizar_estado", id_vehiculo, id_comando, conectado)

    def obtener(self, s: SesionBD, id_vehiculo: int) -> dict[str, Any] | None:
        filas = s.llamar("sp_obtener_estado", id_vehiculo)
        return filas[0] if filas else None
