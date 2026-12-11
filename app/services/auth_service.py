"""Inicio de sesión, resolución de credenciales y cambio de contraseña."""

import logging
from typing import Any

from app.core.config import Configuracion
from app.core.database import BaseDatos
from app.core.exceptions import DemasiadosIntentos, NoAutenticado, Prohibido, SolicitudInvalida
from app.core.security import (
    PREFIJO_DISPOSITIVO,
    PREFIJO_INVITADO,
    PREFIJO_SESION,
    Actor,
    AutorizadorApiKey,
    HasherContrasenas,
    TipoActor,
    generar_token,
    hash_token,
)
from app.repositories.catalogo_repository import InvitadoRepository
from app.repositories.usuario_repository import SesionRepository, UsuarioRepository
from app.services.auditoria_service import AuditoriaService
from app.services.limitador import LimitadorIntentos

logger = logging.getLogger(__name__)

MENSAJE_LOGIN_INVALIDO = "Correo o contraseña incorrectos."


class AuthService:
    def __init__(self, db: BaseDatos, config: Configuracion, usuarios: UsuarioRepository,
                 sesiones: SesionRepository, invitados: InvitadoRepository,
                 api_keys: AutorizadorApiKey, hasher: HasherContrasenas,
                 auditoria: AuditoriaService):
        self._db = db
        self._cfg = config
        self._usuarios = usuarios
        self._sesiones = sesiones
        self._invitados = invitados
        self._api_keys = api_keys
        self.hasher = hasher
        self._auditoria = auditoria
        # 5 fallos por correo o 20 por IP en 10 minutos bloquean temporalmente el inicio de sesión.
        self._por_email = LimitadorIntentos(maximo=5, ventana_s=600)
        self._por_ip = LimitadorIntentos(maximo=20, ventana_s=600)

    # ---------------- inicio y cierre de sesión ----------------
    def login(self, email: str, password: str, ip: str) -> tuple[str, dict[str, Any], dict[str, Any]]:
        if self._por_email.bloqueado(email) or self._por_ip.bloqueado(ip):
            raise DemasiadosIntentos("Demasiados intentos fallidos. Espera unos minutos.")

        with self._db.sesion() as s:
            fila = self._usuarios.por_email(s, email)
        habilitado = bool(fila and fila["activo"] and not fila["eliminado_en"])
        # Se verifica SIEMPRE (con hash de relleno si no existe) para no revelar qué correos existen.
        valido = self.hasher.verificar(fila["password_hash"] if habilitado else None, password)

        if not valido:
            self._por_email.registrar(email)
            self._por_ip.registrar(ip)
            self._auditoria.registrar(None, "LOGIN", "sesion", None, "RECHAZADO",
                                      {"email": email, "ip": ip})
            raise NoAutenticado(MENSAJE_LOGIN_INVALIDO)

        self._por_email.limpiar(email)
        token, token_hash = generar_token(PREFIJO_SESION)
        with self._db.transaccion() as s:
            if self.hasher.requiere_rehash(fila["password_hash"]):
                self._usuarios.actualizar_password(s, fila["id_usuario"], self.hasher.hash(password))
            sesion = self._sesiones.crear(s, fila["id_usuario"], token_hash,
                                          self._cfg.sesion_horas * 3600)
        actor = Actor(tipo=TipoActor(fila["rol"]), id_usuario=fila["id_usuario"], email=fila["email"])
        self._auditoria.registrar(actor, "LOGIN", "sesion", sesion["id_sesion"], "OK", {"ip": ip})
        usuario = {k: fila[k] for k in ("id_usuario", "email", "nombre", "rol")}
        return token, sesion, usuario

    def logout(self, actor: Actor) -> None:
        if actor.tipo not in (TipoActor.ADMIN, TipoActor.USUARIO) or not actor.credencial_hash:
            raise SolicitudInvalida("Solo las sesiones de Administrador o Usuario se cierran aquí.")
        with self._db.transaccion() as s:
            self._sesiones.revocar(s, actor.credencial_hash)
        self._auditoria.registrar(actor, "LOGOUT", "sesion", actor.id_sesion)

    def cambiar_password(self, actor: Actor, actual: str, nueva: str) -> None:
        if actor.tipo not in (TipoActor.ADMIN, TipoActor.USUARIO):
            raise Prohibido("Solo Administradores y Usuarios tienen contraseña.")
        if actual == nueva:
            raise SolicitudInvalida("La contraseña nueva debe ser distinta de la actual.")
        with self._db.sesion() as s:
            fila = self._usuarios.por_email(s, actor.email)
        if not fila or not self.hasher.verificar(fila["password_hash"], actual):
            self._auditoria.registrar(actor, "CAMBIAR_PASSWORD", "usuario", actor.id_usuario, "RECHAZADO")
            raise Prohibido("La contraseña actual no es correcta.")
        with self._db.transaccion() as s:
            self._usuarios.actualizar_password(s, actor.id_usuario, self.hasher.hash(nueva))
            self._sesiones.revocar_de_usuario(s, actor.id_usuario)
        self._auditoria.registrar(actor, "CAMBIAR_PASSWORD", "usuario", actor.id_usuario)

    # ---------------- credenciales -> actor ----------------
    def resolver(self, bearer: str | None, api_key: str | None,
                 clave_dispositivo: str | None) -> Actor | None:
        """Devuelve el actor de la petición, None si no envió credenciales, o 401/403."""
        if bearer:
            actor = self._actor_de_token(bearer.strip())
            if actor is None:
                raise NoAutenticado("Sesión no válida o expirada. Inicia sesión de nuevo.")
            return actor
        if clave_dispositivo:
            if not clave_dispositivo.startswith(PREFIJO_DISPOSITIVO):
                raise NoAutenticado("Clave de dispositivo no válida.")
            # Se compara contra el hash de la unidad cuando se conoce id_vehiculo (AccesoService).
            return Actor(tipo=TipoActor.DISPOSITIVO, credencial_hash=hash_token(clave_dispositivo))
        if api_key:
            if not self._cfg.modo_legado:
                raise NoAutenticado("X-API-Key ya no se acepta: inicia sesión.")
            actor = self._api_keys.actor_de(api_key)
            if actor is None:
                raise Prohibido("API key no válida.")
            return actor
        return None

    def _actor_de_token(self, token: str) -> Actor | None:
        if token.startswith(PREFIJO_SESION):
            with self._db.sesion() as s:
                fila = self._sesiones.validar(s, hash_token(token))
            if not fila:
                return None
            return Actor(tipo=TipoActor(fila["rol"]), id_usuario=fila["id_usuario"],
                         email=fila["email"], nombre=fila["nombre"], id_sesion=fila["id_sesion"],
                         expira_en=fila["expira_en"], credencial_hash=hash_token(token))
        if token.startswith(PREFIJO_INVITADO):
            with self._db.sesion() as s:
                fila = self._invitados.obtener(s, hash_token(token))
            if not fila:
                return None
            return Actor(tipo=TipoActor.INVITADO, id_vehiculo=fila["id_vehiculo"],
                         id_sesion=fila["id_sesion"], expira_en=fila["expira_en"],
                         credencial_hash=hash_token(token))
        return None

    def revalidar(self, actor: Actor) -> Actor | None:
        """Para conexiones WebSocket abiertas: ¿la credencial sigue vigente?"""
        if actor.es_legado or actor.tipo is TipoActor.DISPOSITIVO:
            return actor  # la clave del dispositivo se revalida en AccesoService
        with self._db.sesion() as s:
            if actor.tipo is TipoActor.INVITADO:
                vigente = self._invitados.obtener(s, actor.credencial_hash) is not None
            else:
                fila = self._sesiones.validar(s, actor.credencial_hash)
                vigente = bool(fila) and fila["rol"] == actor.tipo.value
        return actor if vigente else None
