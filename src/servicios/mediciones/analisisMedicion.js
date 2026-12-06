export function esNumero(valor) {
  return typeof valor === "number" && Number.isFinite(valor);
}

export function numeroInforme(valor, decimales = 3) {
  if (!esNumero(valor)) {
    return "—";
  }

  return valor.toLocaleString("es-ES", {
    maximumFractionDigits: decimales
  });
}

export function resumirValores(valores = []) {
  let n = 0;
  let suma = 0;
  let minima = Infinity;
  let maxima = -Infinity;
  for (const valor of valores) {
    if (!esNumero(valor)) {
      continue;
    }
    n++;
    suma += valor;
    if (valor < minima) {
      minima = valor;
    }
    if (valor > maxima) {
      maxima = valor;
    }
  }
  if (n === 0) {
    return {
      n: 0,
      media: null,
      minima: null,
      maxima: null
    };
  }
  const media = suma / n;
  return { n: n,
    media: media,
    minima: minima,
    maxima: maxima
  };
}

export function analizarMuestras(muestras = []) {
  function serie(campo) {
    const valores = [];
    for (const muestra of muestras) {
      valores.push(muestra[campo]);
    }
    return resumirValores(valores);
  }

  function resumen(campo) {
    const resultado = serie(campo);
    return {
      media: resultado.media,
      maxima: resultado.maxima,
      minima: resultado.minima
    };
  }

  const velocidad = resumen("velms");
  let estabilidad = null;

  if (velocidad.maxima !== null) {
    estabilidad = velocidad.maxima - velocidad.minima;
  }
  velocidad.estabilidad = estabilidad;
  return {
    velocidad: velocidad,
    temperatura: resumen("tempc"),
    potencia: resumen("potpct"),

    tecnicos: {
      frecuenciaMedia: serie("frechz").media,
      corrienteMedia: serie("corra").media,
      rpmMedia: serie("rpm").media,
      presionMediaPa: serie("presionpa").media,
      caudalMedioM3s: serie("caudalm3s").media
    }
  };
}

export function describirConsigna(medicion) {
  const muestras = medicion.muestras || [];
  const consignas = new Set();

  for (const muestra of muestras) {
    const consigna = muestra.consignaobjetivopct;

    if (esNumero(consigna)) {
      consignas.add(consigna);
    }
  }

  if (consignas.size > 0) {
    const textos = [];

    for (const consigna of consignas) {
      textos.push(numeroInforme(consigna, 1) + " %");
    }

    let texto = textos.join(" / ");

    if (consignas.size> 1) {
      texto= "Varias: "+ texto;
    }

    return texto;
  }

  if (!esNumero(medicion.objPotPct)) {
    return "No documentada";
  }

  let texto= numeroInforme(medicion.objPotPct, 1) + " %";
  if (medicion.duracionPrevistaSeg == null) {
    texto= "Referencia: " + texto;
  }
  return texto;
}

export function crearTrazas(muestras = []) {
  const campos= {
    velocidad: "velms",
    caudal: "caudalm3s",
    temperatura: "tempc",
    potencia: "potpct",
    presion: "presionpa"
  };

  const trazas = {};

  for (const nombre of Object.keys(campos)) {
    const campo = campos[nombre];
    trazas[nombre] = [];

    for (const muestra of muestras) {
      let valor = muestra[campo];

      if (valor === undefined) {
        valor = null;
      }

      trazas[nombre].push({
        segundo: muestra.segundo,
        valor: valor
      });
    }
  }

  return trazas;
}

export function tramosEstables(muestras = []) {
  const datos = [];
  const tramos = [];
  for (const muestra of muestras) {
    datos.push({
      segundo: muestra.segundo,
      valor: muestra.velms,
      estable: muestra.flujoestable
    });
  }
  const segmentos = prepararSerie(datos);
  for (const segmento of segmentos) {
    let tramo = null;
    for (const muestra of segmento) {
      if (muestra.estable === true) {
        if (tramo === null) {
          tramo = {
            inicio: muestra.segundo,
            fin: muestra.segundo
          };
          tramos.push(tramo);
        }
        tramo.fin = muestra.segundo;
      } else {
        tramo = null;
      }
    }
  }
  return tramos;
}

export function cambiosConsigna(muestras = []) {
  const cambios = [];
  for (let i = 0; i < muestras.length; i++) {
    const muestra = muestras[i];
    const consigna = muestra.consignaobjetivopct;
    if (!esNumero(consigna)) {
      continue;
    }
    if (i > 0) {
      const consignaAnterior = muestras[i - 1].consignaobjetivopct;
      if (consigna === consignaAnterior) {
        continue;
      }
    }
    cambios.push({
      segundo: muestra.segundo,
      texto: numeroInforme(consigna, 1) + " %"
    });
  }
  return cambios;
}

export function prepararSerie(datos = []) {
  const intervalos = [];

  for (let i = 1; i < datos.length; i++) {
    const diferencia = datos[i].segundo - datos[i - 1].segundo;
    if (esNumero(diferencia) && diferencia > 0) {
      intervalos.push(diferencia);
    }
  }
  intervalos.sort((a, b) => a - b);
  let intervalo = 1;

  if (intervalos.length > 0) {
    const indiceCentral = Math.floor((intervalos.length - 1) / 2);
    intervalo = intervalos[indiceCentral];
  }

  const limiteHueco = Math.max(intervalo * 3, 3);
  const segmentos = [];
  let actual = [];
  let anterior = null;

  for (const punto of datos) {
    if (!esNumero(punto.segundo) || !esNumero(punto.valor)) {
      if (actual.length > 0) {
        segmentos.push(actual);
      }
      actual = [];
      anterior = null;
      continue;
    }
    if (anterior !== null) {
      const diferencia = punto.segundo - anterior.segundo;
      if (diferencia < 0 || diferencia > limiteHueco) {
        segmentos.push(actual);
        actual = [];
      }
    }
    actual.push(punto);
    anterior = punto;
  }
  if (actual.length > 0) {
    segmentos.push(actual);
  }
  return segmentos;
}

export function prepararGrafica({ nombre, datos }) {
  const segmentos = prepararSerie(datos);
  const datasets = [];
  const consultas = [];
  const valores = [];

  for (const segmento of segmentos) {
    const puntos = [];
    let radio = 0;
    if (segmento.length === 1) {
      radio = 3;
    }
    const datasetIndex = datasets.length;
    for (const punto of segmento) {
      const index = puntos.length;
      puntos.push({
        x: punto.segundo,
        y: punto.valor
      });
      consultas.push({
        x: punto.segundo,
        y: punto.valor,
        datasetIndex: datasetIndex,
        index: index
      });
    }

    datasets.push({
      label: nombre,
      pointRadius: radio,
      data: puntos
    });
  }

  for (const punto of datos) {
    if (esNumero(punto.segundo)) {
      valores.push(punto.valor);
    }
  }

  consultas.sort((a, b) => a.x - b.x);

  return {
    datasets: datasets,
    resumen: resumirValores(valores),
    consultas: consultas
  };
}