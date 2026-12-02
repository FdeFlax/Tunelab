"""Un capturador por servidor; las peticiones consultan muestras ya confirmadas."""
import logging
from datetime import datetime
from threading import Event, RLock, Thread

from fastapi import HTTPException, Request
from sqlalchemy import func, select

from app.configuracion import configuracion
from app.control_tunel import CALIBRACION
from app.configuracion_tunel import TUNEL
from app.datos_api import MedicionRespuesta, MuestraRespuesta
from app.ensayos import exigir_nombre_medicion_disponible
from app.tablas import Ensayo, EstadoMedicion, EventoMedicion, Medicion, MuestraMedicion, UsoTunel

logger = logging.getLogger(__name__)


class CapturadorTunel:
    def __init__(self, controlador, sesiones, intervalo=None):
        self.controlador = controlador
        self.sesiones = sesiones
        self.intervalo = TUNEL["sensor"]["intervaloCapturaSegundos"] if intervalo is None else intervalo
        self.bloqueo = RLock()
        self.parada = Event()
        self.hilo = None
        self.activa_id = None
        self.error_pendiente = None

    @staticmethod
    def propietario(sesion, usuario_id):
        uso = sesion.get(UsoTunel, 1)
        if not uso or not uso.conectado or uso.usuario_id != usuario_id:
            raise HTTPException(409, "Conecta el tunel con tu usuario antes de operar.")
        return uso

    @staticmethod
    def evento(sesion, medicion, mensaje, tipo="info"):
        sesion.add(EventoMedicion(medicion_id=medicion.id, ensayo_id=medicion.ensayo_id,
                                 tipo=tipo, mensaje=mensaje))

    @staticmethod
    def cerrar_registro(sesion, medicion, estado=EstadoMedicion.finalizada):
        agregados = sesion.execute(select(
            func.avg(MuestraMedicion.velocidad_ms).label("velocidad_media"),
            func.max(MuestraMedicion.velocidad_ms).label("velocidad_maxima"),
            func.min(MuestraMedicion.velocidad_ms).label("velocidad_minima"),
            func.avg(MuestraMedicion.temperatura_c).label("temperatura_media"),
            func.avg(MuestraMedicion.potencia_porcentaje).label("potencia_media"),
            func.max(MuestraMedicion.instante).label("ultimo_instante"),
        ).where(MuestraMedicion.medicion_id == medicion.id)).one()
        medicion.velocidad_media = agregados.velocidad_media
        medicion.velocidad_maxima = agregados.velocidad_maxima
        medicion.velocidad_minima = agregados.velocidad_minima
        medicion.temperatura_media = agregados.temperatura_media
        medicion.potencia_media = agregados.potencia_media
        medicion.estado = estado
        if estado == EstadoMedicion.error:
            medicion.fecha_fin = agregados.ultimo_instante or medicion.fecha_inicio
        else:
            medicion.fecha_fin = datetime.utcnow()
        medicion.duracion_segundos = max(0, int((medicion.fecha_fin - medicion.fecha_inicio).total_seconds()))

    def recuperar_interrumpidas(self):
        with self.bloqueo, self.sesiones.begin() as sesion:
            for medicion in sesion.scalars(select(Medicion).where(
                Medicion.captura_clave.is_not(None), Medicion.estado == EstadoMedicion.en_curso
            )):
                self.cerrar_registro(sesion, medicion, EstadoMedicion.error)
                self.evento(sesion, medicion, "Captura interrumpida por reinicio del servidor; muestras conservadas.", "error")
            uso = sesion.get(UsoTunel, 1)
            if uso:
                uso.conectado, uso.usuario_id, uso.conectado_en = False, None, None

    def arrancar(self):
        self.recuperar_interrumpidas()
        self.parada.clear()
        self.hilo = Thread(target=self._bucle, name="captura-tunel", daemon=True)
        self.hilo.start()

    def cerrar(self):
        self.parada.set()
        if self.hilo:
            self.hilo.join(timeout=10)
            if self.hilo.is_alive():
                raise RuntimeError("El capturador no ha terminado; no liberar su bloqueo")
        with self.bloqueo:
            self.controlador.apagar()
            self.recuperar_interrumpidas()
            self.activa_id = None

    def _bucle(self):
        while not self.parada.wait(self.intervalo):
            self.tick()

    def tick(self):
        with self.bloqueo:
            try:
                self.controlador.leer_estado()
                if self.error_pendiente:
                    with self.sesiones.begin() as sesion:
                        medicion = sesion.get(Medicion, self.error_pendiente)
                        if medicion and medicion.estado == EstadoMedicion.en_curso:
                            self.cerrar_registro(sesion, medicion, EstadoMedicion.error)
                            self.evento(sesion, medicion, "Captura interrumpida por fallo de almacenamiento; muestras confirmadas conservadas.", "error")
                    self.error_pendiente = None
                if self.activa_id is None:
                    return

                terminar = None
                with self.sesiones.begin() as sesion:
                    medicion = sesion.get(Medicion, self.activa_id)
                    if not medicion or medicion.estado != EstadoMedicion.en_curso:
                        self.controlador.apagar()
                        self.activa_id = None
                        return

                    propietario = sesion.get(Ensayo, medicion.ensayo_id).usuario_id
                    self.propietario(sesion, propietario)
                    if not self.controlador.leer_estado()["encendido"]:
                        raise RuntimeError("El túnel se ha apagado durante la medición")
                    muestra = self.controlador.leer_muestra()
                    muestra.pop("fuente", None)
                    sesion.add(MuestraMedicion(medicion_id=medicion.id, **muestra))
                    medicion.duracion_segundos = max(0, int((muestra["instante"] - medicion.fecha_inicio).total_seconds()))
                    if (medicion.duracion_prevista_segundos is not None
                            and medicion.duracion_segundos >= medicion.duracion_prevista_segundos):
                        terminar = (propietario, medicion.id)

                # La última muestra debe estar confirmada antes de calcular el resumen.
                if terminar:
                    self.detener(*terminar, estado_final=EstadoMedicion.finalizada)
            except Exception:
                self.error_pendiente = self.activa_id or self.error_pendiente
                self.activa_id = None
                self.controlador.apagar()
                logger.exception("Captura detenida: fallo al adquirir o guardar una muestra")

    def _estado(self, sesion, usuario_id, captura_id=None):
        estado = self.controlador.leer_estado()
        consulta = select(Medicion).join(Ensayo).where(
            Ensayo.usuario_id == usuario_id, Medicion.captura_clave.is_not(None),
        )
        if captura_id is not None:
            consulta = consulta.where(Medicion.id == captura_id)
        medicion = sesion.scalar(consulta.order_by(Medicion.id.desc()).limit(1))
        if medicion:
            estado["captura"] = MedicionRespuesta.model_validate(medicion).model_dump()
            estado["total_muestras"] = sesion.scalar(select(func.count(MuestraMedicion.id)).where(
                MuestraMedicion.medicion_id == medicion.id))
        else:
            estado["captura"] = None
            estado["total_muestras"] = 0
        estado["error_captura"] = None
        if self.error_pendiente:
            estado["error_captura"] = "No se pudo guardar; captura detenida. Recuperando el estado del registro."
        return estado

    def estado(self, usuario_id, captura_id=None):
        with self.bloqueo, self.sesiones() as sesion:
            return self._estado(sesion, usuario_id, captura_id)

    def iniciar(self, usuario_id, datos):
        with self.bloqueo:
            arrancando = False
            identificador = None
            try:
                with self.sesiones.begin() as sesion:
                    # Validar la solicitud antes de encender el simulador.
                    ensayo = sesion.get(Ensayo, datos.ensayo_id)
                    if not ensayo or ensayo.usuario_id != usuario_id:
                        raise HTTPException(404, "Ensayo no encontrado")
                    anterior = sesion.scalar(select(Medicion).where(Medicion.captura_clave == str(datos.clave)))
                    if anterior:
                        if (anterior.ensayo_id != ensayo.id or anterior.nombre != datos.nombre
                                or float(anterior.potencia_objetivo) != datos.consigna
                                or anterior.duracion_prevista_segundos != datos.duracion_segundos):
                            raise HTTPException(409, "Esta clave pertenece a otra solicitud de medición")
                        return self._estado(sesion, usuario_id, anterior.id)
                    self.propietario(sesion, usuario_id)
                    if self.activa_id or self.error_pendiente:
                        raise HTTPException(409, "Ya hay una captura activa o pendiente de recuperar")
                    exigir_nombre_medicion_disponible(sesion, ensayo.id, datos.nombre)
                    total = sesion.scalar(select(func.count(Medicion.id)).where(Medicion.ensayo_id == ensayo.id))
                    if total >= configuracion.limite_mediciones_por_ensayo:
                        raise HTTPException(409, "Este ensayo ha alcanzado el límite de mediciones")
                    if self.controlador.leer_estado()["fuente"] != "simulado":
                        raise HTTPException(409, "La medición está disponible para el simulador del servidor")

                    arrancando = True
                    self.controlador.encender(0)
                    estado = self.controlador.aplicar_consigna(datos.consigna)
                    self.controlador.iniciar_medicion()
                    medicion = Medicion(
                        ensayo_id=ensayo.id,
                        nombre=datos.nombre,
                        captura_clave=str(datos.clave),
                        estado=EstadoMedicion.en_curso,
                        fecha_inicio=datetime.utcnow(),
                        duracion_segundos=0,
                        duracion_prevista_segundos=datos.duracion_segundos,
                        potencia_objetivo=datos.consigna,
                        velocidad_objetivo=estado["velocidad_objetivo_ms"],
                        fuente=estado["fuente"],
                        calibracion_version=CALIBRACION["version"],
                    )
                    sesion.add(medicion)
                    sesion.flush()
                    identificador = medicion.id
                    muestra = self.controlador.leer_muestra()
                    muestra.pop("fuente", None)
                    sesion.add(MuestraMedicion(medicion_id=identificador, **muestra))
                    self.evento(sesion, medicion,
                        f"Medición iniciada: {datos.consigna:g}%, duración de {datos.duracion_segundos} s.")
            except Exception:
                if arrancando:
                    self.controlador.apagar()
                    self.error_pendiente = identificador
                raise
            self.activa_id = identificador
            return self.estado(usuario_id, identificador)

    def detener(self, usuario_id, medicion_id, estado_final=EstadoMedicion.cancelada):
        with self.bloqueo:
            try:
                with self.sesiones.begin() as sesion:
                    medicion = sesion.scalar(select(Medicion).join(Ensayo).where(
                        Medicion.id == medicion_id, Ensayo.usuario_id == usuario_id,
                        Medicion.captura_clave.is_not(None)))
                    if not medicion:
                        raise HTTPException(404, "Captura no encontrada")
                    if medicion.estado == EstadoMedicion.en_curso:
                        self.propietario(sesion, usuario_id)
                        if self.error_pendiente:
                            raise HTTPException(503, "El guardado esta pendiente de recuperar")
                        if self.activa_id != medicion.id:
                            raise HTTPException(409, "La captura no esta activa en este servidor")
                        self.controlador.apagar()
                        self.cerrar_registro(sesion, medicion, estado_final)
                        mensaje = "Medición completada." if estado_final == EstadoMedicion.finalizada else "Medición detenida; muestras parciales conservadas."
                        self.evento(sesion, medicion, mensaje)
                if self.activa_id == medicion_id:
                    self.activa_id = None
            except HTTPException:
                raise
            except Exception:
                if self.activa_id == medicion_id:
                    self.error_pendiente, self.activa_id = medicion_id, None
                    self.controlador.apagar()
                raise
            return self.estado(usuario_id, medicion_id)

    def apagar(self, usuario_id, forzar=False):
        with self.bloqueo:
            with self.sesiones() as sesion:
                uso = sesion.get(UsoTunel, 1)
                propietario = uso.usuario_id if uso and uso.conectado else None
                if propietario is not None and propietario != usuario_id and not forzar:
                    raise HTTPException(409, "El tunel esta ocupado por otro usuario")
            self.controlador.apagar()
            if self.activa_id:
                self.detener(propietario, self.activa_id)
            with self.sesiones.begin() as sesion:
                uso = sesion.get(UsoTunel, 1)
                if uso:
                    uso.conectado, uso.usuario_id, uso.conectado_en = False, None, None
            return self.estado(usuario_id)

    def muestras(self, usuario_id, medicion_id, despues_de):
        with self.sesiones() as sesion:
            medicion = sesion.scalar(select(Medicion).join(Ensayo).where(
                Medicion.id == medicion_id, Ensayo.usuario_id == usuario_id))
            if not medicion:
                raise HTTPException(404, "Captura no encontrada")
            return [MuestraRespuesta.model_validate(m).model_dump() for m in sesion.scalars(
                select(MuestraMedicion).where(MuestraMedicion.medicion_id == medicion_id,
                    MuestraMedicion.id > despues_de).order_by(MuestraMedicion.id).limit(1000))]


def obtener_capturador(request: Request):
    capturador = getattr(request.app.state, "capturador", None)
    if capturador is None:
        raise HTTPException(503, "El capturador del servidor no esta disponible")
    return capturador
