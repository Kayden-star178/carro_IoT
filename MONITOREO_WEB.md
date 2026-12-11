# Monitoreo IoT (ampliación de la aplicación de Control, práctica 4.2)

La misma aplicación de GitHub Pages (`https://kayden-star178.github.io/carro_IoT/`) tiene ahora dos
vistas: **Control** (`#control`, sin cambios funcionales) y **Monitoreo** (`#monitoreo`). No se creó
backend, tablas ni procedimientos; Monitoreo solo usa rutas GET existentes y el WebSocket.

- Control: `https://kayden-star178.github.io/carro_IoT/#control`
- Monitoreo: `https://kayden-star178.github.io/carro_IoT/#monitoreo`

---

## 1. Auditoría de la práctica 4.1 y contratos reales

| Elemento | Estado en 4.1 | Uso en Monitoreo |
|---|---|---|
| Cliente REST (`api/http-client.js`) | timeout, errores, JSON | se reutiliza sin cambios |
| `VehiculoApi` | operaciones de Control | se agregan `estado()` e `historial()` |
| WebSocket (`ws/socket-client.js`) | una sesión con reconexión | **la misma sesión** sirve a ambas vistas |
| Salud (`GET /salud`) | indicadores AWS y RDS | sin cambios, visibles en ambas vistas |
| Control (`app.js`) | joystick, botones, DETENER, DEMO | se movió tal cual a `vistas/vista-control.js` |

**Rutas y datos reales usados por Monitoreo**

| Uso | Ruta | Respuesta real |
|---|---|---|
| Último estado | `GET /vehiculos/{id}/estado` | `{"id_vehiculo":2,"registrado":true,"demo_en_ejecucion":false,"estado":{"comando":"DETENER","codigo":0,"conectado":false,"fecha_actualizacion":"2026-12-11T06:13:43"}}` |
| Historial | `GET /vehiculos/{id}/historial` | `{"limite":10,"total_devuelto":10,"movimientos":[{"id_historial":121,"comando":"DETENER","codigo":0,"fecha_hora":"2026-12-11T06:13:30","origen":"WEB_CONTROL"}, …]}` |
| Eventos | `WSS /ws/vehiculos/{id}` | `{tipo, id_vehiculo, comando, codigo, marca_temporal, datos}` |

Hallazgos que condicionan la implementación:

1. **Fechas sin zona horaria.** El backend fija la sesión MySQL en UTC (`SET time_zone='+00:00'`), pero la
   API envía `"2026-12-11T06:13:43"` sin `Z`. Un navegador lo leería como hora local (6 h de error).
   `utils/fecha.js` lo interpreta como **UTC** y lo muestra en **America/Mexico_City**. Las marcas de WSS ya
   traen `+00:00`.
2. **El historial no acepta filtros.** `GET /historial` siempre devuelve como máximo 10, ordenados por el
   SP (`fecha_hora DESC, id_historial DESC`) y solo del vehículo de la ruta; `?limite=` se ignora.
3. **`movimiento_individual` se publica después del COMMIT** de estado + historial: al llegar el evento,
   el registro ya existe en RDS y un GET del historial lo incluye. Aun así, la app no lo da por
   persistido hasta verlo en el historial devuelto por la API.
4. **Los pasos de DEMO** (`demo_movimiento`, `detener`) actualizan `estado_vehiculo` pero **no**
   `historial_comandos`.
5. **No hay señal de presencia del dispositivo.** El WSS solo indica la sesión del navegador.

## 2. Arquitectura

```
                   ┌──────────── GitHub Pages (HTTPS) · una sola página ────────────┐
                   │  Navegación  #control │ #monitoreo                              │
                   │                                                                 │
 CONTROL ──────────┤  VistaControl ─► CommandService ─┐                              │
 (joystick,        │                                  │      (POST)                  │
  botones, DEMO)   │  VistaMonitoreo ◄── UltimoMovimiento ◄─┐                        │
                   │        ▲  ▲                     ▲      │ eventos WSS            │
 MONITOREO ────────┤        │  └── HistorialService ─┼──────┤                        │
 (tarjeta + tabla) │        │        (GET serializado)│      │                        │
                   │  PanelConectividad ◄── HealthMonitor (GET /salud)               │
                   │  HttpClient ◄──────────── VehiculoApi            SocketClient ◄─┼── 1 sesión WSS
                   └───────────────┬─────────────────────────────────────────┬──────┘
                                   │ HTTPS (REST)                            │ WSS
                                   ▼                                         ▼
                        FastAPI en EC2 ──── Stored Procedures ──── Amazon RDS (vehiculo_iot)
```

**Flujo en tiempo real:** un POST (desde Control, Swagger u otra pestaña) → la API guarda estado e
historial en una transacción → publica `movimiento_individual` por WSS → Monitoreo actualiza la tarjeta
de inmediato y **dispara** `GET /historial` (agrupando ráfagas) → la tabla se actualiza fila por fila.

## 3. Árbol de archivos (nuevos ★, modificados ✎)

```
docs/
├── index.html                  ✎ navegación, vistas #vista-control y #vista-monitoreo
├── assets/css/app.css          ✎ navegación, vistas, tarjeta y tabla de Monitoreo
└── js/
    ├── app.js                  ✎ armazón: servicios compartidos + dos vistas
    ├── config.js               ✎ zona horaria, rutas /estado y /historial
    ├── api/vehiculo-api.js     ✎ estado(), historial()
    ├── domain/
    │   ├── ultimo-movimiento.js  ★ último movimiento con orden y confirmaciones
    │   └── historial-service.js  ★ historial: consultas en serie, deduplicación, top 10
    ├── ui/navegacion.js        ★ pestañas Control / Monitoreo (hash)
    ├── utils/
    │   ├── fecha.js            ★ UTC → America/Mexico_City
    │   └── validacion.js       ✎ estadoVehiculo(), registroHistorial()
    └── vistas/
        ├── vista-control.js    ★ (contenido del app.js de 4.1, sin cambios funcionales)
        └── vista-monitoreo.js  ★ tarjeta del último movimiento y tabla
```

Sin cambios: joystick, botones, DETENER, DEMO, interruptores, panel de conectividad, favicon y pie.

## 4. Lógica

### Último movimiento (`domain/ultimo-movimiento.js`)

- Al entrar en Monitoreo: `GET /estado`. Al (re)conectar WSS también llega `estado_actual`.
- En tiempo real: `movimiento_individual`, `demo_movimiento` y `detener` actualizan la tarjeta.
- **Orden:** solo se aplica un dato si no es más antiguo que el mostrado. REST trae segundos y WSS
  milisegundos, así que una respuesta REST vieja nunca reemplaza un evento más nuevo. Además, cada
  `GET /estado` lleva número de secuencia y se descartan las respuestas que llegan fuera de orden.
- **Confirmaciones** que muestra la tarjeta:

| Etapa | Cómo se determina |
|---|---|
| Solicitado / aceptado HTTP | «Esta pestaña» si el Control de esta pestaña envió ese código en los últimos 6 s; si no, «Otro cliente» |
| Publicado por WSS | el dato llegó por WebSocket (o «Leído por REST») |
| Persistido en RDS | REST → estado guardado; individual → «Confirmando…» hasta que aparece en el historial (mismo comando, ±3 s), luego «En historial (#id)»; DEMO → «Estado guardado · sin historial» |
| Ejecutado físicamente | siempre **No verificado**: no existe señal del dispositivo |

### Tabla de diez movimientos (`domain/historial-service.js`)

- Fuente única: `GET /historial` (respaldado por RDS). No hay colección local inventada ni sondeo continuo.
- WSS **dispara** la sincronización; los eventos seguidos se agrupan (300 ms) en una consulta.
- Una consulta a la vez: si llega otra mientras corre, se repite una sola vez al terminar; respuestas
  viejas se descartan por secuencia.
- Deduplicación por `id_historial`, filtro por `id_vehiculo`, orden `fecha_hora DESC, id_historial DESC`,
  máximo 10. Las filas se reutilizan por `id_historial` (solo se crean, mueven o quitan las necesarias).
- La fila que sale del top 10 solo desaparece de la vista; **nada se borra en RDS**.
- Al reconectar WSS: `GET /estado` + `GET /historial` para recuperar eventos perdidos.
- Mensajes: «Cargando…», «Sin registros», «Desconectado del WebSocket…» y «Error al consultar…».

### DEMO

La tarjeta muestra cada paso («Paso DEMO k/N · duración + pausa») y un aviso «DEMO en ejecución · sus
pasos no se agregan al historial». Los eventos de DEMO **no** disparan la consulta del historial.

## 5. Ejecución local y publicación

Igual que en Control (ver `CONTROL_WEB.md`): `python -m http.server 5500` en `docs/` y abrir
`http://localhost:5500/#monitoreo`. Para publicar: `git add .`, `git commit`, `git push`; GitHub Pages
(carpeta `/docs`) se actualiza en uno o dos minutos. **No se requieren cambios en el servidor.**

## 6. Casos de prueba

**Ejecutadas por Claude** en Chrome sin interfaz, contra una copia local de la API y de la base
(40 comprobaciones de Monitoreo y 70 de Control, sin errores en consola). **Pendientes** (te tocan a ti):
las mismas pruebas sobre GitHub Pages + AWS y en un teléfono físico.

| # | Caso | Pasos | Esperado | Evidencia |
|---|---|---|---|---|
| M1 | Carga inicial | Abrir `#monitoreo` | Tarjeta con el último estado (fecha y hora locales); tabla = 10 registros de RDS | Captura de la vista |
| M2 | Comando desde Control | Pestaña 1 en Control, pestaña 2 en Monitoreo; pulsar un botón en la 1 | En la 2: tarjeta cambia sin recargar («Otro cliente»), nueva fila arriba resaltada, «En historial (#id)» | Captura de ambas pestañas |
| M3 | Misma pestaña | Pulsar en Control y pasar a Monitoreo | «Esta pestaña · aceptado» | Captura |
| M4 | Evento desde otro cliente | Ejecutar `POST /movimientos` en Swagger | Monitoreo se actualiza solo | Captura de Swagger + Monitoreo |
| M5 | Más de diez | Enviar 12 movimientos seguidos | Máximo 10 filas, numeradas 1–10, sin duplicados; RDS conserva todos | Captura de la tabla + `GET /historial` |
| M6 | Orden y hora | Comparar con `GET /historial` en Swagger | Mismo orden; hora mostrada = UTC − 6 h | Captura comparativa |
| M7 | Reconexión | Apagar Wi-Fi 20 s, mandar un comando desde otro dispositivo, encender Wi-Fi | Aviso «Desconectado…»; al volver, la tabla incluye el comando perdido | Captura antes/después |
| M8 | Salud AWS y RDS | Ver indicadores; detener la tarea `VehiculoIoT-API` un momento | Cambian a No disponible / Sin verificar y se recuperan | Captura |
| M9 | DEMO sin historial | Iniciar DEMO desde Control con Monitoreo abierto en otra pestaña | Tarjeta «Paso DEMO k/N», aviso de DEMO; la tabla no cambia | Captura durante y después |
| M10 | Control intacto | Joystick, DETENER, Esc, DEMO y luz/sonido | Funcionan igual que en 4.1 | Captura de Control |
| M11 | Cliente WSS externo | Thunder Client a `wss://carro-iot-ketzenia.duckdns.org/ws/vehiculos/2`, comando desde Control | Thunder Client recibe el evento y Monitoreo se actualiza con el mismo comando y marca | Captura de ambos |
| M12 | Publicación | Abrir la URL de GitHub Pages en el celular | HTTPS, favicon, pie, sin desplazamiento de página | Captura del teléfono |

**Siete evidencias sugeridas para el PDF:** M1, M2, M5, M7, M9, M11 y M12 (con las URLs de GitHub Pages,
Swagger y WSS visibles y sin mostrar claves).

## 7. Lista de verificación

**Seguridad**
- [x] Solo GET públicos en Monitoreo; no requiere la clave de operador.
- [x] HTTPS/WSS, CSP limitada a la API, sin secretos en el sitio, sin conexión directa a RDS.
- [x] JSON remoto normalizado (`validacion.js`) y mostrado con `textContent` (sin XSS).
- [x] Eventos de otro vehículo descartados.

**Accesibilidad**
- [x] Tabla semántica con `caption`, `th scope="col"` y encabezado fijo; desplazable con teclado (Tab + flechas).
- [x] Navegación con `aria-current="page"`; estados con texto, no solo color; regiones `aria-live`.
- [x] Sin desplazamiento de página: solo se desplazan la tabla y el panel de Actividad.

**Errores y resiliencia**
- [x] Respuestas REST viejas descartadas por secuencia y por fecha.
- [x] Consultas del historial en serie y ráfagas agrupadas; sin sondeo continuo.
- [x] Resincronización REST al reconectar WSS; aviso visible mientras no hay conexión.
- [x] Una sola conexión WSS y oyentes registrados una vez (no se duplican al cambiar de vista).
