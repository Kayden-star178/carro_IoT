# Gemelo digital · Fase 2: visor e integración en Control

La geometría de la fase 1 fue aprobada por la usuaria tal como está (medidas totales del fabricante;
proporciones internas estimadas). El gemelo vive en la pestaña **Gemelo** de Control: no es una app aparte.

## Arquitectura

```
Entradas (una activa)                Despachador (puro)                          Salidas
 joystick  (ui/joystick.js)  ─┐
 gestos    (5.1, cámara)     ─┼─► solicitar(comando, entrada) ─► DEMO: EstadoGemelo.aplicar (sin escritura)
 giroscopio(5.2, sensores)   ─┤                                └► REAL habilitado: CommandService ÚNICO de Control
 voz       (5.3, confirmar)  ─┘                                     (1 en vuelo, DETENER prioritario, conflicto DEMO)
 SocketClient «evento» ──────────► alEvento: tipo, sin duplicados ni obsoletos ─► REAL: animación (pose estimada)
 SocketClient «estado» ──────────► pérdida WSS: desarme + parada visual + STOP solicitado
                                   EstadoGemelo.paso(dt acotado) ─► modelo.aplicarPose ─► Visor (Three.js)
```

- **SRP:** cinemática pura, modelo 3D, visor, despachador, adaptadores de entrada y vista por separado.
- **OCP:** una entrada nueva es un adaptador con `activar()/desactivar()` que llama `solicitar()`.
- **DIP:** el despachador recibe `enviarReal`/`detenerReal`; el modelo recibe `THREE`.
- Las entradas reutilizan los módulos probados de 5.1, 5.2 y 5.3 copiados sin cambios en
  `docs/js/gemelo/entradas/` (solo se agregó un `config.js` por entrada).

## Modos y seguridad

| Modo | Qué hace |
|---|---|
| **DEMO local** (inicio) | Anima el gemelo con las entradas. **Nunca** escribe en la API. |
| **REAL desarmado** | Espejo: el gemelo se anima solo con eventos WSS válidos (de Control, Postman, DEMO del servidor…). No envía. |
| **REAL habilitado** | Las órdenes se envían por el `CommandService` de Control (`origen: WEB_CONTROL`). La animación sigue saliendo **solo** de eventos WSS. |

- Habilitar exige: velocidades calibradas (formulario), sesión y WSS en línea. Se desarma al perder cualquiera.
- Cambiar de entrada, de modo, salir de la pestaña u ocultar la pantalla → STOP.
- Pérdida del WSS → desarme, parada visual y DETENER solicitado; si la API no lo acepta, aviso de
  «STOP sin confirmar: usa la parada física».
- Un HTTP 201 se muestra como «aceptado por la API», nunca como ejecución.
- Sin telemetría ni sensores en el vehículo → la pose REAL se etiqueta **estimada**.
- Voz: la propuesta se confirma explícitamente, vence a los 15 s y requiere sesión de usuario.
- **Antes de pruebas REAL:** vehículo sobre una base con las orugas en el aire, watchdog del firmware
  (cada movimiento se apaga a los 1000 ms y todo se apaga al perder la conexión) y parada física a la mano.

## Archivos nuevos o cambiados

| Archivo | Cambio |
|---|---|
| `docs/index.html` | Enlace «Gemelo», sección de la vista y CSP (MediaPipe, cámara, micrófono, servicio de voz) |
| `docs/js/app.js` | Crea `VistaGemelo` con el `CommandService` de Control y la activa/desactiva al cambiar de pestaña |
| `docs/js/vistas/vista-gemelo.js` | Nuevo: vista |
| `docs/js/gemelo/despachador.js` | Nuevo: entradas, modos, eventos, calibración |
| `docs/js/gemelo/entradas.js` | Nuevo: adaptadores de las 4 entradas |
| `docs/js/gemelo/entradas/{gestos,giroscopio,voz}/` | Módulos de 5.1, 5.2 y 5.3 (copias) + `config.js` |
| `docs/vendor/mediapipe/` | MediaPipe 1.3.0 (Apache-2.0) |
| `docs/assets/css/gemelo.css` | Estilos de la vista |
| `docs/js/gemelo/cinematica.js` | `setVelocidades()` para aplicar la calibración |
| `docs/js/vistas/vista-control.js` | Solo un *getter* `catalogo`: el gemelo reutiliza el catálogo ya cargado (sin peticiones extra; respeta los códigos del invitado) |

## Calibración (con seguridad)

Con el vehículo sobre una base, en la pestaña Control manda cada comando y graba con el teléfono:
- **Avance (mm/s):** en el suelo, con espacio libre, distancia recorrida en un comando de 1 s.
- **Giro (°/s):** ángulo girado sobre su eje en 1 s.
- **Cabina y brazo (°/s):** ángulo recorrido en 1 s.

Escribe los valores en «Calibración de velocidades» (se guardan solo en ese navegador).

## Tabla de movimientos

| Comando | Gemelo | Duración física (firmware) |
|---|---|---|
| ADELANTE / ATRAS | orugas iguales, avance ± velocidad calibrada | 1000 ms |
| GIRAR_IZQUIERDA / DERECHA | orugas opuestas, giro sobre su eje | 1000 ms |
| GIRAR_CABINA_IZQUIERDA / DERECHA | plataforma | 1000 ms |
| SUBIR_BRAZO / BAJAR_BRAZO | brazo principal (con topes de suelo y cabina) | 1000 ms |
| LUZ, sonido, VELOCIDAD | sin movimiento en el gemelo | — |
| DETENER | parada inmediata | — |

## Pruebas

- Unitarias (`node --test "tests_web/**/*.test.mjs"`): **38 de 38** (cinemática, modelo y despachador:
  entrada única, STOP al cambiar, DEMO sin escritura, espejo, habilitación con requisitos, HTTP ≠ ejecución,
  duplicados/obsoletos, pérdida de WSS, STOP sin confirmar, sin replay, calibración).
- Navegador (Chrome sin interfaz, API local en modo final): **25 de 25** — carga, DEMO con joystick sin
  POST, una entrada a la vez, espejo de un POST externo, calibración, REAL por el CommandService de Control
  (`{"codigo":1,"origen":"WEB_CONTROL"}`), animación desde el evento con latencia, DETENER al soltar y con
  Esc, desarme por pérdida de WSS, volver a Control, sin errores de CSP/JS, sin desbordamiento a 390 px.
- Regresión de Control con los cambios: control 64/64, monitoreo 40/40, sesión 31/31, invitado 25/25,
  administración 32/32. Durante la regresión apareció un error real del gemelo (pedía el catálogo otra vez
  al iniciar y, si un invitado terminaba en ese instante, el 401 mostraba el mensaje equivocado); se corrigió
  reutilizando el catálogo de Control. Monitoreo falló una vez de forma intermitente justo después de un
  reinicio de la API y pasó en las dos repeticiones siguientes.

### Pendiente (tú, supervisado)
- Gestos, giroscopio y voz dentro del gemelo con cámara, teléfono y micrófono reales (sus módulos ya se
  probaron en 5.1–5.3; aquí solo se probó la integración con el joystick y eventos).
- FPS en tu PC y teléfono (el valor del entorno de pruebas es de render por software).
- Prueba REAL supervisada y comparación visual gemelo ↔ vehículo.
