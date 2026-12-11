# Administración web — Práctica 4.3, etapa 5

Página `docs/admin.html`, publicada con GitHub Pages en
`https://kayden-star178.github.io/carro_IoT/admin.html`. También se llega desde el engrane ⚙ de
la app de Control.

Es una página aparte para no alterar la pantalla fija de Control. Usa el mismo tema, la misma
política de seguridad de contenido (CSP) y la misma regla: ningún dato de la API se inserta como
HTML.

## Acceso

- Solo cuentas de **Administrador**. Una cuenta de Usuario recibe «Esta sección es solo para
  Administradores» y su sesión se revoca en ese momento.
- El token `ses_…` se guarda en `sessionStorage`: se borra al cerrar la pestaña. La contraseña
  nunca se guarda.
- Si el servidor rechaza la sesión (vencida, revocada, cuenta desactivada), la página vuelve sola
  al inicio de sesión.
- **Salir** revoca el token en RDS. **Mi contraseña** cierra todas tus sesiones.

## Secciones

| Sección | Qué permite | API |
|---|---|---|
| Panel | 12 indicadores reales de RDS y del servidor | `GET /admin/dashboard` |
| Cuentas | Crear (Usuario o Administrador), buscar, editar nombre/rol/estado, restablecer contraseña | `/admin/usuarios…` |
| Modelos | Crear y editar modelos; agregar, editar y quitar capacidades (código, tipo, duración máxima, si la pueden usar invitados) | `/admin/modelos…` |
| Unidades | Registrar (copia las capacidades del modelo), filtrar, editar, asignar/reasignar/liberar, generar la clave del ESP8266, dar de baja | `/admin/unidades…` |
| Bitácora | Quién hizo qué y cuándo, con filtros y paginación | `GET /admin/auditoria` |

## Protecciones en la interfaz

- **Clave del ESP8266:** se muestra una sola vez, con botón para copiarla. El diálogo no se
  cierra con Esc hasta confirmar «Ya la guardé»; luego la clave se borra de la página.
- **Dar de baja:** hay que escribir el número de serie para habilitar el botón. El texto aclara que
  el historial se conserva.
- **Cambiar rol o desactivar una cuenta:** pide confirmación y avisa que la persona pierde su
  sesión.
- **Reasignar:** avisa que el cliente anterior pierde el acceso y su autorización de soporte.
- Validación en el navegador (longitudes, patrones, contraseña de 10 caracteres o más) y además en
  el servidor.

## Pruebas (Chrome con Playwright, contra la API y la copia MySQL 8 migrada)

`prueba_admin_web.py`, **33 verificaciones**, todas correctas:

- inicio de sesión: error genérico, rechazo a Usuarios, el token sin la contraseña;
- indicadores comparados con RDS;
- alta y edición de cuentas, comprobadas en RDS;
- un nombre con HTML se muestra como texto, sin XSS;
- modelos y capacidades, comprobados en RDS;
- registro de una unidad con copia de comandos, asignación, clave del ESP8266 (en RDS solo su
  hash), baja lógica;
- bitácora y sus filtros;
- vista de celular de 390 px sin desbordamiento;
- cierre de sesión con revocación en RDS, y vuelta al inicio de sesión cuando el servidor revoca
  la sesión;
- consola del navegador sin errores.

La app de Control (70/70) y la de Monitoreo (40/40) siguen funcionando igual.
