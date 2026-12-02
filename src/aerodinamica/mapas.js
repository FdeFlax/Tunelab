const COLORES = [[36, 76, 141], [39, 167, 187], [133, 205, 181], [246, 223, 108], [237, 133, 81], [178, 59, 69]];
export const gradienteRapidez = `linear-gradient(to right, ${COLORES.map(color => `rgb(${color.join(',')})`).join(',')})`;

export function colorRapidez(velocidad, maximo) {
  if (velocidad === null) return [37, 55, 72, 255];
  if (!Number.isFinite(velocidad) || velocidad < 0 || !Number.isFinite(maximo) || maximo <= 0) {
    throw new Error('El mapa contiene una rapidez o escala inválida.');
  }
  const posicionColor = Math.min(1, velocidad / maximo) * (COLORES.length - 1);
  const indiceInicial = Math.min(COLORES.length - 2, Math.floor(posicionColor));
  const fraccion = posicionColor - indiceInicial;
  const colorInicial = COLORES[indiceInicial];
  const colorFinal = COLORES[indiceInicial + 1];
  const canales = [];
  for (let canal = 0; canal < 3; canal++) {
    const diferencia = colorFinal[canal] - colorInicial[canal];
    canales.push(Math.round(colorInicial[canal] + diferencia * fraccion));
  }
  return [...canales, 255];
}

export function pixelesPlano(plano) {
  const { width: ancho, height: alto, speed_ms: velocidades, escalaMaxMs } = plano;
  const dimensionesValidas = Number.isInteger(ancho) && Number.isInteger(alto) &&
    ancho >= 2 && alto >= 2 && ancho * alto <= 2000000;
  const filasCompletas = Array.isArray(velocidades) && velocidades.length === alto &&
    velocidades.every(fila => Array.isArray(fila) && fila.length === ancho);
  if (!dimensionesValidas || !filasCompletas) {
    throw new Error('El mapa recibido está incompleto.');
  }

  const pixeles = new Uint8ClampedArray(ancho * alto * 4);
  for (let fila = 0; fila < alto; fila++) {
    // El origen del canvas está arriba; la primera fila del plano está abajo.
    const filaImagen = alto - 1 - fila;
    for (let columna = 0; columna < ancho; columna++) {
      const color = colorRapidez(velocidades[fila][columna], escalaMaxMs);
      const inicioPixel = (filaImagen * ancho + columna) * 4;
      pixeles.set(color, inicioPixel);
    }
  }
  return pixeles;
}

export function pintarPlano(canvas, plano) {
  const pixeles = pixelesPlano(plano);
  canvas.width = plano.width;
  canvas.height = plano.height;
  canvas.style.setProperty('aspect-ratio', `${plano.width}/${plano.height}`);
  canvas.getContext('2d').putImageData(new ImageData(pixeles, plano.width, plano.height), 0, 0);
}
