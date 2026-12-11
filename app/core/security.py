"""Identidad y credenciales.

Credenciales aceptadas:

* ``Authorization: Bearer ses_...``  sesión de Administrador o Usuario (inicio de sesión).
* ``Authorization: Bearer inv_...``  sesión de Invitado (5 minutos, una unidad de exhibición).
* ``X-Device-Key: dev_...``          clave propia de UNA unidad física (ESP8266).
* ``X-API-Key``                      claves compartidas de la práctica 2.5. Solo si MODO_LEGADO=1.

Los tokens y claves nunca se guardan: en RDS solo queda su SHA-256. Las contraseñas se
guardan con Argon2id. Las comparaciones son en tiempo constante.
"""

import hashlib
import secrets
from dataclasses import dataclass
from datetime import datetime
from enum import Enum

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError, VerifyMismatchError
from fastapi.security import APIKeyHeader, HTTPBearer

from app.core.config import Configuracion

# ---------------- esquemas para Swagger (botón Authorize) ----------------
esquema_bearer = HTTPBearer(
    auto_error=False,
    description="Token de sesión (`ses_…` de /auth/login o `inv_…` de /invitado/sesiones).",
)
esquema_api_key = APIKeyHeader(
    name="X-API-Key", auto_error=False,
    description="Clave compartida de la práctica 2.5 (solo con MODO_LEGADO=1).",
)
esquema_dispositivo = APIKeyHeader(
    name="X-Device-Key", auto_error=False,
    description="Clave propia de la unidad física (ESP8266).",
)

PREFIJO_SESION = "ses_"
PREFIJO_INVITADO = "inv_"
PREFIJO_DISPOSITIVO = "dev_"


def generar_token(prefijo: str) -> tuple[str, str]:
    """Devuelve (token para el cliente, SHA-256 para guardar en RDS)."""
    token = prefijo + secrets.token_urlsafe(32)
    return token, hash_token(token)


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


class HasherContrasenas:
    """Argon2id con los parámetros recomendados por argon2-cffi."""

    LONGITUD_MIN = 10
    LONGITUD_MAX = 128

    def __init__(self) -> None:
        self._ph = PasswordHasher()
        # Hash de relleno: se verifica contra él cuando el correo no existe para que la
        # respuesta tarde lo mismo y no revele qué correos están registrados.
        self._relleno = self._ph.hash(secrets.token_urlsafe(16))

    def hash(self, contrasena: str) -> str:
        return self._ph.hash(contrasena)

    def verificar(self, hash_guardado: str | None, contrasena: str) -> bool:
        try:
            return self._ph.verify(hash_guardado or self._relleno, contrasena) and hash_guardado is not None
        except (VerifyMismatchError, VerificationError, InvalidHashError):
            return False

    def requiere_rehash(self, hash_guardado: str) -> bool:
        try:
            return self._ph.check_needs_rehash(hash_guardado)
        except InvalidHashError:
            return False


# ---------------- actor autenticado ----------------
class TipoActor(str, Enum):
    ADMIN = "ADMIN"
    USUARIO = "USUARIO"
    INVITADO = "INVITADO"
    DISPOSITIVO = "DISPOSITIVO"
    LEGADO_OPERADOR = "LEGADO_OPERADOR"
    LEGADO_ADMIN = "LEGADO_ADMIN"


class Accion(str, Enum):
    FICHA = "FICHA"                    # datos de la unidad y su catálogo de comandos
    VER = "VER"                        # estado, historial, WebSocket
    CONTROLAR = "CONTROLAR"            # movimientos individuales
    CONEXION = "CONEXION"              # informar conectado/desconectado
    DEMO_VER = "DEMO_VER"
    DEMO_EJECUTAR = "DEMO_EJECUTAR"
    DEMO_EDITAR = "DEMO_EDITAR"
    ADMINISTRAR = "ADMINISTRAR"        # datos de la unidad y su catálogo
    ELIMINAR = "ELIMINAR"


@dataclass(frozen=True)
class Actor:
    tipo: TipoActor
    id_usuario: int | None = None
    email: str | None = None
    nombre: str | None = None
    id_vehiculo: int | None = None      # invitado: unidad reservada
    id_sesion: int | None = None
    expira_en: datetime | None = None
    credencial_hash: str | None = None  # SHA-256 del token o clave: permite revalidar el WebSocket

    @property
    def es_admin(self) -> bool:
        return self.tipo in (TipoActor.ADMIN, TipoActor.LEGADO_ADMIN)

    @property
    def es_legado(self) -> bool:
        return self.tipo in (TipoActor.LEGADO_OPERADOR, TipoActor.LEGADO_ADMIN)

    @property
    def rol_auditoria(self) -> str:
        if self.tipo in (TipoActor.ADMIN, TipoActor.LEGADO_ADMIN, TipoActor.LEGADO_OPERADOR):
            return "ADMIN"
        if self.tipo is TipoActor.USUARIO:
            return "USUARIO"
        if self.tipo is TipoActor.INVITADO:
            return "INVITADO"
        return "SISTEMA"


# ---------------- claves compartidas (práctica 2.5) ----------------
class AutorizadorApiKey:
    """Compara la clave recibida en tiempo constante. Solo se usa con MODO_LEGADO=1."""

    def __init__(self, configuracion: Configuracion):
        self._activo = configuracion.modo_legado
        self._claves = (
            (TipoActor.LEGADO_ADMIN, configuracion.api_key_admin),
            (TipoActor.LEGADO_OPERADOR, configuracion.api_key_operador),
        )

    def actor_de(self, clave: str) -> Actor | None:
        if not self._activo or not clave:
            return None
        for tipo, esperada in self._claves:
            if esperada and secrets.compare_digest(clave.encode(), esperada.encode()):
                return Actor(tipo=tipo)
        return None
