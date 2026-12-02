"""Un proceso de cálculo por instalación; resultados temporales separados por usuario."""
from collections import deque
from dataclasses import dataclass, field
import hashlib
import json
import logging
import os
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
import threading
from time import monotonic
from uuid import uuid4

from app.flujo3d_datos import MODELO, FLUJO, MAX_RESULTADO_BYTES, identificar_modelo, validar_resultado

log = logging.getLogger(__name__)


class FlujoOcupado(Exception):
    pass


@dataclass
class Trabajo:
    id: str
    usuario: int
    creado: float = field(default_factory=monotonic)
    estado: str = "recibiendo"
    mensaje: str = "Recibiendo la geometría…"
    paso: int = 0
    fin: float | None = None
    firma: str = ""
    modelo: str = MODELO
    parametros: dict = field(default_factory=lambda: FLUJO)
    resultado: dict | None = None
    error: str = ""
    cancelar: threading.Event = field(default_factory=threading.Event)
    hilo: threading.Thread | None = None


class GestorFlujo3D:
    def __init__(self, raiz, tiempo_maximo_segundos=120):
        self.raiz = Path(raiz).resolve()
        self.temporales = self.raiz / "tmp/flujo3d-web"
        self.bloqueo = threading.RLock()
        self.trabajos = {}
        self.activo = None
        self.cerrado = False
        self.tiempo_maximo_segundos = tiempo_maximo_segundos

    def _limpiar(self):
        for id, trabajo in list(self.trabajos.items()):
            if trabajo.fin is None:
                continue
            caducado = monotonic() - trabajo.fin > 3600
            demasiados = len(self.trabajos) >= 9
            if caducado or demasiados:
                del self.trabajos[id]

    def ocupado(self):
        with self.bloqueo:
            self._limpiar()
            return self.activo is not None

    def reservar(self, usuario):
        with self.bloqueo:
            self._limpiar()
            if self.cerrado or self.activo is not None:
                raise FlujoOcupado("Hay otro cálculo en marcha. Espera a que termine antes de iniciar uno nuevo.")
            trabajo = Trabajo(uuid4().hex, usuario)
            self.trabajos[trabajo.id] = trabajo
            self.activo = trabajo.id
            return trabajo.id

    def abandonar(self, id):
        with self.bloqueo:
            trabajo = self.trabajos.get(id)
            if trabajo and trabajo.hilo is None:
                self.trabajos.pop(id)
                if self.activo == id:
                    self.activo = None

    def _publico(self, trabajo, cache=False):
        return {
            "id": trabajo.id,
            "estado": trabajo.estado,
            "mensaje": trabajo.mensaje,
            "paso": trabajo.paso,
            "pasos": trabajo.parametros['pasos'],
            "segundos": round((trabajo.fin or monotonic()) - trabajo.creado, 1),
            "cache": cache,
            "resultado": trabajo.resultado,
        }

    def consultar(self, id, usuario):
        with self.bloqueo:
            self._limpiar()
            trabajo = self.trabajos.get(id)
            if trabajo is None or trabajo.usuario != usuario:
                raise KeyError(id)
            return self._publico(trabajo)

    def cancelar(self, id, usuario):
        with self.bloqueo:
            trabajo = self.trabajos.get(id)
            if trabajo is None or trabajo.usuario != usuario:
                raise KeyError(id)
            if trabajo.fin is None:
                trabajo.cancelar.set()
                trabajo.estado = "cancelando"
                trabajo.mensaje = "Deteniendo el cálculo…"
            return self._publico(trabajo)

    def enviar(self, id, datos, python, parametros=FLUJO):
        with self.bloqueo:
            trabajo = self.trabajos[id]
            if self.cerrado:
                self.abandonar(id)
                raise FlujoOcupado("El servidor está cerrando. Vuelve a intentarlo cuando esté disponible.")
            trabajo.parametros = parametros
            trabajo.modelo = identificar_modelo(parametros)
            trabajo.firma = hashlib.sha256(trabajo.modelo.encode() + datos).hexdigest()
            for anterior in self.trabajos.values():
                if anterior.id != id and anterior.usuario == trabajo.usuario and anterior.firma == trabajo.firma and anterior.estado == "completado":
                    resultado_guardado = self._publico(anterior, cache=True)
                    self.abandonar(id)
                    return resultado_guardado
            trabajo.estado = "preparando"
            trabajo.mensaje = "Preparando el motor 3D…"
            trabajo.hilo = threading.Thread(target=self._ejecutar, args=(trabajo, datos, str(python)), daemon=True)
            trabajo.hilo.start()
            return self._publico(trabajo)

    def _evento(self, trabajo, evento):
        if not isinstance(evento, dict):
            return
        with self.bloqueo:
            if trabajo.cancelar.is_set():
                return
            if evento.get("fase") in ("preparando", "geometria", "calculando", "completado", "error"):
                trabajo.mensaje = str(evento.get("mensaje", "Procesando…"))[:500]
                if evento["fase"] == "error":
                    trabajo.error = trabajo.mensaje
                if evento["fase"] not in ("completado", "error"):
                    trabajo.estado = evento["fase"]
                paso = evento.get("paso")
                if type(paso) is int and 0 <= paso <= trabajo.parametros['pasos']:
                    trabajo.paso = max(trabajo.paso, paso)

    def _ejecutar(self, trabajo, datos, python):
        ultimos_mensajes = deque(maxlen=60)
        estado_final = "error"
        mensaje_final = "El motor no ha podido terminar el cálculo."
        resultado = None
        try:
            self.temporales.mkdir(parents=True, exist_ok=True)
            # Las rutas las crea el servidor; no se ejecutan nombres ni comandos del usuario.
            with TemporaryDirectory(prefix="caso-", dir=self.temporales) as directorio:
                entrada = Path(directorio) / "geometria.bin"
                salida = Path(directorio) / "mapas.json"
                entrada.write_bytes(datos)
                comando = [python, str(self.raiz / "scripts/calcular-flujo3d.py"), "--input", str(entrada),
                           "--output", str(salida), "--modelo-esperado", trabajo.modelo,
                           "--consigna", str(trabajo.parametros['consignaPct'])]
                entorno = {**os.environ, "PYTHONUTF8": "1", "PYTHONUNBUFFERED": "1", "OMP_NUM_THREADS": "2", "OPENBLAS_NUM_THREADS": "2"}
                with subprocess.Popen(comando, cwd=self.raiz, env=entorno, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                      text=True, encoding="utf-8", errors="replace",
                                      creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0) as proceso:
                    def leer():
                        for linea in proceso.stdout:
                            ultimos_mensajes.append(linea[:1000].rstrip())
                            if linea.startswith("TUNELAB_FLOW "):
                                try:
                                    self._evento(trabajo, json.loads(linea[len("TUNELAB_FLOW "):]))
                                except (ValueError, TypeError):
                                    pass
                    lector = threading.Thread(target=leer, daemon=True)
                    tiempo_limite = monotonic() + self.tiempo_maximo_segundos
                    tiempo_agotado = False
                    try:
                        lector.start()
                        while proceso.poll() is None:
                            if trabajo.cancelar.wait(0.1) or monotonic() > tiempo_limite:
                                tiempo_agotado = not trabajo.cancelar.is_set()
                                proceso.terminate()
                                try:
                                    proceso.wait(timeout=3)
                                except subprocess.TimeoutExpired:
                                    proceso.kill()
                                break
                    finally:
                        # Incluso si falla la supervisión, no dejamos XLB ejecutándose.
                        if proceso.poll() is None:
                            proceso.kill()
                        proceso.wait()
                        if lector.ident is not None:
                            lector.join()
                    if not trabajo.cancelar.is_set():
                        if tiempo_agotado:
                            mensaje_final = f"El cálculo ha superado el límite de {self.tiempo_maximo_segundos:g} segundos y se ha detenido. Prueba una geometría más sencilla."
                        elif proceso.returncode == 0 and salida.is_file() and salida.stat().st_size < MAX_RESULTADO_BYTES:
                            resultado = validar_resultado(json.loads(salida.read_text(encoding="utf-8")), trabajo.parametros)
                            estado_final = "completado"
                            mensaje_final = "Mapas de flujo calculados."
                        else:
                            mensaje_final = trabajo.error or mensaje_final
                            log.warning("Flujo 3D %s fallido: %s", trabajo.id, "\n".join(ultimos_mensajes))
        except Exception:
            log.exception("No se pudo completar el flujo 3D %s. Salida: %s", trabajo.id, "\n".join(ultimos_mensajes))
        finally:
            with self.bloqueo:
                # La cancelación puede llegar mientras se comprueba el resultado.
                if trabajo.cancelar.is_set():
                    estado_final = "cancelado"
                    mensaje_final = "Cálculo cancelado. Puedes ajustar el objeto y volver a intentarlo."
                    resultado = None
                trabajo.estado = estado_final
                trabajo.mensaje = mensaje_final
                trabajo.resultado = resultado
                trabajo.fin = monotonic()
                if self.activo == trabajo.id:
                    self.activo = None
                self._limpiar()

    def cerrar(self):
        with self.bloqueo:
            self.cerrado = True
            trabajos = [trabajo for trabajo in self.trabajos.values() if trabajo.fin is None]
            for trabajo in trabajos:
                trabajo.cancelar.set()
        for trabajo in trabajos:
            if trabajo.hilo:
                # El supervisor confirma la salida del proceso y limpia sus archivos.
                trabajo.hilo.join()
