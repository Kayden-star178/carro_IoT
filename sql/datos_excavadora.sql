-- =====================================================================
-- Datos iniciales del examen 3.1: excavadora, catálogo de comandos y DEMO
-- Ejecutar en MySQL Workbench conectado a Amazon RDS con el usuario administrador.
-- Usa únicamente los Stored Procedures existentes (no modifica la estructura).
--
-- Los códigos siguen la numeración del Anexo A del examen. Cada comando indica
-- la salida del 74HC595 que acciona (bit 0-7 = chip A, bit 8-15 = chip B).
-- MOVER_IZQUIERDA (05) y MOVER_DERECHA (06) no se crean: el modelo no tiene
-- traslación lateral. CONTROL REMOTO (12) no se crea: no hay interfaz segura.
-- =====================================================================
USE vehiculo_iot;

-- 1. Vehículo
CALL sp_crear_vehiculo('Excavadora IoT', 'Mini Remote Control Excavator',
                       'Control remoto accionado por 2x74HC595 + PC817', 'ESP8266 Feather HUZZAH');
SET @v = LAST_INSERT_ID();

-- 2. Catálogo de comandos  (nombre, código, descripción)
CALL sp_crear_comando(@v, 'DETENER',                0, 'Libera todas las salidas (paro seguro)');
SET @c_detener = LAST_INSERT_ID();
CALL sp_crear_comando(@v, 'ADELANTE',               1, 'A Forward - 595 bit 10 (chip B QC)');
SET @c_adelante = LAST_INSERT_ID();
CALL sp_crear_comando(@v, 'ATRAS',                  2, 'B Backwards - 595 bit 11 (chip B QD)');
SET @c_atras = LAST_INSERT_ID();
CALL sp_crear_comando(@v, 'GIRAR_IZQUIERDA',        3, 'G Crawler turn left - 595 bit 7 (chip A QH)');
SET @c_gir_izq = LAST_INSERT_ID();
CALL sp_crear_comando(@v, 'GIRAR_DERECHA',          4, 'H Crawler turn right - 595 bit 4 (chip A QE)');
SET @c_gir_der = LAST_INSERT_ID();
CALL sp_crear_comando(@v, 'SUBIR_BRAZO',            7, 'E Unload - 595 bit 6 (chip A QG)');
SET @c_subir = LAST_INSERT_ID();
CALL sp_crear_comando(@v, 'BAJAR_BRAZO',            8, 'F Excavate - 595 bit 5 (chip A QF)');
SET @c_bajar = LAST_INSERT_ID();
CALL sp_crear_comando(@v, 'LUZ',                    9, 'J Light on/off (pulsacion corta) - 595 bit 0 (chip A QA)');
CALL sp_crear_comando(@v, 'ACTIVAR_SONIDO',        10, 'K Music on/off (pulsacion corta) - 595 bit 3 (chip A QD)');
CALL sp_crear_comando(@v, 'DESACTIVAR_SONIDO',     11, 'K Music on/off (pulsacion corta) - 595 bit 3 (chip A QD)');
CALL sp_crear_comando(@v, 'GIRAR_CABINA_IZQUIERDA',13, 'C Turntable turn left - 595 bit 12 (chip B QE)');
SET @c_cab_izq = LAST_INSERT_ID();
CALL sp_crear_comando(@v, 'GIRAR_CABINA_DERECHA',  14, 'D Turntable turn right - 595 bit 9 (chip B QB)');
SET @c_cab_der = LAST_INSERT_ID();
CALL sp_crear_comando(@v, 'VELOCIDAD',             15, 'I Speed switch 50/100% (pulsacion corta) - 595 bit 1 (chip A QB)');

-- 3. DEMO de 6 pasos (comando, orden, duracion_ms, pausa_ms)
CALL sp_crear_demo(@v, 'Demo excavadora', 'Avanza, gira, mueve brazo y cabina, regresa');
SET @d = LAST_INSERT_ID();
CALL sp_agregar_movimiento_demo(@d, @c_adelante, 1, 1500, 400);
CALL sp_agregar_movimiento_demo(@d, @c_gir_izq,  2, 1000, 400);
CALL sp_agregar_movimiento_demo(@d, @c_subir,    3, 1000, 400);
CALL sp_agregar_movimiento_demo(@d, @c_bajar,    4, 1000, 400);
CALL sp_agregar_movimiento_demo(@d, @c_cab_der,  5, 1000, 400);
CALL sp_agregar_movimiento_demo(@d, @c_atras,    6, 1500,   0);

-- 4. Estado inicial: sin comando, desconectado
CALL sp_actualizar_estado(@v, @c_detener, FALSE);

-- 5. Identificadores para configurar el firmware y Swagger
SELECT @v AS id_vehiculo, @d AS id_demo;
CALL sp_obtener_comandos_vehiculo(@v);
CALL sp_obtener_movimientos_demo(@d);
