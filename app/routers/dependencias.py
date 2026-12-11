from typing import Annotated

from fastapi import Depends, Path, Request, Security
from fastapi.security import HTTPAuthorizationCredentials

from app.core.contenedor import Contenedor
from app.core.exceptions import NoAutenticado, Prohibido
from app.core.security import (
    Accion,
    Actor,
    TipoActor,
    esquema_api_key,
    esquema_bearer,
    esquema_dispositivo,
)


def obtener_contenedor(request: Request) -> Contenedor:
    return request.app.state.contenedor


ContenedorDep = Annotated[Contenedor, Depends(obtener_contenedor)]
IdVehiculo = Annotated[int, Path(gt=0, description="Identificador del vehículo", examples=[1])]
IdComando = Annotated[int, Path(gt=0, description="Identificador del comando")]
IdDemo = Annotated[int, Path(gt=0, description="Identificador de la DEMO")]
IdMovimiento = Annotated[int, Path(gt=0, description="Identificador del movimiento de la DEMO")]


def sp(*nombres: str) -> str:
    """Línea de documentación con los Stored Procedures que intervienen."""
    return "\n\n**Stored Procedures:** " + " · ".join(f"`{n}`" for n in nombres)


def ip_cliente(request: Request) -> str:
    # Detrás de Caddy, uvicorn ya reemplaza la IP con X-Forwarded-For (proxy en 127.0.0.1).
    return request.client.host if request.client else "desconocida"


# ---------------------------- identidad ----------------------------
def obtener_actor(
    c: ContenedorDep,
    bearer: Annotated[HTTPAuthorizationCredentials | None, Security(esquema_bearer)] = None,
    api_key: Annotated[str | None, Security(esquema_api_key)] = None,
    clave_dispositivo: Annotated[str | None, Security(esquema_dispositivo)] = None,
) -> Actor | None:
    """Sesión (Bearer), clave de dispositivo o X-API-Key (legado). None si no hay credenciales."""
    return c.auth.resolver(bearer.credentials if bearer else None, api_key, clave_dispositivo)


ActorOpcional = Annotated[Actor | None, Depends(obtener_actor)]


def _actor_requerido(actor: ActorOpcional) -> Actor:
    if actor is None:
        raise NoAutenticado("Inicia sesión para continuar.")
    return actor


ActorDep = Annotated[Actor, Depends(_actor_requerido)]


def _admin(actor: ActorDep) -> Actor:
    """Administrador con sesión. Con MODO_LEGADO también la X-API-Key de administrador."""
    if actor.tipo not in (TipoActor.ADMIN, TipoActor.LEGADO_ADMIN):
        raise Prohibido("Solo un Administrador puede hacer esto.")
    return actor


def _admin_con_sesion(actor: ActorDep) -> Actor:
    """Panel de administración: exige identidad real (la bitácora registra quién fue)."""
    if actor.tipo is not TipoActor.ADMIN:
        raise Prohibido("Inicia sesión con una cuenta de Administrador.")
    return actor


def _usuario(actor: ActorDep) -> Actor:
    if actor.tipo is not TipoActor.USUARIO:
        raise Prohibido("Esta sección es para cuentas de Usuario (compradores).")
    return actor


def _con_sesion(actor: ActorDep) -> Actor:
    if actor.tipo not in (TipoActor.ADMIN, TipoActor.USUARIO):
        raise Prohibido("Necesitas iniciar sesión con tu cuenta.")
    return actor


def _invitado(actor: ActorDep) -> Actor:
    if actor.tipo is not TipoActor.INVITADO:
        raise NoAutenticado("Necesitas una sesión de invitado vigente.")
    return actor


AdminDep = Annotated[Actor, Depends(_admin)]
AdminSesionDep = Annotated[Actor, Depends(_admin_con_sesion)]
UsuarioDep = Annotated[Actor, Depends(_usuario)]
ConSesionDep = Annotated[Actor, Depends(_con_sesion)]
InvitadoDep = Annotated[Actor, Depends(_invitado)]


def acceso(accion: Accion):
    """Dependencia por ruta: autoriza al actor sobre la unidad {id_vehiculo} del path."""

    def _dep(id_vehiculo: IdVehiculo, c: ContenedorDep, actor: ActorOpcional) -> Actor | None:
        c.acceso.autorizar(actor, id_vehiculo, accion)
        return actor

    return Depends(_dep)


def acceso_actor(accion: Accion):
    """Igual que acceso(), pero devuelve el actor como Annotated para usarlo en la función."""
    return Annotated[Actor | None, acceso(accion)]
