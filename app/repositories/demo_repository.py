from typing import Any

from app.core.database import SesionBD


class DemoRepository:
    """sp_crear_demo · sp_obtener_demos · sp_actualizar_demo · sp_eliminar_demo"""

    def crear(self, s: SesionBD, id_vehiculo: int, nombre: str, descripcion: str | None) -> int:
        filas = s.llamar("sp_crear_demo", id_vehiculo, nombre, descripcion)
        return int(filas[0]["id_demo"])

    def listar_por_vehiculo(self, s: SesionBD, id_vehiculo: int) -> list[dict[str, Any]]:
        return s.llamar("sp_obtener_demos", id_vehiculo)

    def actualizar(self, s: SesionBD, id_demo: int, nombre: str, descripcion: str | None,
                   activo: bool) -> None:
        s.llamar("sp_actualizar_demo", id_demo, nombre, descripcion, activo)

    def eliminar(self, s: SesionBD, id_demo: int) -> None:
        s.llamar("sp_eliminar_demo", id_demo)


class MovimientoDemoRepository:
    """sp_agregar_movimiento_demo · sp_obtener_movimientos_demo ·
    sp_actualizar_movimiento_demo · sp_eliminar_movimiento_demo"""

    def agregar(self, s: SesionBD, id_demo: int, id_comando: int, orden: int,
                duracion_ms: int, pausa_ms: int) -> None:
        s.llamar("sp_agregar_movimiento_demo", id_demo, id_comando, orden, duracion_ms, pausa_ms)

    def listar(self, s: SesionBD, id_demo: int) -> list[dict[str, Any]]:
        """Movimientos en el orden de ejecución (ORDER BY orden en el SP)."""
        return s.llamar("sp_obtener_movimientos_demo", id_demo)

    def actualizar(self, s: SesionBD, id_demo_movimiento: int, id_comando: int, orden: int,
                   duracion_ms: int, pausa_ms: int) -> None:
        s.llamar("sp_actualizar_movimiento_demo", id_demo_movimiento, id_comando, orden,
                 duracion_ms, pausa_ms)

    def eliminar(self, s: SesionBD, id_demo_movimiento: int) -> None:
        s.llamar("sp_eliminar_movimiento_demo", id_demo_movimiento)
