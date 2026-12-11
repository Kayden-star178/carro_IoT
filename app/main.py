"""Punto de entrada: API IoT del vehículo (FastAPI + Amazon RDS + WebSocket).

Local:  uvicorn app.main:app --reload --host 127.0.0.1 --port 8000  -> http://localhost:8000/docs
EC2:    servicio systemd (deploy/vehiculo-iot.service) detrás de Caddy (HTTPS/WSS).
        Usar UN solo worker: los clientes WebSocket y las DEMO viven en memoria del proceso.
"""

import asyncio
import logging
from contextlib import asynccontextmanager

import pymysql
from fastapi import FastAPI, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.core.config import Configuracion
from app.core.contenedor import Contenedor
from app.core.exceptions import ErrorAplicacion
from app.routers import admin, auth, clientes, comandos, demos, estado, historial, vehiculos, websocket

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
logger = logging.getLogger("vehiculo_iot")

DESCRIPCION = """
API del **vehículo IoT** sobre **Amazon RDS**, solo mediante Stored Procedures
(21 originales + 41 de la práctica 4.3).

* **GET** consulta, **POST** escribe, actualiza o ejecuta acciones.
* **Roles:** Administrador y Usuario inician sesión en `/auth/login` y envían
  `Authorization: Bearer ses_…`. Un Invitado obtiene `inv_…` en `/invitado/sesiones` (5 min).
  El ESP8266 usa `X-Device-Key`. Usa el botón **Authorize**.
* **Autorización por unidad:** cada Usuario solo ve y controla sus unidades; el Administrador
  opera unidades de clientes solo con su autorización de soporte; el Invitado solo la unidad que
  reservó y sin VELOCIDAD ni DEMO.
* `X-API-Key` (práctica 2.5) solo funciona con `MODO_LEGADO=1`.
* **Movimiento individual** → estado + historial (una transacción) → WebSocket.
* **DEMO** → N movimientos por WebSocket, actualiza estado, **sin historial**.
* WebSocket: `wss://<dominio>/ws/vehiculos/{id_vehiculo}` (local: `ws://localhost:8000/...`; ver README).
"""

ETIQUETAS = [
    {"name": "Vehículos", "description": "sp_crear_vehiculo · sp_obtener_vehiculos · sp_obtener_vehiculo · sp_actualizar_vehiculo · sp_eliminar_vehiculo"},
    {"name": "Comandos", "description": "Catálogo por vehículo: sp_crear_comando · sp_obtener_comandos_vehiculo · sp_actualizar_comando · sp_eliminar_comando"},
    {"name": "Estado y movimientos", "description": "sp_actualizar_estado · sp_obtener_estado · sp_registrar_historial"},
    {"name": "Historial", "description": "sp_obtener_historial (máximo 10 movimientos individuales)"},
    {"name": "DEMO", "description": "sp_crear_demo · sp_obtener_demos · sp_actualizar_demo · sp_eliminar_demo · ejecución por WebSocket"},
    {"name": "Movimientos DEMO", "description": "sp_agregar_movimiento_demo · sp_obtener_movimientos_demo · sp_actualizar_movimiento_demo · sp_eliminar_movimiento_demo"},
    {"name": "Sesión", "description": "Inicio y cierre de sesión, identidad y contraseña"},
    {"name": "Administración", "description": "Usuarios, modelos, capacidades, unidades, asignaciones, claves de dispositivo, bitácora y panel"},
    {"name": "Mis vehículos", "description": "Unidades del comprador y autorización de soporte"},
    {"name": "Invitado", "description": "Unidades en exhibición y sesiones de 5 minutos"},
    {"name": "Sistema", "description": "Salud del servicio y de la conexión a RDS"},
]


def _reiniciar_conexiones(contenedor) -> None:
    try:
        for v in contenedor.vehiculos.listar():
            estado = contenedor.estados.estado_actual(v.id_vehiculo)
            if estado and estado.conectado:
                contenedor.estados.actualizar_conexion(v.id_vehiculo, False)
    except Exception:
        logger.warning("No se pudieron reiniciar los estados de conexión", exc_info=True)


@asynccontextmanager
async def ciclo_de_vida(app: FastAPI):
    configuracion = Configuracion.desde_entorno()
    app.state.contenedor = Contenedor(configuracion)
    # Nadie está conectado al arrancar: cada ESP8266 se marca "conectado" al abrir su WebSocket.
    await asyncio.to_thread(_reiniciar_conexiones, app.state.contenedor)
    app.state.contenedor.vigilante.iniciar()
    if configuracion.modo_legado:
        logger.warning("MODO_LEGADO=1: se aceptan X-API-Key y lectura anónima (práctica 2.5). "
                       "Desactívalo cuando la app use inicio de sesión.")
    logger.info("API lista en %s — Swagger en %s/docs", configuracion.url_publica, configuracion.url_publica)
    yield
    await app.state.contenedor.vigilante.detener()
    await app.state.contenedor.ejecutor_demos.cancelar_todas()


app = FastAPI(
    title="API Vehículo IoT",
    description=DESCRIPCION,
    version="4.3.0",
    openapi_tags=ETIQUETAS,
    lifespan=ciclo_de_vida,
)


# ----------------------- CORS -----------------------
# Permite que la aplicación de Control publicada en GitHub Pages llame a la API desde el
# navegador. CORS NO es autenticación: las escrituras siguen exigiendo X-API-Key.
# La configuración se lee antes del arranque porque los middlewares se registran al importar.
_origenes_cors = Configuracion.origenes_cors_desde_entorno()
app.add_middleware(
    CORSMiddleware,
    allow_origins=list(_origenes_cors),
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type", "Authorization", "X-API-Key"],
    allow_credentials=False,
    max_age=600,
)


# ----------------------- manejo de errores -----------------------
def _error(status_code: int, codigo: str, mensaje: str) -> JSONResponse:
    return JSONResponse(status_code=status_code,
                        content={"error": codigo, "mensaje": mensaje, "status": status_code})


@app.exception_handler(ErrorAplicacion)
async def manejar_error_aplicacion(_: Request, exc: ErrorAplicacion):
    return _error(exc.status_code, exc.codigo, exc.mensaje)


@app.exception_handler(pymysql.err.IntegrityError)
async def manejar_integridad(_: Request, exc: pymysql.err.IntegrityError):
    codigo_mysql = exc.args[0] if exc.args else None
    mensajes = {
        1062: "Ya existe un registro con esos datos únicos (nombre, serie, correo, código u orden repetido).",
        1451: "El registro está en uso por otros datos (por ejemplo, un comando usado en una DEMO).",
        1452: "Se hace referencia a un registro que no existe.",
    }
    return _error(status.HTTP_409_CONFLICT, "conflicto_de_datos",
                  mensajes.get(codigo_mysql, "Los datos violan una restricción de la base de datos."))


@app.exception_handler(pymysql.err.DataError)
async def manejar_datos(_: Request, exc: pymysql.err.DataError):
    return _error(status.HTTP_422_UNPROCESSABLE_ENTITY, "dato_invalido",
                  "Un valor no es válido para la base de datos (longitud o rango).")


@app.exception_handler(pymysql.err.OperationalError)
@app.exception_handler(pymysql.err.InterfaceError)
async def manejar_bd_no_disponible(_: Request, exc: Exception):
    # No se exponen host, usuario ni detalles del driver.
    logger.error("Error de conexión con RDS: %s", type(exc).__name__)
    return _error(status.HTTP_503_SERVICE_UNAVAILABLE, "base_de_datos_no_disponible",
                  "No fue posible comunicarse con Amazon RDS. Intenta más tarde.")


@app.exception_handler(Exception)
async def manejar_inesperado(_: Request, exc: Exception):
    logger.exception("Error no controlado")
    return _error(status.HTTP_500_INTERNAL_SERVER_ERROR, "error_interno",
                  "Ocurrió un error interno. Revisa el registro del servidor.")


# ----------------------- rutas -----------------------
@app.get("/", tags=["Sistema"], summary="Información de la API")
def raiz(request: Request):
    contenedor = request.app.state.contenedor
    return {"api": "Vehículo IoT", "version": app.version,
            "docs": f"{contenedor.config.url_publica}/docs",
            "websocket": contenedor.url_websocket("{id_vehiculo}")}


@app.get("/salud", tags=["Sistema"], summary="Salud de la API y de RDS",
         responses={503: {"description": "RDS no disponible"}})
def salud(request: Request):
    request.app.state.contenedor.db.comprobar()
    return {"api": "ok", "rds": "ok"}


app.include_router(auth.router)
app.include_router(admin.router)
app.include_router(clientes.router_usuario)
app.include_router(clientes.router_invitado)
app.include_router(vehiculos.router)
app.include_router(comandos.router)
app.include_router(estado.router)
app.include_router(historial.router)
app.include_router(demos.router)
app.include_router(demos.router_movimientos)
app.include_router(websocket.router)


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("app.main:app", host="127.0.0.1", port=8000, reload=True)
