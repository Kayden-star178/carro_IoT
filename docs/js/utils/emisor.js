// Emisor de eventos mínimo para comunicar módulos sin acoplarlos.
export class Emisor {
  #oyentes = new Map();

  on(evento, fn) {
    if (!this.#oyentes.has(evento)) this.#oyentes.set(evento, new Set());
    this.#oyentes.get(evento).add(fn);
    return () => this.#oyentes.get(evento)?.delete(fn);
  }

  emit(evento, datos) {
    for (const fn of this.#oyentes.get(evento) ?? []) {
      try {
        fn(datos);
      } catch (error) {
        console.error(`Error en el oyente de "${evento}"`, error);
      }
    }
  }
}
