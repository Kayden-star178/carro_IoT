"""Panel de administración: requiere sesión de Administrador (Bearer ses_…)."""

import asyncio
from typing import Annotated, Literal

from fastapi import APIRouter, Path, Query

from app.models.administracion import (
    Asignacion,
    AsignarSolicitud,
    CapacidadGuardar,
    ClaveDispositivo,
    Dashboard,
    Modelo,
    ModeloActualizar,
    ModeloCrear,
    PaginaAuditoria,
    PaginaUnidades,
    PaginaUsuarios,
    PasswordRestablecer,
    Unidad,
    UnidadActualizar,
    UnidadRegistrar,
    Usuario,
    UsuarioActualizar,
    UsuarioCrear,
)
from app.models.comun import MensajeRespuesta, respuestas_error
from app.routers.dependencias import AdminSesionDep, ContenedorDep, IdVehiculo, sp

router = APIRouter(prefix="/admin", tags=["Administración"],
                   responses=respuestas_error(401, 403, 503))

IdUsuario = Annotated[int, Path(gt=0)]
IdModelo = Annotated[int, Path(gt=0)]
Limite = Annotated[int, Query(ge=1, le=100)]
Desde = Annotated[int, Query(ge=0)]
Buscar = Annotated[str | None, Query(max_length=60)]


# ============================ panel ============================
@router.get("/dashboard", response_model=Dashboard, summary="Indicadores",
            description="Conteos reales de RDS más clientes WebSocket y DEMO en ejecución." + sp("sp_dashboard"))
def dashboard(_: AdminSesionDep, c: ContenedorDep):
    datos = c.auditoria.dashboard()
    return Dashboard(**datos, clientes_websocket=c.ws.total(),
                     demos_en_ejecucion=c.ejecutor_demos.total_en_ejecucion())


@router.get("/auditoria", response_model=PaginaAuditoria, summary="Bitácora",
            description="Más reciente primero. Nunca contiene contraseñas, tokens ni claves."
                        + sp("sp_listar_auditoria"))
def auditoria(_: AdminSesionDep, c: ContenedorDep, accion: Annotated[str | None, Query(max_length=40)] = None,
              recurso: Annotated[str | None, Query(max_length=30)] = None,
              id_actor: Annotated[int | None, Query(gt=0)] = None, limite: Limite = 50, desde: Desde = 0):
    total, filas = c.auditoria.listar(accion, recurso, id_actor, limite, desde)
    return PaginaAuditoria(total=total, elementos=filas)


# ============================ usuarios ============================
@router.get("/usuarios", response_model=PaginaUsuarios, summary="Listar cuentas" + "",
            description=sp("sp_listar_usuarios"))
def listar_usuarios(_: AdminSesionDep, c: ContenedorDep,
                    rol: Literal["ADMIN", "USUARIO"] | None = None, buscar: Buscar = None,
                    limite: Limite = 50, desde: Desde = 0):
    total, filas = c.admin.listar_usuarios(rol, buscar, limite, desde)
    return PaginaUsuarios(total=total, elementos=filas)


@router.post("/usuarios", response_model=Usuario, status_code=201, summary="Crear cuenta",
             description="La contraseña se guarda con Argon2id." + sp("sp_crear_usuario"),
             responses=respuestas_error(409, 422))
def crear_usuario(datos: UsuarioCrear, actor: AdminSesionDep, c: ContenedorDep):
    return c.admin.crear_usuario(actor, datos)


@router.get("/usuarios/{id_usuario}", response_model=Usuario, summary="Consultar cuenta",
            description=sp("sp_obtener_usuario"), responses=respuestas_error(404))
def obtener_usuario(id_usuario: IdUsuario, _: AdminSesionDep, c: ContenedorDep):
    return c.admin.obtener_usuario(id_usuario)


@router.post("/usuarios/{id_usuario}/actualizar", response_model=Usuario, summary="Editar cuenta",
             description="Cambiar el rol o desactivar cierra sus sesiones y sus WebSocket. "
                         "No puedes quitarte el rol ni desactivarte." + sp("sp_actualizar_usuario"),
             responses=respuestas_error(404, 422))
async def actualizar_usuario(id_usuario: IdUsuario, cambios: UsuarioActualizar,
                             actor: AdminSesionDep, c: ContenedorDep):
    fila = await asyncio.to_thread(c.admin.actualizar_usuario, actor, id_usuario, cambios)
    await c.vigilante.revalidar_conexiones()
    return fila


@router.post("/usuarios/{id_usuario}/password", response_model=MensajeRespuesta,
             summary="Restablecer contraseña", description="Cierra todas las sesiones de esa cuenta."
             + sp("sp_actualizar_password", "sp_revocar_sesiones_usuario"), responses=respuestas_error(404))
async def restablecer_password(id_usuario: IdUsuario, datos: PasswordRestablecer,
                               actor: AdminSesionDep, c: ContenedorDep):
    await asyncio.to_thread(c.admin.restablecer_password, actor, id_usuario, datos.password)
    await c.vigilante.revalidar_conexiones()
    return MensajeRespuesta(mensaje="Contraseña restablecida; sus sesiones se cerraron.")


# ============================ modelos ============================
@router.get("/modelos", response_model=list[Modelo], summary="Modelos comerciales",
            description=sp("sp_listar_modelos"))
def listar_modelos(_: AdminSesionDep, c: ContenedorDep, solo_activos: bool = False):
    return c.admin.listar_modelos(solo_activos)


@router.post("/modelos", response_model=Modelo, status_code=201, summary="Crear modelo",
             description="Ej.: «Vehículo Batman IoT». Después agrega sus capacidades."
                         + sp("sp_crear_modelo"), responses=respuestas_error(409, 422))
def crear_modelo(datos: ModeloCrear, actor: AdminSesionDep, c: ContenedorDep):
    return c.admin.crear_modelo(actor, datos)


@router.get("/modelos/{id_modelo}", response_model=Modelo, summary="Modelo con capacidades",
            description=sp("sp_obtener_modelo", "sp_obtener_capacidades"), responses=respuestas_error(404))
def obtener_modelo(id_modelo: IdModelo, _: AdminSesionDep, c: ContenedorDep):
    return c.admin.obtener_modelo(id_modelo)


@router.post("/modelos/{id_modelo}/actualizar", response_model=Modelo, summary="Editar modelo",
             description=sp("sp_actualizar_modelo"), responses=respuestas_error(404, 409, 422))
def actualizar_modelo(id_modelo: IdModelo, cambios: ModeloActualizar, actor: AdminSesionDep,
                      c: ContenedorDep):
    return c.admin.actualizar_modelo(actor, id_modelo, cambios)


@router.post("/modelos/{id_modelo}/capacidades", response_model=Modelo, summary="Agregar o editar capacidad",
             description="Plantilla para unidades FUTURAS: las unidades ya registradas conservan su "
                         "catálogo. `permitido_invitado=false` la oculta a invitados (p. ej. VELOCIDAD)."
                         + sp("sp_guardar_capacidad"), responses=respuestas_error(404, 422))
def guardar_capacidad(id_modelo: IdModelo, datos: CapacidadGuardar, actor: AdminSesionDep,
                      c: ContenedorDep):
    return c.admin.guardar_capacidad(actor, id_modelo, datos)


@router.post("/modelos/{id_modelo}/capacidades/{codigo}/eliminar", response_model=Modelo,
             summary="Quitar capacidad", description=sp("sp_eliminar_capacidad"),
             responses=respuestas_error(404))
def eliminar_capacidad(id_modelo: IdModelo, codigo: Annotated[int, Path(ge=0, le=65535)],
                       actor: AdminSesionDep, c: ContenedorDep):
    return c.admin.eliminar_capacidad(actor, id_modelo, codigo)


# ============================ unidades ============================
@router.get("/unidades", response_model=PaginaUnidades, summary="Unidades físicas",
            description="No incluye unidades dadas de baja." + sp("sp_listar_unidades"))
def listar_unidades(_: AdminSesionDep, c: ContenedorDep,
                    estado: Literal["DISPONIBLE", "ASIGNADO", "EXHIBICION", "INACTIVO"] | None = None,
                    id_modelo: Annotated[int | None, Query(gt=0)] = None,
                    id_propietario: Annotated[int | None, Query(gt=0)] = None,
                    buscar: Buscar = None, limite: Limite = 50, desde: Desde = 0):
    total, filas = c.admin.listar_unidades(estado, id_modelo, id_propietario, buscar, limite, desde)
    return PaginaUnidades(total=total, elementos=filas)


@router.post("/unidades", response_model=Unidad, status_code=201, summary="Registrar unidad",
             description="Copia las capacidades del modelo al catálogo de comandos de la unidad."
                         + sp("sp_registrar_unidad"), responses=respuestas_error(404, 409, 422))
def registrar_unidad(datos: UnidadRegistrar, actor: AdminSesionDep, c: ContenedorDep):
    return c.admin.registrar_unidad(actor, datos)


@router.get("/unidades/{id_vehiculo}", response_model=Unidad, summary="Consultar unidad",
            description=sp("sp_obtener_unidad"), responses=respuestas_error(404))
def obtener_unidad(id_vehiculo: IdVehiculo, _: AdminSesionDep, c: ContenedorDep):
    return c.admin.obtener_unidad(id_vehiculo)


@router.post("/unidades/{id_vehiculo}/actualizar", response_model=Unidad, summary="Editar unidad",
             description="Para asignar usa /asignar. Sacarla de EXHIBICION termina la sesión de invitado."
                         + sp("sp_actualizar_unidad"), responses=respuestas_error(404, 409, 422))
async def actualizar_unidad(id_vehiculo: IdVehiculo, cambios: UnidadActualizar, actor: AdminSesionDep,
                            c: ContenedorDep):
    fila = await asyncio.to_thread(c.admin.actualizar_unidad, actor, id_vehiculo, cambios)
    await c.vigilante.revalidar_conexiones(id_vehiculo)
    return fila


@router.post("/unidades/{id_vehiculo}/baja", response_model=Unidad, summary="Baja lógica",
             description="Conserva historial, comandos y DEMO. Deja la unidad en DETENER y cierra "
                         "sus WebSocket." + sp("sp_baja_unidad"), responses=respuestas_error(404, 409))
async def baja_unidad(id_vehiculo: IdVehiculo, actor: AdminSesionDep, c: ContenedorDep):
    if c.ejecutor_demos.en_ejecucion(id_vehiculo):
        await c.ejecutor_demos.cancelar(id_vehiculo)
    fila = await asyncio.to_thread(c.admin.baja_unidad, actor, id_vehiculo)
    await c.vigilante.detener_unidad(id_vehiculo, "baja_de_unidad")
    await c.vigilante.revalidar_conexiones(id_vehiculo)
    return fila


@router.post("/unidades/{id_vehiculo}/asignar", response_model=Unidad, summary="Asignar a un cliente",
             description="Reasignar cierra la asignación anterior y su soporte; el dueño anterior "
                         "pierde el acceso de inmediato." + sp("sp_asignar_unidad"),
             responses=respuestas_error(404, 409, 422))
async def asignar(id_vehiculo: IdVehiculo, datos: AsignarSolicitud, actor: AdminSesionDep,
                  c: ContenedorDep):
    fila = await asyncio.to_thread(c.admin.asignar, actor, id_vehiculo, datos.id_usuario)
    await c.vigilante.revalidar_conexiones(id_vehiculo)
    return fila


@router.post("/unidades/{id_vehiculo}/liberar", response_model=Unidad, summary="Liberar asignación",
             description="La unidad vuelve a DISPONIBLE." + sp("sp_liberar_unidad"),
             responses=respuestas_error(404, 409))
async def liberar(id_vehiculo: IdVehiculo, actor: AdminSesionDep, c: ContenedorDep):
    fila = await asyncio.to_thread(c.admin.liberar, actor, id_vehiculo)
    await c.vigilante.revalidar_conexiones(id_vehiculo)
    return fila


@router.get("/unidades/{id_vehiculo}/asignaciones", response_model=list[Asignacion],
            summary="Historial de propietarios", description=sp("sp_listar_asignaciones"),
            responses=respuestas_error(404))
def asignaciones(id_vehiculo: IdVehiculo, _: AdminSesionDep, c: ContenedorDep):
    return c.admin.asignaciones(id_vehiculo)


@router.post("/unidades/{id_vehiculo}/clave-dispositivo", response_model=ClaveDispositivo,
             summary="Generar clave del ESP8266",
             description="Genera una clave NUEVA para el firmware (`X-Device-Key`). La anterior deja "
                         "de funcionar. Se muestra una sola vez; en RDS solo queda su hash."
                         + sp("sp_guardar_clave_dispositivo"), responses=respuestas_error(404))
async def clave_dispositivo(id_vehiculo: IdVehiculo, actor: AdminSesionDep, c: ContenedorDep):
    clave = await asyncio.to_thread(c.admin.generar_clave_dispositivo, actor, id_vehiculo)
    await c.vigilante.revalidar_conexiones(id_vehiculo)
    return ClaveDispositivo(id_vehiculo=id_vehiculo, clave=clave)
