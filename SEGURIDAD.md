# Seguridad y roles — Práctica 4.3, etapa 4

Esta etapa agrega identidad real a la API. Antes había dos claves compartidas (`X-API-Key`) y
cualquiera podía leer el estado o abrir el WebSocket. Ahora cada persona tiene su cuenta y cada
petición se autoriza **sobre la unidad concreta** que intenta usar.

## Credenciales

| Quién | Cómo se identifica | Dónde la obtiene | Duración |
|---|---|---|---|
| Administrador | `Authorization: Bearer ses_…` | `POST /auth/login` | `SESION_HORAS` (8 h) |
| Usuario (comprador) | `Authorization: Bearer ses_…` | `POST /auth/login` | `SESION_HORAS` (8 h) |
| Invitado | `Authorization: Bearer inv_…` | `POST /invitado/sesiones` | 5 minutos |
| ESP8266 | `X-Device-Key: dev_…` | `POST /admin/unidades/{id}/clave-dispositivo` | hasta que se regenere |
| App/firmware de la 2.5 | `X-API-Key` o nada | `.env` | solo con `MODO_LEGADO=1` |

- Las contraseñas se guardan con **Argon2id**. Los tokens y claves **nunca** se guardan: en RDS
  solo queda su SHA-256, así que una copia de la base no permite suplantar a nadie.
- El error de inicio de sesión es el mismo si el correo no existe o si la contraseña es incorrecta.
- 5 fallos para un mismo correo (o 20 desde una IP) en 10 minutos → `429`.
- Cambiar la contraseña, cambiar el rol o desactivar una cuenta cierra todas sus sesiones y sus
  WebSocket.

## Quién puede hacer qué

| Acción sobre una unidad | Admin (sin dueño) | Admin (unidad de cliente) | Usuario dueño | Otro Usuario | Invitado (su reserva) | ESP8266 (su unidad) |
|---|---|---|---|---|---|---|
| Ficha y comandos | ✅ | ✅ | ✅ | ❌ 404 | ✅ | ✅ |
| Estado, historial, WebSocket | ✅ | 🔐 soporte | ✅ | ❌ 404 | ✅ | ✅ |
| Movimientos | ✅ | 🔐 soporte | ✅ | ❌ 404 | ✅ sin VELOCIDAD | ❌ |
| Ver y ejecutar DEMO | ✅ | 🔐 soporte | ✅ | ❌ 404 | ❌ | ❌ |
| Editar DEMO de fábrica | ✅ | 🔐 soporte | ❌ | ❌ | ❌ | ❌ |
| Crear/editar DEMO privadas (etapa 6) | — | — | ✅ solo las suyas | ❌ | ❌ | ❌ |
| Informar conexión | ✅ | 🔐 soporte | ❌ | ❌ | ❌ | ✅ |
| Editar unidad, catálogo, baja | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ |

🔐 **soporte**: el comprador lo autoriza desde *Mis vehículos* por un tiempo
(`POST /mis-vehiculos/{id}/soporte`) y puede revocarlo cuando quiera. Al revocarlo, el
WebSocket del administrador se cierra.

A un Usuario se le responde **404** (no 403) en unidades ajenas para no confirmar que existen.

El panel `/admin/*` exige **sesión** de Administrador: la `X-API-Key` de admin no lo abre, porque
la bitácora debe registrar quién hizo cada cambio.

## WebSocket

El navegador no puede enviar `Authorization` al abrir un WebSocket, y poner el token de sesión
en la URL lo dejaría en los registros de Caddy. Por eso:

1. `POST /vehiculos/{id}/ws-ticket` con la sesión → ticket `wst_…` de **un solo uso, 30 s**.
2. Conectar a `wss://…/ws/vehiculos/{id}?ticket=wst_…`.

El ESP8266 sí puede enviar encabezados: usa `X-Device-Key`.

Cada 15 s el servidor revisa las conexiones abiertas y cierra las que perdieron el acceso: sesión
cerrada, rol cambiado, soporte vencido o revocado, unidad reasignada o dada de baja. Antes de
cerrar envía `{"tipo": "acceso_finalizado"}`.

| Código de cierre | Significado |
|---|---|
| 4401 | Sin sesión válida (ticket usado o vencido, sesión de invitado terminada) |
| 4403 | Sin permiso sobre esa unidad |
| 4404 | La unidad no existe |
| 4503 | RDS no disponible |

## Invitados

- `GET /exhibicion` es público y no muestra datos de compradores.
- La reserva es **exclusiva**: un índice único en RDS impide dos invitados en la misma unidad
  (el segundo recibe 409), incluso si llegan al mismo tiempo.
- Solo se aceptan los comandos con `permitido_invitado = 1` en el modelo (VELOCIDAD no). Sin DEMO.
- El historial registra `origen = INVITADO`, sin importar lo que envíe el cliente.
- Al vencer los 5 minutos (se revisa cada 3 s): la unidad queda en **DETENER**, se publica
  `detener` por WebSocket, se cierra el WebSocket del invitado (4401) y la unidad queda libre.

## Baja lógica

`POST /vehiculos/{id}/eliminar` ya **no** borra en cascada. Ahora:

- marca la unidad como dada de baja (INACTIVO);
- cierra su asignación, su soporte y su sesión de invitado;
- **conserva** historial, estado, comandos y DEMO;
- deja la unidad en DETENER y desconecta sus WebSocket.

`sp_eliminar_vehiculo` sigue en la base, pero la API ya no lo llama.

## Bitácora

Se registran estas acciones:

- inicio y cierre de sesión, incluidos los intentos fallidos;
- cambios de contraseña;
- altas y cambios de cuentas, modelos, capacidades y unidades;
- asignaciones;
- claves de dispositivo;
- soporte;
- sesiones de invitado;
- intentos de control rechazados.

La bitácora **nunca** guarda contraseñas, tokens ni claves. Se consulta en `GET /admin/auditoria`.

## Modo de transición (`MODO_LEGADO`)

Con `MODO_LEGADO=1` (valor por omisión) la app de Control/Monitoreo y el firmware actuales siguen
funcionando: lectura anónima, WebSocket sin credenciales y `X-API-Key`. Cuando la app use inicio
de sesión (etapa 5) y el ESP8266 su clave propia (etapa 8), se pone `MODO_LEGADO=0`:

- lecturas y WebSocket anónimos → 401 / 4401;
- `X-API-Key` → 401;
- `GET /exhibicion` y `POST /invitado/sesiones` siguen siendo públicos.

## Primer Administrador

En el servidor, dentro de la carpeta del proyecto:

```powershell
.venv\Scripts\python scripts\crear_admin.py
```

El script pide correo, nombre y contraseña (sin mostrarla), usa la misma conexión que la API
(`api_iot`, solo EXECUTE) y guarda únicamente el hash. Si el correo ya existe, ofrece restablecer
su contraseña.

## Pruebas realizadas (copia local MySQL 8 con las migraciones aplicadas)

- `pruebas_43.py`: **97 pruebas** de inicio de sesión, RBAC, autorización por unidad, soporte,
  reasignación, WebSocket con ticket, invitados (reserva exclusiva, VELOCIDAD, expiración con
  DETENER), clave de dispositivo, baja lógica, cuentas, bitácora y panel. Todas pasan.
  (En la etapa 4 se informó por error «103»: ese número incluía las 6 de `MODO_LEGADO=0`.)
- Con `MODO_LEGADO=0`: 6 pruebas de rechazo de acceso anónimo y de `X-API-Key`. Todas pasan.
- Regresión de la app actual contra la API nueva: Control **70/70**, Monitoreo **40/40**, sin
  errores de consola.
