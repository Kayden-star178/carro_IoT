"""Límite de intentos en memoria (ventana deslizante). Suficiente con un solo worker."""

import threading
import time
from collections import defaultdict, deque


class LimitadorIntentos:
    def __init__(self, maximo: int, ventana_s: int):
        self._maximo = maximo
        self._ventana = ventana_s
        self._eventos: dict[str, deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()

    def _purgar(self, clave: str, ahora: float) -> deque[float]:
        cola = self._eventos[clave]
        while cola and ahora - cola[0] > self._ventana:
            cola.popleft()
        return cola

    def bloqueado(self, *claves: str) -> bool:
        ahora = time.monotonic()
        with self._lock:
            return any(len(self._purgar(c, ahora)) >= self._maximo for c in claves)

    def registrar(self, *claves: str) -> None:
        ahora = time.monotonic()
        with self._lock:
            for c in claves:
                self._purgar(c, ahora).append(ahora)

    def limpiar(self, *claves: str) -> None:
        with self._lock:
            for c in claves:
                self._eventos.pop(c, None)
