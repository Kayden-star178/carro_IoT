"""Rutas del comprador (Usuario) y del visitante (Invitado)."""

import asyncio

from fastapi import APIRouter, Request

from app.models.administracion import (
    InvitadoIniciar,
    MiUnidad,
    SesionInvitado,
    SoporteRespuesta,
    SoporteSolicitud,
    UnidadExhibicion,
)
from app.models.comun import MensajeRespuesta, respuestas_error
from app.routers.dependencias import ContenedorDep, IdVehiculo, InvitadoDep, UsuarioDep, ip_cliente, sp
from app.websocket.eventos import FabricaEventos, TipoEvento

router_usuario = APIRouter(prefix="/mis-vehiculos", tags=["Mis vehículos"],
                           responses=respuestas_error(401, 403, 503))
router_invitado = APIRouter(tags=["Invitado"])


# ============================ comprador ============================
@router_usuario.get("", response_model=list[MiUnidad], summary="Mis unidades asignadas",
                    description=sp("sp_listar_unidades_usuario"))
def mis_vehiculos(actor: UsuarioDep, c: ContenedorDep):
    return c.admin.mis_unidades(actor)


@router_usuario.post("/{id_vehiculo}/soporte", response_model=SoporteRespuesta,
                     summary="Autorizar soporte técnico",
                     description="Permite que un Administrador vea y opere tu unidad durante los "
                                 "minutos indicados. Puedes revocarlo cuando quieras."
                                 + sp("sp_otorgar_soporte"), responses=respuestas_error(404, 422))
def otorgar_soporte(id_vehiculo: IdVehiculo, datos: SoporteSolicitud, actor: UsuarioDep, c: ContenedorDep):
    return c.admin.otorgar_soporte(actor, id_vehiculo, datos.minutos)


@router_usuario.post("/{id_vehiculo}/soporte/revocar", response_model=MensajeRespuesta,
                     summary="Revocar soporte técnico",
                     description="El Administrador pierde el acceso de inmediato (también su WebSocket)."
                                 + sp("sp_revocar_soporte"), responses=respuestas_error(404))
async def revocar_soporte(id_vehiculo: IdVehiculo, actor: UsuarioDep, c: ContenedorDep):
    await asyncio.to_thread(c.admin.revocar_soporte, actor, id_vehiculo)
    await c.vigilante.revalidar_conexiones(id_vehiculo)
    return MensajeRespuesta(mensaje="Autorización de soporte revocada.")


# ============================ invitado ============================
@router_invitado.get("/exhibicion", response_model=list[UnidadExhibicion],
                     summary="Unidades en exhibición (público)",
                     description="No requiere sesión. No expone datos de compradores."
                                 + sp("sp_listar_exhibicion"), responses=respuestas_error(503))
def exhibicion(c: ContenedorDep):
    return c.invitados.exhibicion()


@router_invitado.post("/invitado/sesiones", response_model=SesionInvitado, status_code=201,
                      summary="Probar una unidad como invitado (5 min)",
                      description="Reserva EXCLUSIVA: si otro invitado la usa, 409. Devuelve un token "
                                  "`inv_…` (Bearer) y los comandos permitidos (sin VELOCIDAD ni DEMO). "
                                  "Al vencer, el servidor envía DETENER y cierra el WebSocket."
                                  + sp("sp_contexto_acceso_unidad", "sp_iniciar_sesion_invitado"),
                      responses=respuestas_error(404, 409, 422, 503) | {429: {"description": "Límite por IP"}})
async def iniciar_invitado(datos: InvitadoIniciar, request: Request, c: ContenedorDep):
    sesion = await asyncio.to_thread(c.invitados.iniciar, datos.id_vehiculo, ip_cliente(request),
                                     c.ejecutor_demos.en_ejecucion(datos.id_vehiculo))
    await c.ws.publicar(datos.id_vehiculo, FabricaEventos.crear(
        TipoEvento.SESION_INVITADO, datos.id_vehiculo, activa=True, expira_en=sesion["expira_en"]))
    return sesion


@router_invitado.get("/invitado/sesion", response_model=SesionInvitado, summary="Mi sesión de invitado",
                     description="Segundos restantes y comandos permitidos." + sp("sp_obtener_sesion_invitado"),
                     responses=respuestas_error(401, 404))
def mi_sesion(actor: InvitadoDep, c: ContenedorDep):
    return c.invitados.obtener(actor)


@router_invitado.post("/invitado/sesion/finalizar", response_model=MensajeRespuesta,
                      summary="Terminar mi sesión de invitado",
                      description="Libera la unidad y la deja en DETENER." + sp("sp_finalizar_sesion_invitado"),
                      responses=respuestas_error(401))
async def finalizar_invitado(actor: InvitadoDep, c: ContenedorDep):
    await c.vigilante.terminar_invitado(actor.id_sesion, actor.id_vehiculo, "CERRADA", actor)
    return MensajeRespuesta(mensaje="Sesión de invitado terminada. ¡Gracias por probarla!")
