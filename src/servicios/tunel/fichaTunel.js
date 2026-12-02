import CONFIGURACION_TUNEL from "../../../shared/tunel.json" with { type: 'json' };

export const FICHA_TUNEL_ACTIVO = CONFIGURACION_TUNEL;

function redondear(valor, decimales = 3) {
  return Number(Number(valor || 0).toFixed(decimales));
}

export function calcularAreaRectangular(anchoM, altoM) {
  const ancho = Number(anchoM) || 0;
  const alto = Number(altoM) || 0;
  return ancho > 0 && alto > 0 ? ancho * alto : 0;
}

export function obtenerAreaSeccionEnsayo(ficha = FICHA_TUNEL_ACTIVO) {
  const seccion = ficha.geometria.seccionEnsayo;
  return calcularAreaRectangular(seccion.anchoM, seccion.altoM);
}

export function calcularRelacionContraccion(ficha = FICHA_TUNEL_ACTIVO) {
  const entrada = ficha.geometria.camaraEstabilizacion;
  const areaEntrada = calcularAreaRectangular(entrada.anchoM, entrada.altoM);
  const areaSalida = obtenerAreaSeccionEnsayo(ficha);
  return areaSalida > 0 ? redondear(areaEntrada / areaSalida, 2) : 0;
}

export function obtenerVelocidadMaximaCalibrada(ficha = FICHA_TUNEL_ACTIVO) {
  return Math.max(
    0,
    ...ficha.calibracion.velocidad.puntos.map((punto) => Number(punto.velocidadMs) || 0)
  );
}

export function calcularDensidadAire({
  temperaturaC = FICHA_TUNEL_ACTIVO.ambiente.temperaturaC,
  presionAtmosfericaPa = FICHA_TUNEL_ACTIVO.ambiente.presionAtmosfericaPa,
  constanteGasAireJKgK = FICHA_TUNEL_ACTIVO.ambiente.constanteGasAireJKgK,
  usarDensidadConstante = FICHA_TUNEL_ACTIVO.ambiente.usarDensidadConstante,
  densidadReferenciaKgM3 = FICHA_TUNEL_ACTIVO.ambiente.densidadReferenciaKgM3,
} = {}) {
  if (usarDensidadConstante) {
    return Number(densidadReferenciaKgM3) || FICHA_TUNEL_ACTIVO.ambiente.densidadReferenciaKgM3;
  }

  const temperaturaK = Number(temperaturaC) + 273.15;

  if (temperaturaK <= 0 || !Number.isFinite(temperaturaK)) {
    return FICHA_TUNEL_ACTIVO.ambiente.densidadReferenciaKgM3;
  }

  return Number(presionAtmosfericaPa) / (Number(constanteGasAireJKgK) * temperaturaK);
}

export function calcularPresionDinamica(velocidadMs, densidadKgM3 = FICHA_TUNEL_ACTIVO.ambiente.densidadReferenciaKgM3) {
  const velocidad = Math.max(0, Number(velocidadMs) || 0);
  return 0.5 * densidadKgM3 * velocidad ** 2;
}

export function calcularCaudalVolumetrico(areaM2, velocidadMs) {
  return Math.max(0, Number(areaM2) || 0) * Math.max(0, Number(velocidadMs) || 0);
}

export function calcularCaudalMaximoM3s(ficha = FICHA_TUNEL_ACTIVO) {
  return calcularCaudalVolumetrico(obtenerAreaSeccionEnsayo(ficha), obtenerVelocidadMaximaCalibrada(ficha));
}

export function calcularMagnitudesDerivadas({
  velocidadMs,
  ficha = FICHA_TUNEL_ACTIVO,
  temperaturaC = ficha.ambiente.temperaturaC,
  presionAtmosfericaPa = ficha.ambiente.presionAtmosfericaPa,
} = {}) {
  const areaEnsayo = obtenerAreaSeccionEnsayo(ficha);
  const densidad = calcularDensidadAire({
    ...ficha.ambiente,
    temperaturaC,
    presionAtmosfericaPa,
  });
  const velocidad = Math.max(0, Number(velocidadMs) || 0);
  const caudalM3s = calcularCaudalVolumetrico(areaEnsayo, velocidad);
  return {
    caudalM3s: redondear(caudalM3s, ficha.sensor.visualizacion.decimalesCaudal),
    presionDinamicaPa: redondear(calcularPresionDinamica(velocidad, densidad), 2),
  };
}
