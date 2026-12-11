from typing import Any

from app.core.database import SesionBD


def _una(filas: list[dict[str, Any]]) -> dict[str, Any] | None:
    return filas[0] if filas else None


class UsuarioRepository:
    """sp_crear_usuario · sp_obtener_usuario_por_email · sp_obtener_usuario · sp_listar_usuarios ·
    sp_actualizar_usuario · sp_actualizar_password"""

    def crear(self, s: SesionBD, email: str, nombre: str, password_hash: str, rol: str) -> int:
        return int(s.llamar("sp_crear_usuario", email, nombre, password_hash, rol)[0]["id_usuario"])

    def por_email(self, s: SesionBD, email: str) -> dict[str, Any] | None:
        return _una(s.llamar("sp_obtener_usuario_por_email", email))

    def obtener(self, s: SesionBD, id_usuario: int) -> dict[str, Any] | None:
        return _una(s.llamar("sp_obtener_usuario", id_usuario))

    def listar(self, s: SesionBD, rol: str | None, buscar: str | None,
               limite: int, desplazamiento: int) -> list[dict[str, Any]]:
        return s.llamar("sp_listar_usuarios", rol, buscar, limite, desplazamiento)

    def actualizar(self, s: SesionBD, id_usuario: int, nombre: str, rol: str, activo: bool) -> None:
        s.llamar("sp_actualizar_usuario", id_usuario, nombre, rol, activo)

    def actualizar_password(self, s: SesionBD, id_usuario: int, password_hash: str) -> None:
        s.llamar("sp_actualizar_password", id_usuario, password_hash)


class SesionRepository:
    """sp_crear_sesion · sp_validar_sesion · sp_revocar_sesion · sp_revocar_sesiones_usuario"""

    def crear(self, s: SesionBD, id_usuario: int, token_hash: str, segundos: int) -> dict[str, Any]:
        return s.llamar("sp_crear_sesion", id_usuario, token_hash, segundos)[0]

    def validar(self, s: SesionBD, token_hash: str) -> dict[str, Any] | None:
        return _una(s.llamar("sp_validar_sesion", token_hash))

    def revocar(self, s: SesionBD, token_hash: str) -> None:
        s.llamar("sp_revocar_sesion", token_hash)

    def revocar_de_usuario(self, s: SesionBD, id_usuario: int) -> None:
        s.llamar("sp_revocar_sesiones_usuario", id_usuario)
