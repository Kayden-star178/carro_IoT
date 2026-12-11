# Mis vehículos y editor de DEMO — Práctica 4.3, etapa 6

La app de Control (`docs/index.html`) ya **no usa la clave compartida** `X-API-Key`: cada persona
inicia sesión y controla solo lo que le corresponde.

## Flujo

1. **Iniciar sesión** con correo y contraseña (cuentas que crea el Administrador).
2. **Mis vehículos:**
   - **Comprador:** ve solo sus unidades asignadas. Si tiene una sola, entra directo; el botón
     🚚 siempre muestra la lista. Desde ahí **autoriza o revoca soporte técnico** (1 hora).
   - **Administrador:** ve las unidades del sistema. Las que son de un cliente solo se abren con la
     autorización de soporte de ese cliente; sin ella, la app avisa y vuelve a la lista.
3. **Control, Monitoreo y DEMO** funcionan sobre la unidad elegida.

## Seguridad en la app

- El token `ses_…` vive solo en `sessionStorage` y viaja como `Authorization: Bearer` en todas las
  peticiones, incluidas las lecturas.
- **WebSocket con ticket:** en cada conexión y reconexión la app pide `POST /vehiculos/{id}/ws-ticket`
  (un solo uso, 30 s). El token de sesión nunca va en la URL.
- Si el servidor cierra el WebSocket con **4403**, la app vuelve a *Mis vehículos*. Pasa cuando la
  unidad se reasigna, se revoca el soporte o se da de baja.
- Ante cualquier **401** (sesión vencida o revocada), la app borra el token y vuelve al inicio de
  sesión.
- **Salir** revoca el token en RDS.

## Editor de DEMO (pestaña «DEMO»)

| | Comprador | Administrador |
|---|---|---|
| DEMO de fábrica | Las ve y las prueba (solo lectura) | Las crea y edita |
| DEMO propias | Crea, edita y elimina las suyas (privadas: nadie más las ve) | No ve las privadas de los clientes |

- **Pasos:** comando, duración y pausa. Se pueden agregar, editar, quitar y reordenar (↑ ↓).
- **Límites del servidor:**
  - cada paso no supera la **duración máxima del comando** en su modelo (p. ej. ADELANTE ≤ 5000 ms);
  - máximo **50 pasos** por DEMO y **20 DEMO propias** por unidad.
- **Probar** inicia la DEMO; se sigue en Control o Monitoreo. En Control, las DEMO propias se
  marcan como «· mía».
- Eliminar una DEMO propia es una **baja lógica**: la fila y sus pasos se conservan en RDS.

## Archivos

- Nuevos:
  - `docs/js/ui/pantalla-acceso.js`: inicio de sesión y Mis vehículos.
  - `docs/js/vistas/vista-demos.js`: el editor de DEMO.
- Modificados:
  - `docs/index.html`, `docs/js/app.js`, `docs/assets/css/app.css`;
  - `docs/js/api/http-client.js` (Bearer), `docs/js/ws/socket-client.js` (ticket y 4403);
  - `docs/js/api/vehiculo-api.js`, `docs/js/vistas/vista-control.js`;
  - `docs/js/utils/validacion.js`, `docs/js/ui/vista-demo.js`, `docs/js/config.js`.
- Ya no se usan (se pueden borrar): `docs/js/domain/auth-store.js`, `docs/js/ui/dialogo-clave.js`.
- Backend: `app/services/demo_service.py`, `app/models/demo.py`, `app/routers/demos.py`,
  `app/services/acceso_service.py`, `app/core/contenedor.py`.

## Pruebas (copia MySQL 8 migrada)

| Prueba | Resultado |
|---|---|
| `pruebas_demos.py`: propiedad, privacidad, límites, ejecución, baja lógica | **30/30** |
| `prueba_etapa6_web.py` (Chrome): acceso, Mis vehículos, control con ticket, editor de DEMO, soporte, admin sin autorización, pérdida de acceso en vivo, sesión revocada, celular | **31/31** |
| `prueba_admin_web.py`: Administración | **32/32** |
| Control con sesión (antes con clave) | **64/64** |
| Monitoreo | **40/40** |
| Etapa 4 en base limpia | **97/97** |
| Con `MODO_LEGADO=0` | 6/6, y Control **64/64**: la app ya no depende de la clave compartida |
