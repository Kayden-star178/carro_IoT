"""Modelos de la práctica 4.3: sesiones, usuarios, modelos, unidades, invitados y auditoría."""

from datetime import datetime
from typing import Literal

from pydantic import Field, field_validator

from app.models.comun import ModeloBase, ModeloSalida

PATRON_EMAIL = r"^[^@\s]{1,64}@[^@\s]+\.[^@\s]{2,}$"
RolUsuario = Literal["ADMIN", "USUARIO"]
EstadoAsignable = Literal["DISPONIBLE", "EXHIBICION", "INACTIVO"]
TipoCapacidad = Literal["MANTENER", "PULSO", "PARO"]


def _email(valor):
    return valor.strip().lower() if isinstance(valor, str) else valor


# ======================= autenticación =======================
class LoginSolicitud(ModeloBase):
    email: str = Field(max_length=120, pattern=PATRON_EMAIL, examples=["admin@empresa.mx"])
    password: str = Field(min_length=1, max_length=128)

    _norm = field_validator("email", mode="before")(_email)


class UsuarioPublico(ModeloSalida):
    id_usuario: int
    email: str
    nombre: str
    rol: str


class LoginRespuesta(ModeloSalida):
    token: str = Field(description="Guárdalo en sessionStorage; se muestra una sola vez.")
    tipo: str = "Bearer"
    expira_en: datetime
    usuario: UsuarioPublico


class Yo(ModeloSalida):
    tipo: str
    usuario: UsuarioPublico | None = None
    id_vehiculo: int | None = None
    expira_en: datetime | None = None


class CambioPassword(ModeloBase):
    password_actual: str = Field(min_length=1, max_length=128)
    password_nueva: str = Field(min_length=10, max_length=128)


class TicketWebSocket(ModeloSalida):
    ticket: str
    expira_en_segundos: int
    websocket: str = Field(description="URL completa; el ticket es de un solo uso.")


# ======================= usuarios =======================
class UsuarioCrear(ModeloBase):
    email: str = Field(max_length=120, pattern=PATRON_EMAIL)
    nombre: str = Field(min_length=2, max_length=100)
    password: str = Field(min_length=10, max_length=128,
                          description="Mínimo 10 caracteres. Se guarda con Argon2id.")
    rol: RolUsuario = "USUARIO"

    _norm = field_validator("email", mode="before")(_email)


class UsuarioActualizar(ModeloBase):
    nombre: str | None = Field(default=None, min_length=2, max_length=100)
    rol: RolUsuario | None = None
    activo: bool | None = None


class PasswordRestablecer(ModeloBase):
    password: str = Field(min_length=10, max_length=128)


class Usuario(ModeloSalida):
    id_usuario: int
    email: str
    nombre: str
    rol: str
    activo: bool
    creado_en: datetime | None = None
    unidades: int | None = None


class PaginaUsuarios(ModeloSalida):
    total: int
    elementos: list[Usuario]


# ======================= modelos comerciales =======================
class ModeloCrear(ModeloBase):
    nombre: str = Field(min_length=2, max_length=80, examples=["Vehículo Batman IoT"])
    descripcion: str | None = Field(default=None, max_length=500)
    imagen: str | None = Field(default=None, max_length=255,
                               pattern=r"^(assets/[\w./-]+|https://[\w./%-]+)$",
                               description="Ruta relativa assets/... o URL https.")


class ModeloActualizar(ModeloBase):
    nombre: str | None = Field(default=None, min_length=2, max_length=80)
    descripcion: str | None = Field(default=None, max_length=500)
    imagen: str | None = Field(default=None, max_length=255,
                               pattern=r"^(assets/[\w./-]+|https://[\w./%-]+)$")
    activo: bool | None = None


class Capacidad(ModeloSalida):
    codigo: int
    nombre: str
    tipo: str
    duracion_max_ms: int
    permitido_invitado: bool


class CapacidadGuardar(ModeloBase):
    codigo: int = Field(ge=0, le=65535)
    nombre: str = Field(min_length=2, max_length=60, pattern=r"^[A-Z][A-Z0-9_]*$")
    tipo: TipoCapacidad = "MANTENER"
    duracion_max_ms: int = Field(default=5000, ge=0, le=60000)
    permitido_invitado: bool = True

    @field_validator("nombre", mode="before")
    @classmethod
    def _mayus(cls, v):
        return v.strip().upper() if isinstance(v, str) else v


class Modelo(ModeloSalida):
    id_modelo: int
    nombre: str
    descripcion: str | None = None
    imagen: str | None = None
    activo: bool
    creado_en: datetime | None = None
    unidades: int | None = None
    unidades_exhibicion: int | None = None
    capacidades: int | list[Capacidad] | None = None


# ======================= unidades físicas =======================
class UnidadRegistrar(ModeloBase):
    id_modelo: int = Field(gt=0)
    numero_serie: str = Field(min_length=3, max_length=40, pattern=r"^[A-Za-z0-9][A-Za-z0-9_-]*$")
    nombre: str = Field(min_length=2, max_length=80)
    descripcion: str | None = Field(default=None, max_length=255)
    microcontrolador: str | None = Field(default="ESP8266", max_length=50)
    estado_comercial: EstadoAsignable = "DISPONIBLE"


class UnidadActualizar(ModeloBase):
    numero_serie: str | None = Field(default=None, min_length=3, max_length=40,
                                     pattern=r"^[A-Za-z0-9][A-Za-z0-9_-]*$")
    nombre: str | None = Field(default=None, min_length=2, max_length=80)
    descripcion: str | None = Field(default=None, max_length=255)
    microcontrolador: str | None = Field(default=None, max_length=50)
    estado_comercial: EstadoAsignable | None = Field(
        default=None, description="ASIGNADO solo se obtiene con /asignar.")


class Unidad(ModeloSalida):
    id_vehiculo: int
    numero_serie: str | None = None
    nombre: str
    descripcion: str | None = None
    microcontrolador: str | None = None
    fecha_registro: datetime | None = None
    id_modelo: int | None = None
    modelo_comercial: str | None = None
    estado_comercial: str
    activo: bool
    eliminado_en: datetime | None = None
    id_propietario: int | None = None
    propietario: str | None = None
    propietario_email: str | None = None
    tiene_clave_dispositivo: bool = False


class PaginaUnidades(ModeloSalida):
    total: int
    elementos: list[Unidad]


class AsignarSolicitud(ModeloBase):
    id_usuario: int = Field(gt=0)


class Asignacion(ModeloSalida):
    id_asignacion: int
    id_usuario: int
    usuario: str | None = None
    email: str | None = None
    asignado_por_nombre: str | None = None
    inicio: datetime
    fin: datetime | None = None
    motivo_fin: str | None = None


class ClaveDispositivo(ModeloSalida):
    id_vehiculo: int
    clave: str = Field(description="Se muestra UNA sola vez. Cópiala al firmware (X-Device-Key).")
    aviso: str = "Guárdala ahora: el servidor solo conserva su hash y no puede volver a mostrarla."


# ======================= comprador =======================
class MiUnidad(ModeloSalida):
    id_vehiculo: int
    numero_serie: str | None = None
    nombre: str
    id_modelo: int | None = None
    modelo_comercial: str | None = None
    estado_comercial: str
    soporte_vigente: bool


class SoporteSolicitud(ModeloBase):
    minutos: int = Field(default=60, ge=5, le=1440,
                         description="Tiempo que el administrador podrá operar tu unidad.")


class SoporteRespuesta(ModeloSalida):
    id_vehiculo: int
    expira_en: datetime


# ======================= invitados =======================
class UnidadExhibicion(ModeloSalida):
    id_vehiculo: int
    nombre: str
    id_modelo: int | None = None
    modelo_comercial: str | None = None
    descripcion: str | None = None
    imagen: str | None = None
    ocupada: bool
    segundos_para_liberar: int | None = None


class InvitadoIniciar(ModeloBase):
    id_vehiculo: int = Field(gt=0)


class SesionInvitado(ModeloSalida):
    token: str | None = Field(default=None, description="Solo al iniciar. Úsalo como Bearer.")
    id_sesion: int
    id_vehiculo: int
    expira_en: datetime
    segundos_restantes: int
    comandos_permitidos: list[Capacidad] = []


# ======================= auditoría y panel =======================
class RegistroAuditoria(ModeloSalida):
    id_auditoria: int
    fecha: datetime
    id_actor: int | None = None
    actor_email: str | None = None
    rol_actor: str
    accion: str
    recurso: str
    id_recurso: str | None = None
    resultado: str
    detalle: dict | list | str | None = None


class PaginaAuditoria(ModeloSalida):
    total: int
    elementos: list[RegistroAuditoria]


class Dashboard(ModeloSalida):
    modelos_activos: int
    unidades: int
    unidades_asignadas: int
    unidades_disponibles: int
    unidades_exhibicion: int
    unidades_inactivas: int
    clientes: int
    demos_fabrica: int
    demos_privadas: int
    invitados_activos: int
    movimientos_registrados: int
    clientes_websocket: int = 0
    demos_en_ejecucion: int = 0
