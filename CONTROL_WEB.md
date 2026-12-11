# Aplicación web de Control IoT (GitHub Pages)

> Desde la práctica 4.2 la aplicación tiene también la vista **Monitoreo** ([MONITOREO_WEB.md](MONITOREO_WEB.md)).
> La lógica de Control descrita aquí vive ahora en `docs/js/vistas/vista-control.js`; `docs/js/app.js`
> crea los servicios compartidos (API, WSS, salud, actividad) y las dos vistas.

Aplicación **solo de control** del vehículo IoT (excavadora). Consume la API FastAPI existente en
AWS; no crea backend, tablas ni procedimientos, y no incluye Monitoreo ni Administración.

- Sitio: `https://kayden-star178.github.io/carro_IoT/`
- API: `https://carro-iot-ketzenia.duckdns.org` · Swagger: `https://carro-iot-ketzenia.duckdns.org/docs`
- WSS: `wss://carro-iot-ketzenia.duckdns.org/ws/vehiculos/2`

---

## 1. Arquitectura y flujo de datos

```
┌──────────────────────── Navegador (GitHub Pages, HTTPS) ────────────────────────┐
│                                                                                  │
│  VISTA (ui/)                         DOMINIO (domain/)            RED            │
│  Joystick ──── "direccion" ───┐                                                  │
│  BotonesComando ── clic ──────┼──► CommandService ──► VehiculoApi ──► HttpClient ─┼─ HTTPS ─► FastAPI (EC2)
│  Botón DETENER / Esc ─────────┘    (único envío,      (rutas reales)  (fetch,     │            │
│  VistaDemo ── iniciar/cancelar ──► DemoService ──────►                 timeout,   │            ▼
│  PanelConectividad ◄── HealthMonitor ◄── GET /salud                    errores)   │       Stored Procedures
│  Actividad ◄───────────┐                                                          │            │
│                        └── SocketClient ◄═══════════ WSS /ws/vehiculos/{id} ═════╪════════════╡
│  DialogoClave ──► AuthStore (sessionStorage: X-API-Key)                           │       Amazon RDS
└──────────────────────────────────────────────────────────────────────────────────┘
```

- **Escritura:** joystick, botones y DETENER llaman al mismo `CommandService` →
  `POST /vehiculos/{id}/movimientos {"codigo", "origen": "WEB_CONTROL"}`. La API valida,
  guarda estado e historial y publica `movimiento_individual` por WSS.
- **DEMO:** `POST /vehiculos/{id}/demos/{id_demo}/iniciar` (202). El backend ejecuta los N
  pasos con su temporización y los publica por WSS; el navegador solo muestra el avance.
- **Conectividad:** sesión WSS real del navegador + `GET /salud` periódico (AWS y RDS).

## 2. Árbol de archivos

```
docs/                              ← carpeta publicada por GitHub Pages
├── index.html                     estructura semántica, CSP, favicon, pie con créditos
├── .nojekyll                      sirve los archivos tal cual
├── assets/
│   ├── css/app.css                estilos Mobile First (vertical, horizontal, tableta, escritorio)
│   └── img/
│       ├── favicon.svg            favicon propio
│       ├── favicon-32.png         respaldo PNG
│       └── apple-touch-icon.png   icono al agregar a la pantalla de inicio
└── js/
    ├── app.js                     controlador: crea módulos y conecta eventos
    ├── config.js                  URL base, WSS, vehículo, tiempos y rutas (sin secretos)
    ├── api/
    │   ├── http-client.js         fetch + AbortController, JSON, errores HTTP amigables
    │   └── vehiculo-api.js        operaciones reales de la API usadas por Control
    ├── domain/
    │   ├── auth-store.js          clave X-API-Key en sessionStorage
    │   ├── catalogo.js            catálogo de comandos y mapeo del joystick
    │   ├── command-service.js     ÚNICO servicio de envío: cola, prioridad de DETENER
    │   ├── demo-service.js        consultar / iniciar / cancelar DEMO y su avance por WSS
    │   └── health-monitor.js      GET /salud → estados de AWS y RDS
    ├── ws/
    │   └── socket-client.js       sesión WSS con reconexión y ping
    ├── ui/
    │   ├── joystick.js            Pointer Events + teclado, zona neutral, histéresis
    │   ├── botones-comando.js     botones del catálogo con estados visuales
    │   ├── vista-demo.js          selector, iniciar, cancelar, progreso
    │   ├── panel-conectividad.js  tres indicadores
    │   ├── actividad.js           mensajes y último evento WSS
    │   └── dialogo-clave.js       <dialog> nativo para la clave
    └── utils/
        ├── dom.js                 creación segura de elementos (textContent)
        ├── emisor.js              eventos entre módulos
        └── validacion.js          normaliza el JSON remoto (no confiable)
```

Relación entre capas: `ui/` solo dibuja y emite eventos; `domain/` decide; `api/` y `ws/` hablan
con la red; `app.js` las conecta. Ningún módulo de vista llama a `fetch` directamente.

## 3. Contrato real usado (sin endpoints inventados)

| Uso | Método y ruta | Respuesta usada |
|---|---|---|
| Salud AWS + RDS | `GET /salud` | `{"api":"ok","rds":"ok"}` · 503 `{"error":"base_de_datos_no_disponible"}` |
| Nombre del vehículo | `GET /vehiculos/{id}` | `id_vehiculo, nombre, modelo, activo` |
| Catálogo | `GET /vehiculos/{id}/comandos` | `[{id_comando, nombre, codigo, descripcion, activo}]` |
| DEMO | `GET /vehiculos/{id}/demos` | `[{id_demo, nombre, descripcion, activo}]` |
| DEMO en curso | `GET /vehiculos/{id}/demos/ejecucion` | `en_ejecucion, id_demo, nombre, movimiento_actual, total_movimientos` |
| Movimiento / DETENER | `POST /vehiculos/{id}/movimientos` 🔑 | 201 `{comando, clientes_notificados, estado…}` |
| Iniciar DEMO | `POST /vehiculos/{id}/demos/{id_demo}/iniciar` 🔑 | 202 `{total_movimientos, duracion_estimada_ms…}` |
| Cancelar DEMO | `POST /vehiculos/{id}/demos/cancelar` 🔑 | 200 · 409 si no hay DEMO |
| Eventos | `WSS /ws/vehiculos/{id}` | `{tipo, id_vehiculo, comando, codigo, marca_temporal, datos}` |

🔑 = encabezado `X-API-Key`. Errores: `{"error", "mensaje", "status"}`.

**Joystick → catálogo:** arriba `ADELANTE`, abajo `ATRAS`, izquierda `GIRAR_IZQUIERDA`,
derecha `GIRAR_DERECHA`. Una dirección sin comando en el catálogo queda deshabilitada.
**Interruptores:** `LUZ` (un solo comando: cada pulsación alterna) y Sonido
(`ACTIVAR_SONIDO` si está apagado, `DESACTIVAR_SONIDO` si está encendido) se muestran como un botón
con estado Encendido/Apagado. El estado cambia al llegar el evento WSS `movimiento_individual`
del comando (también si la orden se envió desde Swagger); sin WSS, con la respuesta del POST. Se
supone apagado al abrir la app por primera vez y se conserva al recargar la pestaña. Si el juguete
cambia de estado por otro medio (por ejemplo, su botón físico), el indicador puede no coincidir.
Los demás comandos activos (salvo `DETENER`) son botones de pulsación simple.

## 4. Configuración (`docs/js/config.js`)

| Clave | Valor | Nota |
|---|---|---|
| `API_BASE_URL` | `https://carro-iot-ketzenia.duckdns.org` | HTTPS obligatorio (sin contenido mixto) |
| `WS_BASE_URL` | `wss://carro-iot-ketzenia.duckdns.org` | WSS obligatorio |
| `VEHICLE_ID` | `2` | la excavadora en RDS |
| `ORIGEN` | `WEB_CONTROL` | se guarda en `historial_comandos.origen` |
| `JOYSTICK_REPETIR_MS` | `900` | reenvío mientras se mantiene una dirección (el ESP mantiene cada orden 1 s) |

No hay contraseñas, claves ni datos de RDS en el sitio. La clave de operador la escribe la persona
en la aplicación; se guarda solo en `sessionStorage` de esa pestaña.

**Backend:** se agregó CORS para el origen `https://kayden-star178.github.io` (variable
`CORS_ORIGENES`), con métodos GET/POST y encabezados `Content-Type` y `X-API-Key`. CORS solo
permite que el navegador lea las respuestas; **no es autenticación**: las escrituras siguen exigiendo `X-API-Key`.

## 5. Ejecución local

```powershell
cd websocket_iot\docs
python -m http.server 5500
```

- Contra AWS: `http://localhost:5500/` (CORS ya permite `http://localhost:5500`).
- Contra la API local (`uvicorn` en el puerto 8000): `http://localhost:5500/?api=local`
  (opcional `&vehiculo=N`). Estos parámetros solo funcionan en `localhost`.

No abras `index.html` con doble clic (`file://`): los módulos ES requieren un servidor.

## 6. Publicación en GitHub Pages

1. Sube los cambios: `git add .` → `git commit -m "App web de Control IoT"` → `git push`.
2. En GitHub: **carro_IoT → Settings → Pages**.
3. **Source:** *Deploy from a branch* · **Branch:** `main` · **Folder:** `/docs` → **Save**.
4. Espera 1–2 minutos y abre `https://kayden-star178.github.io/carro_IoT/`.
5. Verifica: el favicon en la pestaña, el pie «Desarrollado por Ketzenia Irene Godinez Olivo · 2026»,
   los tres indicadores en verde y, en las herramientas del desarrollador (F12), la consola sin errores.

Las rutas son relativas (`./js/…`, `./assets/…`), por eso funcionan en la subruta `/carro_IoT/`.

## 7. Casos de prueba

Antes: abre la app, pulsa **Clave** y escribe la clave de operador. Si es incorrecta, la app
muestra el error 403 y vuelve a pedirla.

### Joystick
| # | Paso | Resultado esperado |
|---|---|---|
| J1 | Arrastra la perilla hacia arriba y suelta | Un `ADELANTE` y, al soltar, `DETENER`; la perilla vuelve al centro |
| J2 | Mantén arriba 3 s | Un POST inicial y reenvíos cada ~0.9 s (no por cada píxel) |
| J3 | Arriba → izquierda sin soltar | `ADELANTE` y luego `GIRAR_IZQUIERDA`; en la diagonal no "parpadea" |
| J4 | Movimiento pequeño cerca del centro | Zona neutral: no se envía nada |
| J5 | Arrastra y saca el dedo/puntero de la pantalla | `DETENER` (pointercancel / pérdida del puntero) |
| J6 | Con el joystick enfocado (Tab), flecha ↓ y suelta | `ATRAS` y `DETENER` |

### Botones y DETENER
| # | Paso | Resultado esperado |
|---|---|---|
| B1 | Pulsa **Luz** | Envía `LUZ`; al llegar el evento WSS el botón pasa a **Encendido** |
| B1b | Pulsa **Luz** otra vez | Envía `LUZ`; el botón vuelve a **Apagado** |
| B1c | Pulsa **Sonido** dos veces | Envía `ACTIVAR_SONIDO` (Encendido) y luego `DESACTIVAR_SONIDO` (Apagado) |
| B2 | Pulsa dos botones muy rápido | El segundo queda *en cola* y se envía al terminar el primero |
| B3 | Pulsa **DETENER** o la tecla **Esc** | `DETENER` se envía de inmediato aunque haya otro envío en curso |
| B4 | Sin clave | Controles deshabilitados y aviso para escribir la clave |

### DEMO
| # | Paso | Resultado esperado |
|---|---|---|
| D1 | Elige la DEMO e **Iniciar** | 202; barra de avance «Paso k de N · COMANDO» con cada evento WSS |
| D2 | Durante la DEMO | Joystick y botones deshabilitados; **Iniciar** deshabilitado; DETENER dice «DETENER DEMO» |
| D3 | **Cancelar** o **DETENER DEMO** | `demo_cancelada` y `detener` por WSS; controles habilitados de nuevo |
| D4 | Compara `GET /vehiculos/2/historial` antes y después | La DEMO no agrega registros |

### Errores y conectividad
| # | Paso | Resultado esperado |
|---|---|---|
| E1 | Apaga el Wi-Fi del teléfono | WSS «Desconectado · reintento en N s»; AWS «No disponible»; RDS «Sin verificar» |
| E2 | Vuelve a encender el Wi-Fi | WSS «Reconectando…» → «En línea»; AWS y RDS «Disponible» |
| E3 | (Servidor) detén la tarea `VehiculoIoT-API` | Igual que E1; al reiniciarla se recupera solo |
| E4 | RDS sin acceso (servidor arriba) | AWS «Disponible», RDS «No disponible» |

### Diseño
| # | Paso | Resultado esperado |
|---|---|---|
| M1 | Teléfono vertical | Todo cabe en una pantalla; la página no se desplaza ni rebota; el joystick usa el espacio libre |
| M2 | Teléfono horizontal | Joystick a la izquierda; indicadores, acciones y DEMO a la derecha; sin desplazamiento |
| M3 | Tableta y escritorio | Dos o tres columnas; en escritorio ancho, Actividad visible a la derecha |
| M4b | Botón ☰ del encabezado (celular) | Abre el panel de Actividad; solo esa lista se desplaza; se cierra con ✕ o tocando fuera |
| M5 | Toca un botón deslizando un poco el dedo | La orden se envía igual (sin zoom por doble toque ni desplazamiento) |
| M4 | Navegación con teclado | Foco visible en todos los controles; "Saltar al control" con Tab |

### Verificación independiente por WebSocket
1. En Thunder Client (o Postman) abre una pestaña WebSocket a
   `wss://carro-iot-ketzenia.duckdns.org/ws/vehiculos/2` → llega `estado_actual`.
2. En la app pulsa **Luz** (o mueve el joystick).
3. En Thunder Client llega `movimiento_individual` con el mismo `id_vehiculo`, `comando`, `codigo`
   y una `marca_temporal`; compárala con el panel **Actividad → Evento WSS** de la app (botón ☰).
4. Inicia una DEMO desde la app: en Thunder Client llegan `demo_inicio`, N × `demo_movimiento`
   (con `duracion_ms` y `pausa_ms`), `demo_fin` (o `demo_cancelada`) y `detener`.

Una respuesta 201/202 o un evento WSS confirman que la API aceptó y publicó la orden; **no**
confirman un movimiento físico, y la conexión WSS del navegador **no** indica que el vehículo esté conectado.

## 8. Lista de verificación

**Seguridad**
- [x] Página HTTPS, API HTTPS y socket WSS (sin contenido mixto; la app avisa si se configura `http:`/`ws:`).
- [x] Sin credenciales en el repositorio: la clave se escribe en tiempo de ejecución (`sessionStorage`).
- [x] CORS limitado al origen de GitHub Pages y a `localhost:5500`; CORS no se usa como autenticación.
- [x] El navegador nunca se conecta a RDS; su estado viene solo de `GET /salud`.
- [x] JSON remoto normalizado (`validacion.js`) y mostrado con `textContent` (sin inyección DOM).
- [x] Content-Security-Policy: scripts solo del propio sitio, conexiones solo a la API.
- [x] Bootstrap desde CDN con integridad SRI.

**Accesibilidad**
- [x] HTML semántico, `lang="es"`, títulos por sección, enlace "Saltar al control".
- [x] Estados con texto + icono + color; regiones `aria-live` para mensajes y estados.
- [x] Joystick operable con teclado (flechas) y DETENER con Esc; foco visible.
- [x] Áreas táctiles ≥ 40 px; `prefers-reduced-motion` respetado.
- [x] Pantalla fija sin desplazamiento (`overflow: hidden`, `overscroll-behavior: none`) y
      `touch-action: manipulation` para que ningún toque se pierda por desplazamiento o zoom.

**Errores y resiliencia**
- [x] Timeout de 8 s por solicitud; mensajes para red/CORS, 401, 403, 404, 409, 422 y 5xx.
- [x] Clave inválida (401/403) → se borra y se vuelve a pedir.
- [x] Una solicitud de movimiento en vuelo; DETENER con prioridad y refuerzo si llega una respuesta tardía.
- [x] Reconexión WSS con espera creciente (1–15 s), al volver la red y al volver a la pestaña.
- [x] Si falla la carga inicial, se reintenta cada 10 s.

## 9. Panel de conectividad

| Indicador | Fuente real | Estados |
|---|---|---|
| WebSocket WSS | eventos `open`, `error`, `close` del socket del navegador | En línea · Conectando/Reconectando · Desconectado (con cuenta del reintento) |
| Servidor AWS · 21 APIs | `GET /salud` cada 15 s, al recuperar la red y al volver a la pestaña | Disponible · Comprobando · No disponible |
| Amazon RDS | campo `rds` de `GET /salud` (diagnóstico del backend) | Disponible · No disponible · Sin verificar |

## 10. Commits recomendados

```
feat(api): CORS para la app de Control en GitHub Pages
feat(control): estructura, configuración y cliente REST
feat(control): servicio de comandos, joystick y DETENER
feat(control): DEMO y panel de conectividad
docs(control): guía, casos de prueba y checklist
```
