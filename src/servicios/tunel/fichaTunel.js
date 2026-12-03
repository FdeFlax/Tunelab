import CONFIGURACION_TUNEL from "../../../shared/tunel.json" with { type: 'json' };

export const FICHA_TUNEL_ACTIVO = CONFIGURACION_TUNEL;

function calcularAreaRectangular(anchoM, altoM) {
  const ancho = Number(anchoM) || 0;
  const alto = Number(altoM) || 0;
  return ancho > 0 && alto > 0 ? ancho * alto : 0;
}

function obtenerAreaSeccionEnsayo() {
  const seccion = FICHA_TUNEL_ACTIVO.geometria.seccionEnsayo;
  return calcularAreaRectangular(seccion.anchoM, seccion.altoM);
}

export function calcularRelacionContraccion() {
  const entrada = FICHA_TUNEL_ACTIVO.geometria.camaraEstabilizacion;
  const areaEntrada = calcularAreaRectangular(entrada.anchoM, entrada.altoM);
  const areaSalida = obtenerAreaSeccionEnsayo();
  return areaSalida > 0 ? Number((areaEntrada / areaSalida).toFixed(2)) : 0;
}

export function obtenerVelocidadMaximaCalibrada() {
  return Math.max(
    0,
    ...FICHA_TUNEL_ACTIVO.calibracion.velocidad.puntos.map((punto) => Number(punto.velocidadMs) || 0)
  );
}

export function calcularCaudalMaximoM3s() {
  return obtenerAreaSeccionEnsayo() * obtenerVelocidadMaximaCalibrada();
}
