// Los cálculos usan las muestras originales; los huecos y valores ausentes no son ceros.
export const esNumero = valor => typeof valor === "number" && Number.isFinite(valor);
export const numeroInforme = (valor, decimales = 3) => esNumero(valor)
  ? valor.toLocaleString("es-ES", { maximumFractionDigits: decimales }) : "—";

export function resumirValores(valores = []) {
  let n = 0;
  let suma = 0;
  let minima = Infinity;
  let maxima = -Infinity;
  for (const valor of valores) {
    if (!esNumero(valor)) continue;
    n++;
    suma += valor;
    minima = Math.min(minima, valor);
    maxima = Math.max(maxima, valor);
  }
  return {
    n,
    media: n ? suma / n : null,
    minima: n ? minima : null,
    maxima: n ? maxima : null,
  };
}

// Calcula a partir de las muestras; cada origen conserva sus valores guardados y redondeos.
export function analizarMuestras(muestras = []) {
  const serie = campo => resumirValores(muestras.map(muestra => muestra[campo]));
  const resumen = campo => {
    const { media, maxima, minima } = serie(campo);
    return { media, maxima, minima };
  };
  const velocidad = resumen("velMs");
  return {
    velocidad: {
      ...velocidad,
      estabilidad: velocidad.maxima == null ? null : velocidad.maxima - velocidad.minima,
    },
    temperatura: resumen("tempC"),
    potencia: resumen("potPct"),
    tecnicos: {
      frecuenciaMedia: serie("frecHz").media,
      corrienteMedia: serie("corrA").media,
      rpmMedia: serie("rpm").media,
      presionMediaPa: serie("presionPa").media,
      caudalMedioM3s: serie("caudalM3s").media,
    },
  };
}

export function describirConsigna(medicion) {
  const consignas = [...new Set((medicion.muestras || []).map(m => m.consignaObjetivoPct).filter(esNumero))];
  if (consignas.length) return `${consignas.length > 1 ? "Varias: " : ""}${consignas.map(c => `${numeroInforme(c, 1)} %`).join(" / ")}`;
  if (!esNumero(medicion.objPotPct)) return "No documentada";
  // Sin duración prevista ni objetivos por muestra, solo consta una referencia general.
  return `${medicion.duracionPrevistaSeg == null ? "Referencia: " : ""}${numeroInforme(medicion.objPotPct, 1)} %`;
}

export function crearTrazas(muestras = []) {
  return Object.fromEntries([
    ["velocidad", "velMs"], ["caudal", "caudalM3s"], ["temperatura", "tempC"],
    ["potencia", "potPct"], ["presion", "presionPa"],
  ].map(([nombre, campo]) => [nombre, muestras.map(m => ({
    segundo: m.segundo, valor: m[campo] ?? null,
  }))]));
}

export function tramosEstables(muestras = []) {
  const tramos = [];
  // No colorear huecos de comunicación como si fueran lecturas estables.
  for (const segmento of prepararSerie(muestras.map(m => ({ segundo: m.segundo, valor: m.velMs, estable: m.flujoEstable })))) {
    let tramo = null;
    for (const m of segmento) {
      if (m.estable === true) {
        if (!tramo) { tramo = { inicio: m.segundo, fin: m.segundo }; tramos.push(tramo); }
        tramo.fin = m.segundo;
      } else tramo = null;
    }
  }
  return tramos;
}

export function cambiosConsigna(muestras = []) {
  return muestras.filter((m, i) => esNumero(m.consignaObjetivoPct) &&
    (!i || m.consignaObjetivoPct !== muestras[i - 1].consignaObjetivoPct))
    .map(m => ({ segundo: m.segundo, texto: `${numeroInforme(m.consignaObjetivoPct, 1)} %` }));
}

// Los cortes corresponden a datos ausentes o pausas; no se interpolan.
export function prepararSerie(datos = []) {
  const intervalos = datos.slice(1).map((p, i) => p.segundo - datos[i].segundo)
    .filter(d => esNumero(d) && d > 0).sort((a, b) => a - b);
  const intervalo = intervalos[Math.floor((intervalos.length - 1) / 2)] ?? 1;
  const segmentos = [];
  let actual = [], anterior = null;
  for (const punto of datos) {
    if (!esNumero(punto.segundo) || !esNumero(punto.valor)) {
      if (actual.length) segmentos.push(actual);
      actual = []; anterior = null; continue;
    }
    if (anterior && (punto.segundo < anterior.segundo ||
        punto.segundo - anterior.segundo > Math.max(intervalo * 3, 3))) {
      segmentos.push(actual); actual = [];
    }
    actual.push(punto); anterior = punto;
  }
  if (actual.length) segmentos.push(actual);
  return segmentos;
}

export function prepararGrafica({ nombre, datos }) {
  const datasets = prepararSerie(datos).map(segmento => ({
    label: nombre, pointRadius: segmento.length === 1 ? 3 : 0,
    data: segmento.map(p => ({ x: p.segundo, y: p.valor })),
  }));
  return {
    datasets,
    resumen: resumirValores(datos.filter(p => esNumero(p.segundo)).map(p => p.valor)),
    consultas: datasets.flatMap((d, datasetIndex) => d.data.map((p, index) => ({ ...p, datasetIndex, index }))).sort((a, b) => a.x - b.x),
  };
}
