# Invitados — Práctica 4.3, etapa 7

Cualquier persona, **sin cuenta**, puede probar una unidad en exhibición durante **5 minutos**.

- Entrada: botón **«Probar una unidad como invitado (5 min)»** en el inicio de sesión de la app.
- Enlace directo, para un código QR en la feria o en la tienda:
  `https://kayden-star178.github.io/carro_IoT/#invitado`

## Cómo funciona

1. **Catálogo público:** `GET /exhibicion`. Muestra las unidades en EXHIBICIÓN con su imagen,
   modelo y descripción, y si están **disponibles** u **ocupadas**. No muestra ningún dato de
   compradores.
2. **Probar 5 minutos:** `POST /invitado/sesiones` reserva la unidad en **exclusiva** (un índice único
   en RDS impide dos invitados a la vez) y entrega un token `inv_…`. El token vive solo en
   `sessionStorage`.
3. **Control de invitado:** la misma pantalla de Control, con estas diferencias:
   - solo los comandos que el modelo permite a invitados: **sin VELOCIDAD**;
   - **sin DEMO**, sin *Mis vehículos* y sin *Administración*;
   - cuenta regresiva **⏱** en el encabezado. Se pone amarilla en el último minuto y roja en los
     últimos 15 s;
   - el historial registra `origen = INVITADO`.
4. **Fin:**
   - **Se acabó el tiempo:** el servidor deja la unidad en **DETENER**, publica `detener` por
     WebSocket, cierra el WebSocket del invitado (4401) y libera la unidad. La app vuelve al
     catálogo con el aviso «Tu tiempo de prueba terminó».
   - **«Terminar» (botón ⇥):** igual, pero antes de tiempo, con «¡Gracias por probarla!».

El reloj toma los segundos restantes **del servidor** (`GET /invitado/sesion`), así que recargar la
página no da más tiempo, y un celular con la hora mal no cambia la cuenta.

## Seguridad física: paro por inactividad («hombre muerto»)

Si un invitado está moviendo la unidad y deja de enviar comandos (cierra la pestaña, pierde la
señal, se le apaga el celular), el servidor la **detiene sola** al cumplirse la duración máxima del
comando en el modelo (p. ej. ADELANTE: 5 s).

- Mientras el invitado mantiene el joystick, la app reenvía la dirección cada 0.9 s y el control no
  se interrumpe.
- Enviar DETENER cancela el paro pendiente. Los comandos de pulso (LUZ, sonido) no lo activan.
- Aplica solo a invitados; los compradores y el administrador no tienen este paro.

## Límites

- Una sola persona por unidad a la vez (la segunda recibe «Ocupada»).
- 10 sesiones de invitado por red (IP) cada 10 minutos.
- Si el administrador saca la unidad de Exhibición o la da de baja, la sesión del invitado termina
  de inmediato.

## Archivos

- Nuevo: `docs/js/ui/reloj-invitado.js`.
- Modificados:
  - `docs/js/ui/pantalla-acceso.js` (catálogo y reserva);
  - `docs/js/app.js` (modo invitado);
  - `docs/js/vistas/vista-control.js` (sin DEMO, comandos permitidos);
  - `docs/js/domain/sesion-store.js`, `docs/js/config.js`, `docs/index.html`, `docs/assets/css/app.css`.
- Backend:
  - `app/services/vigilante.py` (paro por inactividad);
  - `app/routers/estado.py` (lo programa en cada movimiento de invitado).
