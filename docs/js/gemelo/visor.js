// Visor Three.js reutilizable: renderizador, luces, sombras, suelo, cámara orbital, seis vistas
// ortográficas para comparar con fotos, pantalla completa, redimensionado y bucle con delta acotado.
import * as THREE from "../../vendor/three/three.module.js";
import { OrbitControls } from "../../vendor/three/OrbitControls.js";
import { DELTA_MAX_S } from "./cinematica.js";

export { THREE };

/** Direcciones de las seis vistas (desde dónde mira la cámara), en el marco del vehículo. */
export const VISTAS = Object.freeze({
  frente: { pos: [1, 0, 0], arriba: [0, 1, 0] },
  atras: { pos: [-1, 0, 0], arriba: [0, 1, 0] },
  izquierda: { pos: [0, 0, -1], arriba: [0, 1, 0] },
  derecha: { pos: [0, 0, 1], arriba: [0, 1, 0] },
  arriba: { pos: [0, 1, 0], arriba: [1, 0, 0] },
  abajo: { pos: [0, -1, 0], arriba: [1, 0, 0] },
});

export class Visor {
  #contenedor;
  #persp;
  #orto;
  #camara;
  #controles;
  #reloj = null;
  #ultimo = 0;
  #fps = { n: 0, desde: 0, valor: 0 };
  alCuadro = null;               // (dt segundos) → void

  constructor(contenedor, { transparente = false } = {}) {
    this.#contenedor = contenedor;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: transparente, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(globalThis.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    contenedor.append(this.renderer.domElement);

    this.escena = new THREE.Scene();
    if (!transparente) this.escena.background = new THREE.Color(0xe9eef5);
    this.escena.add(new THREE.HemisphereLight(0xffffff, 0xb0b6c0, 1.6));
    const sol = new THREE.DirectionalLight(0xffffff, 2.2);
    sol.position.set(0.6, 1.2, 0.5);
    sol.castShadow = true;
    sol.shadow.mapSize.set(2048, 2048);
    Object.assign(sol.shadow.camera, { left: -0.5, right: 0.5, top: 0.5, bottom: -0.5, near: 0.1, far: 3 });
    sol.shadow.bias = -0.0004;
    this.escena.add(sol);

    this.suelo = new THREE.Mesh(new THREE.PlaneGeometry(4, 4), new THREE.ShadowMaterial({ opacity: 0.25 }));
    this.suelo.rotation.x = -Math.PI / 2;
    this.suelo.receiveShadow = true;
    this.suelo.name = "suelo";
    this.cuadricula = new THREE.GridHelper(2, 40, 0x9aa4b2, 0xc9d1dc);   // celdas de 5 cm
    this.escena.add(this.suelo, this.cuadricula);

    this.#persp = new THREE.PerspectiveCamera(40, 1, 0.01, 20);
    this.#persp.position.set(0.45, 0.32, 0.45);
    this.#orto = new THREE.OrthographicCamera(-0.2, 0.2, 0.2, -0.2, 0.001, 10);
    this.#camara = this.#persp;
    this.#controles = new OrbitControls(this.#persp, this.renderer.domElement);
    this.#controles.target.set(0.07, 0.11, 0);
    this.#controles.enableDamping = true;
    this.#controles.minDistance = 0.15;
    this.#controles.maxDistance = 3;

    this.#redimensionar();
    new ResizeObserver(() => this.#redimensionar()).observe(contenedor);
  }

  get fps() { return this.#fps.valor; }
  get vista() { return this.#camara === this.#orto ? this.#orto.userData.vista : "perspectiva"; }

  agregar(objeto) { this.escena.add(objeto); }

  /** Vista ortográfica (sin perspectiva) para superponer fotos, o "perspectiva" para orbitar. */
  usarVista(nombre, objetivo = new THREE.Vector3(0.075, 0.125, 0), semiAlto = 0.16) {
    if (nombre === "perspectiva") {
      this.#camara = this.#persp;
      this.#controles.enabled = true;
      this.cuadricula.visible = true;
      return;
    }
    const v = VISTAS[nombre];
    if (!v) throw new Error(`Vista desconocida: ${nombre}`);
    this.#orto.userData.vista = nombre;
    this.#orto.userData.semiAlto = semiAlto;
    this.#orto.position.set(objetivo.x + v.pos[0], objetivo.y + v.pos[1], objetivo.z + v.pos[2]);
    this.#orto.up.set(...v.arriba);
    this.#orto.lookAt(objetivo);
    this.#camara = this.#orto;
    this.#controles.enabled = false;
    this.cuadricula.visible = nombre === "arriba" || nombre === "abajo" ? false : this.cuadricula.visible;
    this.#redimensionar();
  }

  async pantallaCompleta() {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await this.#contenedor.requestFullscreen?.();
  }

  iniciar() {
    if (this.#reloj) return;
    this.#ultimo = performance.now();
    this.#fps.desde = this.#ultimo;
    const cuadro = (t) => {
      this.#reloj = requestAnimationFrame(cuadro);
      const dt = Math.min((t - this.#ultimo) / 1000, DELTA_MAX_S * 4);   // delta acotado (pestaña oculta, etc.)
      this.#ultimo = t;
      this.alCuadro?.(dt);
      this.#controles.update();
      this.renderer.render(this.escena, this.#camara);
      this.#fps.n += 1;
      if (t - this.#fps.desde >= 1000) { this.#fps.valor = Math.round((this.#fps.n * 1000) / (t - this.#fps.desde)); this.#fps.n = 0; this.#fps.desde = t; }
    };
    this.#reloj = requestAnimationFrame(cuadro);
  }

  detener() { cancelAnimationFrame(this.#reloj); this.#reloj = null; }

  #redimensionar() {
    const w = Math.max(1, this.#contenedor.clientWidth);
    const h = Math.max(1, this.#contenedor.clientHeight);
    this.renderer.setSize(w, h, false);
    this.#persp.aspect = w / h;
    this.#persp.updateProjectionMatrix();
    const sa = this.#orto.userData.semiAlto ?? 0.17;
    Object.assign(this.#orto, { left: (-sa * w) / h, right: (sa * w) / h, top: sa, bottom: -sa });
    this.#orto.updateProjectionMatrix();
  }
}
