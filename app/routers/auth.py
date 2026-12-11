from fastapi import APIRouter, Request

from app.core.security import Accion, TipoActor
from app.models.administracion import (
    CambioPassword,
    LoginRespuesta,
    LoginSolicitud,
    TicketWebSocket,
    UsuarioPublico,
    Yo,
)
from app.models.comun import MensajeRespuesta, respuestas_error
from app.routers.dependencias import (
    ActorDep,
    ConSesionDep,
    ContenedorDep,
    IdVehiculo,
    acceso_actor,
    ip_cliente,
    sp,
)
from app.services.vigilante import TicketsWebSocket

router = APIRouter(tags=["Sesión"])


@router.post("/auth/login", response_model=LoginRespuesta, summary="Iniciar sesión",
             description="Administrador o Usuario. Devuelve un token `ses_…` (Bearer) válido por "
                         "`SESION_HORAS`. 5 intentos fallidos por correo en 10 minutos → 429. "
                         "El mensaje de error no revela si el correo existe."
                         + sp("sp_obtener_usuario_por_email", "sp_crear_sesion", "sp_registrar_auditoria"),
             responses=respuestas_error(401, 422, 503) | {429: {"description": "Demasiados intentos"}})
def login(datos: LoginSolicitud, request: Request, c: ContenedorDep):
    token, sesion, usuario = c.auth.login(datos.email, datos.password, ip_cliente(request))
    return LoginRespuesta(token=token, expira_en=sesion["expira_en"],
                          usuario=UsuarioPublico.model_validate(usuario))


@router.post("/auth/logout", response_model=MensajeRespuesta, summary="Cerrar sesión",
             description="Revoca el token actual en RDS." + sp("sp_revocar_sesion"),
             responses=respuestas_error(401, 403))
def logout(actor: ConSesionDep, c: ContenedorDep):
    c.auth.logout(actor)
    return MensajeRespuesta(mensaje="Sesión cerrada.")


@router.get("/auth/yo", response_model=Yo, summary="¿Quién soy?",
            description="Identidad y rol de la credencial enviada.", responses=respuestas_error(401))
def yo(actor: ActorDep):
    usuario = None
    if actor.tipo in (TipoActor.ADMIN, TipoActor.USUARIO):
        usuario = UsuarioPublico(id_usuario=actor.id_usuario, email=actor.email,
                                 nombre=actor.nombre or "", rol=actor.tipo.value)
    return Yo(tipo=actor.tipo.value, usuario=usuario, id_vehiculo=actor.id_vehiculo,
              expira_en=actor.expira_en)


@router.post("/auth/password", response_model=MensajeRespuesta, summary="Cambiar mi contraseña",
             description="Exige la contraseña actual. Cierra TODAS tus sesiones: vuelve a iniciar sesión."
                         + sp("sp_obtener_usuario_por_email", "sp_actualizar_password",
                              "sp_revocar_sesiones_usuario"),
             responses=respuestas_error(401, 403, 422))
def cambiar_password(datos: CambioPassword, actor: ConSesionDep, c: ContenedorDep):
    c.auth.cambiar_password(actor, datos.password_actual, datos.password_nueva)
    return MensajeRespuesta(mensaje="Contraseña actualizada. Inicia sesión de nuevo.")


@router.post("/vehiculos/{id_vehiculo}/ws-ticket", response_model=TicketWebSocket,
             tags=["Estado y movimientos"], summary="Ticket para abrir el WebSocket",
             description="El navegador no puede enviar `Authorization` al abrir un WebSocket. "
                         "Pide aquí un ticket de **un solo uso** (30 s) y conéctate a "
                         "`wss://…/ws/vehiculos/{id}?ticket=…`. Requiere permiso para ver la unidad.",
             responses=respuestas_error(401, 403, 404))
def ticket_websocket(id_vehiculo: IdVehiculo, c: ContenedorDep, actor: acceso_actor(Accion.VER)):
    if actor is None:  # lectura anónima de la práctica 2.5: no necesita ticket
        return TicketWebSocket(ticket="", expira_en_segundos=0, websocket=c.url_websocket(id_vehiculo))
    ticket = c.tickets_ws.emitir(actor, id_vehiculo)
    return TicketWebSocket(ticket=ticket, expira_en_segundos=TicketsWebSocket.VIGENCIA_S,
                           websocket=f"{c.url_websocket(id_vehiculo)}?ticket={ticket}")
