from app.configuracion_tunel import TUNEL, interpolar_velocidad

from dataclasses import asdict, dataclass
from datetime import datetime
from threading import Lock

SECCION = TUNEL["geometria"]["seccionEnsayo"]
SIMULADOR = TUNEL["simulador"]
AMBIENTE = TUNEL["ambiente"]
AREA_SECCION_ENSAYO_M2 = SECCION["anchoM"] * SECCION["altoM"]
CALIBRACION = TUNEL["calibracion"]
DENSIDAD_AIRE = (AMBIENTE["densidadReferenciaKgM3"] if AMBIENTE["usarDensidadConstante"] else
                AMBIENTE["presionAtmosfericaPa"] / (AMBIENTE["constanteGasAireJKgK"] * (AMBIENTE["temperaturaC"] + 273.15)))


def calcular_velocidad_por_potencia(potencia: float) -> float:
    consigna = max(0.0, min(100.0, float(potencia or 0)))
    return interpolar_velocidad(consigna, CALIBRACION["velocidad"]["puntos"])


@dataclass
class EstadoTunel:
    encendido: bool
    potencia_objetivo: float
    potencia_aplicada: float
    velocidad_ms: float
    temperatura_c: float | None
    frecuencia_hz: float
    corriente_a: float
    rpm: int
    fuente: str
    actualizado_en: datetime
    presion_pa: float = 0
    caudal_m3s: float = 0
    velocidad_objetivo_ms: float = 0
    estabilidad_segundos: float = 0
    flujo_estable: bool = False
    tiempo_funcionamiento_segundos: int = 0


class ControladorTunelSimulado:
    def __init__(self):
        self._bloqueo = Lock()
        self._estable_desde = None
        self._inicio_marcha = None
        self._estado = EstadoTunel(
            encendido=False,
            potencia_objetivo=SIMULADOR["consignaInicialPct"],
            potencia_aplicada=0,
            velocidad_ms=0,
            temperatura_c=None,
            frecuencia_hz=0,
            corriente_a=0,
            rpm=0,
            fuente="simulado",
            actualizado_en=datetime.utcnow(),
        )

    def leer_estado(self) -> dict:
        with self._bloqueo:
            self._actualizar_lecturas()
            return asdict(self._estado)

    def aplicar_consigna(self, potencia_porcentaje: float) -> dict:
        with self._bloqueo:
            potencia = self._limitar_potencia(potencia_porcentaje)
            if potencia != self._estado.potencia_objetivo:
                self._estable_desde = None
            self._estado.potencia_objetivo = potencia

            # En simulacion no saltamos directamente a la potencia objetivo:
            # se aproxima con una rampa para parecerse al arranque del variador.
            self._actualizar_lecturas()
            return asdict(self._estado)

    def encender(self, potencia_porcentaje: float | None = None) -> dict:
        with self._bloqueo:
            if not self._estado.encendido:
                self._inicio_marcha = datetime.utcnow()
            if potencia_porcentaje is not None:
                self._estado.potencia_objetivo = self._limitar_potencia(potencia_porcentaje)

            self._estable_desde = None
            self._estado.encendido = True
            self._actualizar_lecturas()
            return asdict(self._estado)

    def apagar(self) -> dict:
        with self._bloqueo:
            self._estado.encendido = False
            # No forzamos la potencia aplicada a cero: el variador simulado
            # la reduce con la misma rampa que usa al acelerar.
            self._actualizar_lecturas()
            return asdict(self._estado)

    def leer_muestra(self) -> dict:
        with self._bloqueo:
            self._actualizar_lecturas()
            return {
                "instante": self._estado.actualizado_en,
                "velocidad_ms": self._estado.velocidad_ms,
                "temperatura_c": self._estado.temperatura_c,
                "potencia_porcentaje": self._estado.potencia_aplicada,
                "consigna_objetivo": self._estado.potencia_objetivo,
                "flujo_estable": self._estado.flujo_estable,
                "frecuencia_hz": self._estado.frecuencia_hz,
                "corriente_a": self._estado.corriente_a,
                "rpm": self._estado.rpm,
                "fuente": self._estado.fuente,
                "presion_pa": self._estado.presion_pa,
                "caudal_m3s": self._estado.caudal_m3s,
            }

    def _actualizar_lecturas(self) -> None:
        estado = self._estado
        ahora = datetime.utcnow()
        delta_seg = max(0, (ahora - estado.actualizado_en).total_seconds())

        objetivo = estado.potencia_objetivo
        if not estado.encendido:
            objetivo = 0

        paso_maximo = SIMULADOR["rampaPctPorSegundo"] * delta_seg

        if estado.potencia_aplicada < objetivo:
            estado.potencia_aplicada = min(objetivo, estado.potencia_aplicada + paso_maximo)
        elif estado.potencia_aplicada > objetivo:
            estado.potencia_aplicada = max(objetivo, estado.potencia_aplicada - paso_maximo)

        potencia = estado.potencia_aplicada
        frecuencia_maxima = SIMULADOR["frecuenciaMaximaHz"]
        estado.frecuencia_hz = round(potencia / 100 * frecuencia_maxima, 1)
        estado.velocidad_ms = round(calcular_velocidad_por_potencia(potencia), 3)
        estado.presion_pa = round(0.5 * DENSIDAD_AIRE * estado.velocidad_ms ** 2, 4)
        estado.caudal_m3s = round(AREA_SECCION_ENSAYO_M2 * estado.velocidad_ms, 4)

        fraccion = estado.frecuencia_hz / frecuencia_maxima
        estado.corriente_a = round(fraccion * SIMULADOR["corrienteMaximaA"], 1)
        estado.rpm = round(fraccion * SIMULADOR["rpmMaximas"])

        estado.velocidad_objetivo_ms = calcular_velocidad_por_potencia(estado.potencia_objetivo)
        diferencia = abs(estado.velocidad_ms - estado.velocidad_objetivo_ms)
        tolerancia = CALIBRACION["toleranciaEstabilidadMs"]
        estable = estado.encendido and estado.velocidad_objetivo_ms > 0 and diferencia <= tolerancia

        if estable:
            if self._estable_desde is None:
                self._estable_desde = ahora
            estado.estabilidad_segundos = max(0, (ahora - self._estable_desde).total_seconds())
        else:
            self._estable_desde = None
            estado.estabilidad_segundos = 0

        estado.flujo_estable = estado.estabilidad_segundos >= CALIBRACION["segundosEstabilidadRequeridos"]

        if estado.encendido and self._inicio_marcha:
            tiempo = (ahora - self._inicio_marcha).total_seconds()
            estado.tiempo_funcionamiento_segundos = max(0, int(tiempo))

        estado.actualizado_en = ahora

    @staticmethod
    def _limitar_potencia(valor: float) -> float:
        return max(0, min(100, round(float(valor), 1)))


controlador_tunel = ControladorTunelSimulado()
