// Vista MONITOREO: último movimiento real y los diez movimientos individuales persistidos.
// - Al entrar: REST de último estado e historial.
// - En tiempo real: WSS actualiza la tarjeta; un movimiento_individual DISPARA la sincronización
//   del historial por REST (sin sondeo continuo).
// - Al reconectar WSS: resincroniza ambos por REST (recupera eventos perdidos).
// Las filas se actualizan por id_historial sin recargar ni redibujar toda la tabla.
import { Catalogo } from "../domain/catalogo.js";
import { FUENTE } from "../domain/ultimo-movimiento.js";
import { ESTADO_WS } from "../ws/socket-client.js";
import { $, crear, icono } from "../utils/dom.js";
import { formatoFecha, formatoHora, haceCuanto } from "../utils/fecha.js";

const ETIQUETA_FUENTE = {
  [FUENTE.REST]: "REST · estado en RDS",
  [FUENTE.WSS_INDIVIDUAL]: "WSS · movimiento individual",
  [FUENTE.WSS_DEMO]: "WSS · paso de DEMO",
  [FUENTE.WSS_ESTADO]: "WSS · estado al conectar",
};

export class VistaMonitoreo {
  #api;
  #socket;
  #ultimo;
  #historial;
  #actividad;
  #el;
  #filas = new Map();          // id_historial -> <tr>
  #wsEstado = null;
  #wsCaido = false;
  #reloj = null;
  #seqEstado = 0;
  #seqEstadoAplicada = 0;
  #activa = false;

  constructor(raiz, { api, socket, ultimo, historial, actividad }) {
    this.#api = api;
    this.#socket = socket;
    this.#ultimo = ultimo;
    this.#historial = historial;
    this.#actividad = actividad;
    this.#el = {
      tarjeta: $(".tarjeta-ultimo", raiz),
      icono: $("#ultimo-icono i", raiz),
      comando: $("#ultimo-comando", raiz),
      codigo: $("#ultimo-codigo", raiz),
      demo: $("#ultimo-demo", raiz),
      fecha: $("#ultimo-fecha", raiz),
      hora: $("#ultimo-hora", raiz),
      antiguedad: $("#ultimo-antiguedad", raiz),
      fuente: $("#ultimo-fuente", raiz),
      pasos: {
        http: $('[data-paso="http"]', raiz),
        wss: $('[data-paso="wss"]', raiz),
        rds: $('[data-paso="rds"]', raiz),
        fisico: $('[data-paso="fisico"]', raiz),
      },
      bannerDemo: $("#monitor-demo", raiz),
      aviso: $("#monitor-aviso", raiz),
      cuerpo: $("#historial-cuerpo", raiz),
      estadoTabla: $("#historial-estado", raiz),
      caja: $(".tabla-caja", raiz),
      sincronizado: $("#historial-sincronizado", raiz),
      btnActualizar: $("#btn-historial-actualizar", raiz),
    };

    // Un solo juego de oyentes, registrado una vez (no se duplica al cambiar de vista).
    this.#ultimo.on("cambio", (mov) => this.#pintarUltimo(mov));
    this.#ultimo.on("demo", (demo) => this.#pintarDemo(demo));
    this.#historial.on("datos", (d) => this.#pintarHistorial(d));
    this.#historial.on("cargando", (cargando) => this.#pintarCargando(cargando));
    this.#historial.on("error", (error) => this.#pintarErrorHistorial(error));
    this.#socket.on("evento", (evento) => this.#alEvento(evento));
    this.#socket.on("estado", (e) => this.#alEstadoWs(e));
    this.#el.btnActualizar.addEventListener("click", () => this.sincronizarTodo("manual"));
  }

  /** Al entrar en la vista: consulta REST real de último estado e historial. */
  activar() {
    this.#activa = true;
    this.sincronizarTodo("entrada");
    clearInterval(this.#reloj);
    this.#reloj = setInterval(() => this.#pintarAntiguedad(), 1000);
  }

  desactivar() {
    this.#activa = false;
    clearInterval(this.#reloj);
  }

  async sincronizarTodo(motivo) {
    await Promise.all([this.#cargarEstado(), this.#historial.sincronizar(motivo)]);
  }

  // ------------------------------------------------------------ datos
  async #cargarEstado() {
    const seq = ++this.#seqEstado;
    try {
      const respuesta = await this.#api.estado();
      if (seq < this.#seqEstadoAplicada) return;           // respuesta REST vieja
      this.#seqEstadoAplicada = seq;
      this.#ultimo.aplicarRest(respuesta);
      this.#pintarDemo(this.#ultimo.demo);
    } catch (error) {
      if (!this.#ultimo.actual) {
        this.#el.comando.textContent = "Error";
        this.#el.fuente.textContent = error.message;
        this.#el.tarjeta.dataset.estado = "error";
      }
      this.#actividad.agregar(`Monitoreo: no se pudo leer el último estado (${error.message}).`, "error");
    }
  }

  #alEvento(evento) {
    this.#ultimo.aplicarEvento(evento);
    // Solo los movimientos individuales se guardan en historial_comandos: disparan la sincronización.
    if (evento.tipo === "movimiento_individual") this.#historial.solicitar("wss");
  }

  #alEstadoWs({ estado }) {
    const antes = this.#wsEstado;
    this.#wsEstado = estado;
    if (estado === ESTADO_WS.DESCONECTADO) this.#wsCaido = true;
    if (estado === ESTADO_WS.EN_LINEA && this.#wsCaido) {
      this.#wsCaido = false;
      // Reconexión: recuperar por REST lo que pudo perderse mientras no había WSS.
      this.sincronizarTodo("reconexion");
      this.#actividad.agregar("Monitoreo resincronizado por REST tras reconectar WSS.", "info");
    }
    if (antes !== estado) this.#pintarAviso();
  }

  // ------------------------------------------------------------ tarjeta
  #pintarUltimo(mov) {
    const el = this.#el;
    if (!mov) {
      el.tarjeta.dataset.estado = "vacio";
      el.icono.className = "bi bi-dash-circle";
      el.comando.textContent = "Sin movimientos";
      el.codigo.textContent = "";
      el.fecha.textContent = "—";
      el.hora.textContent = "—";
      el.fuente.textContent = "Sin estado registrado";
      el.demo.hidden = true;
      this.#pintarPasos(null);
      return;
    }
    el.tarjeta.dataset.estado = mov.fuente === FUENTE.WSS_DEMO ? "demo" : "ok";
    el.icono.className = `bi bi-${Catalogo.icono(mov.comando ?? "")}`;
    el.comando.textContent = mov.comando ? Catalogo.etiqueta(mov.comando) : "Sin comando";
    el.codigo.textContent = mov.codigo !== null && mov.codigo !== undefined ? `Código ${mov.codigo}` : "";
    el.fecha.textContent = formatoFecha(mov.fecha);
    el.hora.textContent = formatoHora(mov.fecha);
    el.fuente.textContent = ETIQUETA_FUENTE[mov.fuente] ?? mov.fuente;
    if (mov.demo) {
      el.demo.hidden = false;
      el.demo.textContent = mov.demo.fin ? "Fin seguro de DEMO" : `Paso DEMO ${mov.demo.indice}/${mov.demo.total} · ${mov.demo.duracion} ms + ${mov.demo.pausa} ms`;
    } else {
      el.demo.hidden = true;
    }
    this.#pintarPasos(mov);
    this.#pintarAntiguedad();
    el.tarjeta.classList.remove("destello");
    void el.tarjeta.offsetWidth;    // reinicia la animación
    el.tarjeta.classList.add("destello");
  }

  #pintarPasos(mov) {
    const p = this.#el.pasos;
    const fijar = (li, estado, texto) => {
      li.dataset.estado = estado;
      li.querySelector(".paso-valor").textContent = texto;
    };
    if (!mov) {
      for (const li of Object.values(p)) fijar(li, "no", "—");
      fijar(p.fisico, "pendiente", "No verificado");
      return;
    }
    const esWss = mov.fuente !== FUENTE.REST;
    const http = {
      aceptado: ["ok", "Esta pestaña · aceptado"],
      solicitado: ["pendiente", "Esta pestaña · solicitado"],
      otro_cliente: ["no", "Otro cliente / sesión"],
    }[mov.http] ?? ["no", mov.fuente === FUENTE.WSS_DEMO ? "Ejecutado por el servidor (DEMO)" : "No aplica"];
    fijar(p.http, http[0], http[1]);
    fijar(p.wss, esWss ? "ok" : "no", esWss ? "Recibido por WSS" : "Leído por REST");
    const rds = {
      historial: ["ok", `En historial (#${mov.idHistorial ?? "?"})`],
      confirmando: ["pendiente", "Confirmando con el historial…"],
      estado: ["ok", "Estado guardado (estado_vehiculo)"],
      solo_estado: ["ok", "Estado guardado · sin historial (DEMO)"],
    }[mov.persistencia] ?? ["no", "—"];
    fijar(p.rds, rds[0], rds[1]);
    fijar(p.fisico, "pendiente", "No verificado (sin señal del dispositivo)");
  }

  #pintarAntiguedad() {
    const mov = this.#ultimo.actual;
    this.#el.antiguedad.textContent = mov?.fecha ? haceCuanto(mov.fecha) : "";
    if (this.#historial.ultimaSincronizacion) {
      this.#el.sincronizado.textContent = `Sincronizado ${haceCuanto(this.#historial.ultimaSincronizacion)}`;
    }
  }

  #pintarDemo(demo) {
    const b = this.#el.bannerDemo;
    if (demo?.enEjecucion) {
      b.hidden = false;
      b.dataset.estado = "activa";
      b.textContent = `DEMO en ejecución${demo.nombre ? `: ${demo.nombre}` : ""} · sus pasos no se agregan al historial`;
    } else if (demo?.fin) {
      b.hidden = false;
      b.dataset.estado = "fin";
      b.textContent = { demo_fin: "DEMO finalizada.", demo_cancelada: "DEMO cancelada.", demo_error: "DEMO detenida por error." }[demo.fin] ?? "";
    } else {
      b.hidden = true;
    }
  }

  #pintarAviso() {
    const a = this.#el.aviso;
    const desconectado = this.#wsEstado !== ESTADO_WS.EN_LINEA;
    a.hidden = !desconectado;
    a.textContent = this.#wsEstado === ESTADO_WS.DESCONECTADO
      ? "Desconectado del WebSocket: los datos no se actualizan en tiempo real. Se resincronizará al reconectar."
      : "Conectando al WebSocket…";
  }

  // ------------------------------------------------------------ tabla
  #pintarCargando(cargando) {
    this.#el.caja.setAttribute("aria-busy", String(cargando));
    this.#el.btnActualizar.disabled = cargando;
    if (cargando) this.#chip("Sincronizando…", "pendiente");
    if (cargando && !this.#historial.cargado) this.#mensajeTabla("Cargando…");
  }

  #pintarErrorHistorial(error) {
    this.#chip("Error", "mal");
    if (!this.#historial.cargado) this.#mensajeTabla(`Error al consultar el historial: ${error.message}`);
    this.#actividad.agregar(`Monitoreo: error al consultar el historial (${error.message}).`, "error");
  }

  #pintarHistorial({ registros, nuevos }) {
    const cuerpo = this.#el.cuerpo;
    cuerpo.querySelector(".fila-mensaje")?.remove();
    if (registros.length === 0) {
      for (const tr of this.#filas.values()) tr.remove();
      this.#filas.clear();
      this.#mensajeTabla("Sin registros");
      this.#chip("Sin registros", "neutro");
      return;
    }
    const vigentes = new Set(registros.map((r) => r.id_historial));
    for (const [id, tr] of this.#filas) {
      if (!vigentes.has(id)) {       // salió del top 10: solo se quita de la vista
        tr.remove();
        this.#filas.delete(id);
      }
    }
    registros.forEach((r, i) => {
      let tr = this.#filas.get(r.id_historial);
      if (!tr) {
        tr = this.#crearFila(r);
        this.#filas.set(r.id_historial, tr);
      }
      tr.querySelector(".col-num").textContent = String(i + 1);
      if (cuerpo.children[i] !== tr) cuerpo.insertBefore(tr, cuerpo.children[i] ?? null);
      if (nuevos.includes(r.id_historial)) {
        tr.classList.remove("nueva");
        void tr.offsetWidth;
        tr.classList.add("nueva");
      }
    });
    this.#chip(`${registros.length} de ${10}`, "ok");
    this.#ultimo.confirmarConHistorial(registros);
    this.#pintarAntiguedad();
  }

  #crearFila(r) {
    const nombre = r.comando ? Catalogo.etiqueta(r.comando) : "(comando eliminado)";
    return crear("tr", { attrs: { "data-id": String(r.id_historial) } }, [
      crear("td", { clase: "col-num" }),
      crear("td", { clase: "col-mov" }, [
        icono(Catalogo.icono(r.comando ?? "")),
        crear("span", { clase: "mov-nombre", texto: nombre }),
        crear("span", { clase: "mov-detalle", texto: `${r.codigo !== null ? `cód. ${r.codigo} · ` : ""}${r.origen ?? ""} · id ${r.id_historial}` }),
      ]),
      crear("td", { clase: "col-fecha", texto: formatoFecha(r.fecha) }),
      crear("td", { clase: "col-hora", texto: formatoHora(r.fecha) }),
    ]);
  }

  #mensajeTabla(texto) {
    const cuerpo = this.#el.cuerpo;
    let fila = cuerpo.querySelector(".fila-mensaje");
    if (!fila) {
      fila = crear("tr", { clase: "fila-mensaje" }, [crear("td", { attrs: { colspan: "4" } })]);
      cuerpo.prepend(fila);
    }
    fila.firstElementChild.textContent = texto;
  }

  #chip(texto, estado) {
    this.#el.estadoTabla.textContent = texto;
    this.#el.estadoTabla.dataset.estado = estado;
  }
}
