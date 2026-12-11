from typing import Any

from app.core.database import SesionBD


class HistorialRepository:
    """sp_registrar_historial · sp_obtener_historial"""

    def registrar(self, s: SesionBD, id_vehiculo: int, id_comando: int, origen: str) -> None:
        s.llamar("sp_registrar_historial", id_vehiculo, id_comando, origen)

    def listar(self, s: SesionBD, id_vehiculo: int) -> list[dict[str, Any]]:
        """Historial completo, ya ordenado del más reciente al más antiguo por el SP."""
        return s.llamar("sp_obtener_historial", id_vehiculo)
