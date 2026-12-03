"""Un proceso de cálculo por instalación; resultados temporales separados por usuario."""
from dataclasses import dataclass, field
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
CADUCIDAD_RESULTADO_SEGUNDOS = 60


class FlujoOcupado(Exception):
    pass


@dataclass
class Trabajo:
    id: str
    usuario: int
    creado: float = field(default_factory=monotonic)
    estado: str = "recibiendo"
    mensaje: str = "Recibiendo la geometría…"
    fin: float | None = None
    modelo: str = MODELO
    parametros: dict = field(default_factory=lambda: FLUJO)
    resultado: dict | None = None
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

    def _limpiar(self, usuario_que_inicia=None):
        # Se limpia al atender solicitudes y al terminar un cálculo, sin temporizadores.
        for id, trabajo in list(self.trabajos.items()):
            if trabajo.fin is None:
                continue
            caducado = monotonic() - trabajo.fin >= CADUCIDAD_RESULTADO_SEGUNDOS
            sustituido = trabajo.usuario == usuario_que_inicia
            demasiados = len(self.trabajos) >= 9
            if caducado or sustituido or demasiados:
                del self.trabajos[id]

    def ocupado(self):
        with self.bloqueo:
            self._limpiar()
            return self.activo is not None

    def reservar(self, usuario):
        with self.bloqueo:
            if self.cerrado or self.activo is not None:
                raise FlujoOcupado("Hay otro cálculo en marcha. Espera a que termine antes de iniciar uno nuevo.")
            self._limpiar(usuario_que_inicia=usuario)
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

    def _publico(self, trabajo):
        return {
            "id": trabajo.id,
            "estado": trabajo.estado,
            "mensaje": trabajo.mensaje,
            # Se conserva el campo de la API, sin progreso intermedio.
            "paso": trabajo.parametros['pasos'] if trabajo.estado == "completado" else 0,
            "pasos": trabajo.parametros['pasos'],
            "segundos": round((trabajo.fin or monotonic()) - trabajo.creado, 1),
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
            self._limpiar()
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
            trabajo.estado = "calculando"
            trabajo.mensaje = "Calculando flujo…"
            trabajo.hilo = threading.Thread(target=self._ejecutar, args=(trabajo, datos, str(python)), daemon=True)
            trabajo.hilo.start()
            return self._publico(trabajo)

    def _ejecutar(self, trabajo, datos, python):
        salida_motor = ""
        estado_final = "error"
        mensaje_final = "El motor no ha podido terminar el cálculo."
        resultado = None
        try:
            self.temporales.mkdir(parents=True, exist_ok=True)
            # Las rutas las crea el servidor; no se ejecutan nombres ni comandos del usuario.
            with TemporaryDirectory(prefix="caso-", dir=self.temporales) as directorio:
                entrada = Path(directorio) / "geometria.bin"
                salida = Path(directorio) / "mapas.json"
                registro = Path(directorio) / "motor.log"
                entrada.write_bytes(datos)
                comando = [python, str(self.raiz / "scripts/calcular-flujo3d.py"), "--input", str(entrada),
                           "--output", str(salida), "--modelo-esperado", trabajo.modelo,
                           "--consigna", str(trabajo.parametros['consignaPct'])]
                entorno = {**os.environ, "PYTHONUTF8": "1", "PYTHONUNBUFFERED": "1", "OMP_NUM_THREADS": "2", "OPENBLAS_NUM_THREADS": "2"}
                # El proceso escribe directamente al archivo; no hay una tubería ni un hilo lector.
                with registro.open("w+b") as archivo_registro:
                    with subprocess.Popen(comando, cwd=self.raiz, env=entorno, stdout=archivo_registro, stderr=subprocess.STDOUT,
                                          creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0) as proceso:
                        tiempo_limite = monotonic() + self.tiempo_maximo_segundos
                        tiempo_agotado = False
                        try:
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
                    # Se lee solo el final del registro para acotar el uso de memoria.
                    archivo_registro.seek(0, os.SEEK_END)
                    archivo_registro.seek(max(0, archivo_registro.tell() - 60_000))
                    salida_motor = archivo_registro.read().decode("utf-8", errors="replace")
                    if not trabajo.cancelar.is_set():
                        if tiempo_agotado:
                            mensaje_final = f"El cálculo ha superado el límite de {self.tiempo_maximo_segundos:g} segundos y se ha detenido. Prueba una geometría más sencilla."
                        elif salida.is_file() and salida.stat().st_size < MAX_RESULTADO_BYTES:
                            respuesta = json.loads(salida.read_text(encoding="utf-8"))
                            if proceso.returncode == 0:
                                resultado = validar_resultado(respuesta, trabajo.parametros)
                                estado_final = "completado"
                                mensaje_final = "Mapas de flujo calculados."
                            elif isinstance(respuesta, dict) and isinstance(respuesta.get("error"), str):
                                mensaje_final = respuesta["error"][:500] or mensaje_final
                        if estado_final == "error":
                            log.warning("Flujo 3D %s fallido: %s", trabajo.id, salida_motor)
        except Exception:
            log.exception("No se pudo completar el flujo 3D %s. Salida: %s", trabajo.id, salida_motor)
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
