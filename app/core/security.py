"""Autenticación por API key y autorización por rol (operador / admin)."""

import secrets
from enum import Enum

from fastapi import HTTPException, Request, Security, status
from fastapi.security import APIKeyHeader

from app.core.config import Configuracion

esquema_api_key = APIKeyHeader(
    name="X-API-Key",
    auto_error=False,
    description="Clave de operador (control) o de administrador (control y eliminación).",
)


class Rol(str, Enum):
    OPERADOR = "operador"
    ADMIN = "admin"


class AutorizadorApiKey:
    """Compara la clave recibida en tiempo constante y devuelve su rol."""

    def __init__(self, configuracion: Configuracion):
        self._claves = {
            Rol.OPERADOR: configuracion.api_key_operador,
            Rol.ADMIN: configuracion.api_key_admin,
        }

    def rol_de(self, clave: str) -> Rol | None:
        for rol, esperada in self._claves.items():
            if secrets.compare_digest(clave.encode(), esperada.encode()):
                return rol
        return None

    def autorizar(self, clave: str | None, rol_minimo: Rol) -> Rol:
        if not clave:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Falta el encabezado X-API-Key.",
                headers={"WWW-Authenticate": "ApiKey"},
            )
        rol = self.rol_de(clave)
        if rol is None:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "API key no válida.")
        if rol_minimo is Rol.ADMIN and rol is not Rol.ADMIN:
            raise HTTPException(
                status.HTTP_403_FORBIDDEN, "Esta operación requiere la clave de administrador."
            )
        return rol


def requiere_operador(request: Request, clave: str | None = Security(esquema_api_key)) -> Rol:
    """Operaciones de control y escritura: operador o admin."""
    return request.app.state.contenedor.autorizador.autorizar(clave, Rol.OPERADOR)


def requiere_admin(request: Request, clave: str | None = Security(esquema_api_key)) -> Rol:
    """Operaciones de eliminación: solo admin."""
    return request.app.state.contenedor.autorizador.autorizar(clave, Rol.ADMIN)
