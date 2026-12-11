# API Vehículo IoT — Práctica 2.5 (entorno Dev)

API local en **Python + FastAPI**, organizada con **programación orientada a objetos**, que
opera el esquema `vehiculo_iot` alojado en **Amazon RDS** exclusivamente mediante sus
**21 Stored Procedures**. Incluye servicios **GET/POST**, monitoreo y ejecución de **DEMO por
WebSocket**, y documentación en **Swagger UI**.

- API: `http://localhost:8000`
- Swagger UI: `http://localhost:8000/docs`
- WebSocket: `ws://localhost:8000/ws/vehiculos/{id_vehiculo}`

> Solo se ejecuta en localhost. El despliegue público (EC2, dominio, HTTPS/WSS) corresponde a la práctica 2.6.

---

## Reglas de negocio implementadas

| Flujo | Qué hace | Historial |
|---|---|---|
| **Movimiento individual** | `POST /vehiculos/{id}/movimientos` → valida vehículo activo y comando activo **del mismo vehículo** → `sp_actualizar_estado` + `sp_registrar_historial` en **una transacción** → COMMIT → evento WebSocket | ✅ Sí |
| **DEMO** | `POST /vehiculos/{id}/demos/{id_demo}/iniciar` → `sp_obtener_movimientos_demo` → N eventos WebSocket ordenados y temporizados → `sp_actualizar_estado` en cada movimiento | ❌ **Nunca** |

- `GET /vehiculos/{id}/historial` devuelve **como máximo 10** movimientos individuales, del más reciente al más antiguo. El historial completo se conserva en RDS.
- El campo `conectado` **no** se supone verdadero por recibir una petición HTTP: se conserva el valor registrado y solo cambia con `POST /vehiculos/{id}/estado/conexion`.
- Solo puede haber **una DEMO por vehículo** a la vez (409). Mientras corre, los movimientos individuales se rechazan (409).
- La DEMO puede **cancelarse** en cualquier momento; la espera en curso se interrumpe de inmediato.
- Al terminar, cancelarse o fallar, la DEMO emite `detener` y, si existe un comando llamado `DETENER` en el catálogo, lo deja como último estado (finalización segura).
- Enviar un mensaje no equivale a ejecución física confirmada: la confirmación del ESP8266/ESP32 se integrará en una práctica posterior.

---

## Arquitectura

```
app/
├── main.py                     # FastAPI, Swagger, manejo de errores, registro de routers
├── core/
│   ├── config.py               # Configuracion: variables de entorno (.env)
│   ├── database.py             # BaseDatos + SesionBD: conexión RDS, transacciones, CALL con parámetros enlazados
│   ├── security.py             # AutorizadorApiKey: X-API-Key, roles operador/admin
│   ├── exceptions.py           # Excepciones de negocio → códigos HTTP
│   └── contenedor.py           # Crea y conecta todas las clases (inyección de dependencias)
├── repositories/               # Acceso a datos: 1 método = 1 Stored Procedure
│   ├── vehiculo_repository.py
│   ├── comando_repository.py
│   ├── estado_repository.py
│   ├── historial_repository.py
│   └── demo_repository.py      # DemoRepository + MovimientoDemoRepository
├── services/                   # Reglas de negocio
│   ├── validador.py            # Existencia y pertenencia (vehículo, comando, DEMO, movimiento)
│   ├── vehiculo_service.py
│   ├── comando_service.py
│   ├── estado_service.py       # Movimiento individual (transacción) y estado
│   ├── historial_service.py    # Límite de 10
│   ├── demo_service.py         # CRUD de DEMO y movimientos, preparación
│   └── demo_executor.py        # Ejecución asíncrona, concurrencia y cancelación
├── websocket/
│   ├── websocket_manager.py    # Clientes agrupados por vehículo
│   └── eventos.py              # Formato de los mensajes JSON
├── models/                     # Modelos Pydantic de entrada/salida con validaciones
└── routers/                    # Endpoints HTTP y WebSocket (sin lógica de persistencia)
```

Capas: **router → service → repository → Stored Procedure → Amazon RDS**.
Los accesos a RDS dentro de rutas asíncronas se ejecutan con `asyncio.to_thread` para no
bloquear el event loop ni las conexiones WebSocket.

---

## Instalación y ejecución local (Windows / PowerShell)

```powershell
cd websocket_iot
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
copy .env.example .env      # edita .env con tu endpoint de RDS y tus claves
uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

Abre `http://localhost:8000/docs`, pulsa **Authorize** y escribe tu `API_KEY_OPERADOR`
(o `API_KEY_ADMIN` para eliminar).

Comprobación rápida: `GET http://localhost:8000/salud` → `{"api":"ok","rds":"ok"}`.

### Amazon RDS

- Reutiliza la instancia y la base `vehiculo_iot` de la práctica 2.4.
- Security Group: regla de entrada **MySQL/Aurora TCP 3306** con origen **My IP**.
- Usuario con privilegios mínimos (la API solo ejecuta procedimientos):

```sql
CREATE USER 'api_iot'@'%' IDENTIFIED BY 'una_contrasena_segura';
GRANT EXECUTE ON vehiculo_iot.* TO 'api_iot'@'%';
FLUSH PRIVILEGES;
```

> Los procedimientos se ejecutan con los permisos de su DEFINER, por eso `EXECUTE` basta.

### Variables de entorno

Ver `.env.example`. El archivo `.env` está en `.gitignore` y **no** debe publicarse.

| Variable | Uso |
|---|---|
| `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` | Conexión a RDS |
| `DB_SSL_CA` | (Opcional) certificado de AWS para TLS |
| `API_KEY_OPERADOR` | Crear, actualizar, movimientos, iniciar/cancelar DEMO |
| `API_KEY_ADMIN` | Todo lo anterior + eliminar |

---

## Endpoints HTTP y Stored Procedures

GET consulta; POST escribe, actualiza, elimina o ejecuta acciones.
🔑 = requiere `X-API-Key` de operador · 🛡️ = requiere clave de admin.

| Método | Ruta | Stored Procedures |
|---|---|---|
| GET | `/vehiculos` | `sp_obtener_vehiculos` |
| GET | `/vehiculos/{id}` | `sp_obtener_vehiculo` |
| GET | `/vehiculos/{id}/resumen` | `sp_obtener_vehiculo`, `sp_obtener_comandos_vehiculo`, `sp_obtener_estado`, `sp_obtener_demos` |
| POST 🔑 | `/vehiculos` | `sp_crear_vehiculo` |
| POST 🔑 | `/vehiculos/{id}/actualizar` | `sp_actualizar_vehiculo` |
| POST 🛡️ | `/vehiculos/{id}/eliminar` | `sp_eliminar_vehiculo` |
| GET | `/vehiculos/{id}/comandos` | `sp_obtener_comandos_vehiculo` |
| POST 🔑 | `/vehiculos/{id}/comandos` | `sp_crear_comando` |
| POST 🔑 | `/vehiculos/{id}/comandos/{id_comando}/actualizar` | `sp_actualizar_comando` |
| POST 🛡️ | `/vehiculos/{id}/comandos/{id_comando}/eliminar` | `sp_eliminar_comando` |
| GET | `/vehiculos/{id}/estado` | `sp_obtener_estado` |
| POST 🔑 | `/vehiculos/{id}/movimientos` | `sp_actualizar_estado` + `sp_registrar_historial` (transacción) |
| POST 🔑 | `/vehiculos/{id}/estado/conexion` | `sp_actualizar_estado` |
| GET | `/vehiculos/{id}/historial` | `sp_obtener_historial` (máx. 10) |
| GET | `/vehiculos/{id}/demos` | `sp_obtener_demos` |
| GET | `/vehiculos/{id}/demos/ejecucion` | — (estado en memoria) |
| POST 🔑 | `/vehiculos/{id}/demos` | `sp_crear_demo` |
| POST 🔑 | `/vehiculos/{id}/demos/{id_demo}/actualizar` | `sp_actualizar_demo` |
| POST 🛡️ | `/vehiculos/{id}/demos/{id_demo}/eliminar` | `sp_eliminar_demo` |
| POST 🔑 | `/vehiculos/{id}/demos/{id_demo}/iniciar` | `sp_obtener_movimientos_demo`, `sp_actualizar_estado` |
| POST 🔑 | `/vehiculos/{id}/demos/cancelar` | `sp_actualizar_estado` |
| GET | `/vehiculos/{id}/demos/{id_demo}/movimientos` | `sp_obtener_movimientos_demo` |
| POST 🔑 | `/vehiculos/{id}/demos/{id_demo}/movimientos` | `sp_agregar_movimiento_demo` |
| POST 🔑 | `/vehiculos/{id}/demos/{id_demo}/movimientos/{id_mov}/actualizar` | `sp_actualizar_movimiento_demo` |
| POST 🛡️ | `/vehiculos/{id}/demos/{id_demo}/movimientos/{id_mov}/eliminar` | `sp_eliminar_movimiento_demo` |

### Códigos de respuesta

| Código | Cuándo |
|---|---|
| 200 | Consulta, actualización, eliminación o cancelación correcta |
| 201 | Recurso creado o movimiento individual registrado |
| 202 | DEMO aceptada; se ejecuta en segundo plano |
| 400 | Solicitud inválida |
| 401 | Falta `X-API-Key` |
| 403 | API key inválida o sin rol suficiente |
| 404 | Vehículo, comando, DEMO o movimiento inexistente |
| 409 | DEMO ya en ejecución, recurso inactivo, nombre/código/orden duplicado, registro en uso |
| 422 | Datos inválidos o comando que no pertenece al vehículo |
| 500 | Error interno (sin exponer detalles) |
| 503 | Amazon RDS no disponible |

Formato de error:

```json
{ "error": "no_encontrado", "mensaje": "El vehículo 99 no existe.", "status": 404 }
```

---

## WebSocket

Swagger UI no documenta WebSocket de forma nativa; este es su contrato.

**URL:** `ws://localhost:8000/ws/vehiculos/{id_vehiculo}`

- Al conectar se consulta RDS y se envía `estado_actual`.
- Cada cliente recibe **solo** eventos del vehículo que monitorea.
- Admite varios clientes por vehículo. Un cliente que se cae se retira sin afectar a los demás.
- Si el vehículo no existe: mensaje `error` y cierre con código **4404**. Si RDS no responde: cierre **4503**.

**Mensajes que acepta del cliente:** `ping` (o `{"accion":"ping"}`) → `pong`;
`{"accion":"estado"}` → `estado_actual`. Los movimientos se envían por HTTP POST, no por WebSocket.

### Formato común

```json
{
  "tipo": "demo_movimiento",
  "id_vehiculo": 1,
  "comando": "AVANZAR",
  "codigo": 1,
  "marca_temporal": "2026-12-10T23:41:07.512+00:00",
  "datos": { }
}
```

### Eventos

| `tipo` | Cuándo | Contenido de `datos` |
|---|---|---|
| `estado_actual` | Al conectar o al pedir `{"accion":"estado"}` | `registrado`, `conectado`, `fecha_actualizacion`, `demo` |
| `movimiento_individual` | Tras el COMMIT de `POST /movimientos` | `id_comando`, `origen` |
| `conexion_actualizada` | `POST /estado/conexion` | `conectado` |
| `demo_inicio` | Inicio de la DEMO | `id_demo`, `nombre`, `total_movimientos`, `duracion_estimada_ms` |
| `demo_movimiento` | Uno por cada uno de los N movimientos | `id_demo`, `indice`, `total`, `orden`, `duracion_ms`, `pausa_ms` |
| `demo_fin` | Terminó normalmente | `id_demo`, `nombre`, `movimientos_emitidos` |
| `demo_cancelada` | Cancelada por `POST /demos/cancelar` o apagado del servidor | `id_demo`, `movimientos_emitidos`, `total` |
| `demo_error` | Falla de datos, RDS o envío | `id_demo`, `mensaje`, `movimiento` |
| `detener` | Siempre al final de una DEMO (fin, cancelación o error) | `id_demo`, `motivo` |
| `error` | Vehículo inexistente, acción no reconocida | `mensaje` |
| `pong` | Respuesta a `ping` | — |

Secuencia de una DEMO: `demo_inicio` → N × `demo_movimiento` → `demo_fin` | `demo_cancelada` | `demo_error` → `detener`.

Tras cada `demo_movimiento` el servidor espera `duracion_ms` y después `pausa_ms` antes del siguiente.

---

## Pruebas funcionales con Thunder Client

Solo se entregan **tres** pruebas. En Thunder Client agrega el encabezado
`X-API-Key: <tu API_KEY_OPERADOR>` en las peticiones POST.

### Prueba 1 — POST movimiento individual

```
POST http://localhost:8000/vehiculos/1/movimientos
Content-Type: application/json
X-API-Key: <operador>

{ "codigo": 1, "origen": "THUNDER_CLIENT" }
```

Respuesta esperada **201** con `historial_registrado: true` y el estado nuevo. Verificación en RDS:

```sql
CALL sp_obtener_estado(1);
CALL sp_obtener_historial(1);   -- el primer registro es el movimiento recién enviado
```

### Prueba 2 — GET últimos diez movimientos

```
GET http://localhost:8000/vehiculos/1/historial
```

Comprobación del límite: compara `total_devuelto` (≤ 10) con el total real en RDS
(`CALL sp_obtener_historial(1);` devuelve todas las filas). Si hay menos de diez, la API devuelve solo los disponibles.

### Prueba 3 — WebSocket: DEMO sin historial

1. `CALL sp_obtener_historial(1);` y anota cuántas filas hay (o haz el GET de la prueba 2).
2. En Thunder Client abre una pestaña **WebSocket** a `ws://localhost:8000/ws/vehiculos/1` y conéctate (llega `estado_actual`).
3. En otra pestaña: `POST http://localhost:8000/vehiculos/1/demos/1/iniciar` con `X-API-Key` → **202**.
4. En la pestaña WebSocket llegan `demo_inicio`, los N `demo_movimiento` en orden (con `duracion_ms` y `pausa_ms`), `demo_fin` y `detener`.
5. Repite el paso 1: el número de filas del historial **no cambia**.

---

## Seguridad

- Credenciales solo en variables de entorno (`.env`, excluido por `.gitignore`).
- Todos los Stored Procedures se llaman con **parámetros enlazados** (`CALL sp(%s, …)`); el nombre del procedimiento sale de una lista blanca interna.
- Las operaciones de control y escritura exigen `X-API-Key`; las de eliminación, la clave de admin. Las claves se comparan en tiempo constante.
- Los errores no exponen host, usuario ni mensajes del driver.
