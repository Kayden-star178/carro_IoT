# Firmware con clave propia — Práctica 4.3, etapa 8

El ESP8266 de cada unidad se identifica ante el servidor con **la clave de su unidad**
(`X-Device-Key: dev_…`). Así:

- El servidor sabe **qué** dispositivo es y le permite escuchar **solo su unidad**.
- La unidad aparece **«Vehículo en línea»** en la app mientras el ESP8266 está conectado, y
  **«Vehículo sin conexión»** cuando no lo está.
- Cuando se desactive el modo de transición (etapa 9), ningún dispositivo sin clave podrá
  conectarse.

## Dónde vive la clave

| | |
|---|---|
| La genera | El Administrador: *Administración → Unidades → (unidad) → Generar clave ESP*. Se muestra **una sola vez**. |
| En el servidor | Solo su hash SHA-256 (RDS, `vehiculos.dispositivo_clave_hash`). |
| En el ESP8266 | Memoria flash (LittleFS, `/config.json`), escrita desde el portal de WiFiManager. |
| En el código / GitHub | **Nunca.** El sketch no contiene la clave ni contraseñas. |
| En el Monitor Serie | Solo enmascarada: `dev_Ab...xYz9`. |

## Cargar la clave (una vez por unidad)

1. Carga el sketch `firmware/excavadora_wss/excavadora_wss.ino` con Arduino IDE. Usa la misma
   placa y las mismas bibliotecas que en la práctica 3.1; **LittleFS** ya viene con el paquete
   ESP8266.
2. En la web: *Administración → Unidades → EXC-0002 → Generar clave ESP → Copiar*.

### Opción A (recomendada): por el Monitor Serie, con el cable USB

3. Abre el **Monitor Serie** a **115200**.
4. En la caja de texto de arriba escribe `CLAVE `, con un espacio al final, pega la clave y pulsa
   **Enter**:
   ```
   CLAVE dev_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
   ```
5. El ESP8266 responde, se reinicia solo y se conecta:
   ```
   [CONFIG]   guardado: unidad 2, clave dev_Ab...xYz9
   [CONFIG]   reiniciando para conectar con la clave nueva...
   ...
   [WSS]      CONECTADO a wss://carro-iot-ketzenia.duckdns.org/ws/vehiculos/2
   ```
   Para cambiar la unidad: `ID 2` y Enter. Funciona con cualquier ajuste de fin de línea del
   Monitor Serie.

La clave viaja solo por el cable USB; no se muestra completa en el Monitor Serie.

### Opción B: por el portal de WiFiManager, desde el celular

3. En el Monitor Serie escribe `K` y Enter: se abre el portal **Excavadora-IoT**.
4. Conéctate a esa red desde el celular (si no se abre sola la página, entra a `192.168.4.1`).
5. Entra a **Configure WiFi** y llena:
   - tu red Wi-Fi y su contraseña;
   - **ID de la unidad:** `2`;
   - **Clave del dispositivo:** la clave completa.

   Luego toca **Save**.

> En la opción B, si dejas vacía la clave se conserva la que ya estaba guardada. El botón GPIO5
> (5 s) o el comando `R` borran la red Wi-Fi; la clave se conserva.

## Mensajes del Monitor Serie

| Mensaje | Qué significa | Qué hacer |
|---|---|---|
| `[CLAVE] sin clave de dispositivo…` | No se ha cargado ninguna clave | `CLAVE dev_…` en el Monitor Serie |
| `[CLAVE] el servidor rechazo la clave…` | Clave equivocada, de otra unidad o regenerada | Copiar la vigente y escribir `CLAVE dev_…` |
| `[CONFIG] clave ignorada: debe empezar con dev_` | Se pegó incompleta | Copiarla completa con el botón *Copiar* |

Tras un rechazo, el firmware reintenta cada **30 s** en lugar de cada 3 s, para no saturar al
servidor. Ante cualquier desconexión o rechazo, las salidas del 74HC595 quedan **apagadas**
(paro seguro).

## Servidor (cambios de esta etapa)

- `app/routers/websocket.py`:
  - cuando se conecta un actor **DISPOSITIVO** con clave válida, la unidad pasa a
    `conectado = true` y se publica `conexion_actualizada` (`fuente: "dispositivo"`);
  - cuando se cierra su última conexión, pasa a `false`.
- Regenerar la clave cierra de inmediato la conexión del ESP con la clave anterior (4403) y la
  unidad pasa a desconectada.
- `app/main.py`: al arrancar la API, ninguna unidad queda marcada como conectada; cada ESP8266 se
  vuelve a marcar al reconectarse.
- La app muestra el estado del vehículo físico junto a su nombre (`docs/js/app.js`).

## Pruebas

| Prueba | Resultado |
|---|---|
| `pruebas_dispositivo.py`: conexión con clave, varias conexiones, clave equivocada, clave regenerada, reinicio de la API | **13/13** |
| Firmware compilado con `g++ -Wall -Wextra` contra versiones simuladas de las bibliotecas (sintaxis y tipos) | Sin errores ni advertencias |
| Comandos del Monitor Serie simulados: `CLAVE` con y sin fin de línea, minúsculas, clave mal formada, `ID` | 4/4 |

La compilación real para el ESP8266 y la conexión física se comprueban al cargarlo en la placa
(Arduino IDE). En este entorno no fue posible instalar el compilador de Arduino.
