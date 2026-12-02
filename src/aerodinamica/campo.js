// X: dirección del flujo; Y: altura; Z: ancho.
export const ORIENTACIONES = Object.freeze({
  vertical: { nombre: 'Vertical', normal: 2, u: 0, v: 1, eje: 'ancho' },
  horizontal: { nombre: 'Horizontal', normal: 1, u: 0, v: 2, eje: 'altura' },
  transversal: { nombre: 'Transversal', normal: 0, u: 2, v: 1, eje: 'longitud' },
});

export function leerCampo(volumen, configuracion) {
  const { malla, origenCm: origen, pasoCm: paso } = configuracion;
  const entradaMs = configuracion.aire?.velocidadMs;
  // Umbral visual común: desde 20 m/s se usa el rojo, sin limitar los datos.
  const escalaMaxMs = 20;
  if (!Number.isFinite(entradaMs) || entradaMs <= 0) {
    throw new Error('Falta la velocidad de entrada del mapa.');
  }

  const totalPuntos = malla.reduce((total, cantidad) => total * cantidad, 1);
  const bytesEsperados = totalPuntos * 4; // Cada float32 ocupa cuatro bytes.
  const longitudBase64 = 4 * Math.ceil(bytesEsperados / 3);
  const mallaCompatible = Array.isArray(volumen?.malla) && volumen.malla.length === 3 &&
    volumen.malla.every((cantidad, eje) => cantidad === malla[eje]);
  const origenCompatible = Array.isArray(volumen?.origen_cm) && volumen.origen_cm.length === 3 &&
    volumen.origen_cm.every((coordenada, eje) => coordenada === origen[eje]);
  const datosCompletos = typeof volumen?.datos === 'string' && volumen.datos.length === longitudBase64;
  if (volumen?.formato !== 'rapidez-f32le-xyz-v1' || volumen.paso_cm !== paso ||
      !mallaCompatible || !origenCompatible || !datosCompletos) {
    throw new Error('El volumen recibido está incompleto o no es compatible.');
  }

  const textoBinario = atob(volumen.datos);
  if (textoBinario.length !== bytesEsperados) {
    throw new Error('El volumen recibido está incompleto.');
  }
  const bytes = Uint8Array.from(textoBinario, caracter => caracter.charCodeAt(0));
  const vista = new DataView(bytes.buffer);
  const velocidades = new Float32Array(totalPuntos);
  for (let indice = 0; indice < totalPuntos; indice++) {
    const rapidezRelativa = vista.getFloat32(indice * 4, true);
    const esSolido = rapidezRelativa === -1;
    if (!Number.isFinite(rapidezRelativa) || (!esSolido && (rapidezRelativa < 0 || rapidezRelativa > 15))) {
      throw new Error('El volumen contiene valores inválidos.');
    }
    // El servidor entrega U/Uentrada. -1 identifica el interior del objeto.
    if (esSolido) {
      velocidades[indice] = -1;
    } else {
      velocidades[indice] = rapidezRelativa * entradaMs;
    }
  }
  return { shape: malla, origin: origen, step: paso, values: velocidades, escalaMaxMs };
}

export function limitesPlano(campo, orientacion) {
  const ejes = ORIENTACIONES[orientacion];
  if (!ejes) throw new Error('Orientación de plano desconocida.');
  const minimo = campo.origin[ejes.normal];
  const maximo = minimo + (campo.shape[ejes.normal] - 1) * campo.step;
  return { min: minimo, max: maximo, step: campo.step };
}

export function cortarCampo(campo, orientacion, posicion) {
  const { min: minimo, max: maximo, step: paso } = limitesPlano(campo, orientacion);
  const indiceExacto = (posicion - minimo) / paso;
  const indicePlano = Math.round(indiceExacto);
  const fueraDeLimites = posicion < minimo - 1e-7 || posicion > maximo + 1e-7;
  const entrePuntos = Math.abs(indiceExacto - indicePlano) > 1e-7;
  if (!Number.isFinite(posicion) || fueraDeLimites || entrePuntos) {
    throw new Error('El plano debe coincidir con una posición de la malla.');
  }

  const ejes = ORIENTACIONES[orientacion];
  const ancho = campo.shape[ejes.u];
  const alto = campo.shape[ejes.v];
  const puntosY = campo.shape[1];
  const puntosZ = campo.shape[2];
  const coordenadas = [0, 0, 0];
  coordenadas[ejes.normal] = indicePlano;
  const velocidades = [];
  for (let fila = 0; fila < alto; fila++) {
    coordenadas[ejes.v] = fila;
    const velocidadesFila = [];
    for (let columna = 0; columna < ancho; columna++) {
      coordenadas[ejes.u] = columna;
      const [x, y, z] = coordenadas;
      // En el array avanza primero Z, después Y y finalmente X.
      const inicioSeccionX = x * puntosY * puntosZ;
      const inicioFilaY = y * puntosZ;
      const indiceVolumen = inicioSeccionX + inicioFilaY + z;
      const velocidad = campo.values[indiceVolumen];
      velocidadesFila.push(velocidad === -1 ? null : velocidad);
    }
    velocidades.push(velocidadesFila);
  }
  return {
    width: ancho,
    height: alto,
    speed_ms: velocidades,
    escalaMaxMs: campo.escalaMaxMs,
    orientation: orientacion,
    position: posicion,
    widthCm: (ancho - 1) * paso,
    heightCm: (alto - 1) * paso,
  };
}
