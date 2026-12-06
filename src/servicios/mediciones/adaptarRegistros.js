import {formatearfecha,formatearhora,formatearfyh,redondear} from "../formato.js";

import { analizarMuestras } from "./analisisMedicion.js";

function numero(valor) {
  if (valor == null) {
    return null;
  }
  return Number(valor);
}


function redondearOpcional(valor) {
  if (valor == null) {
    return null;
  }
  return redondear(valor);
}

function valorPorDefecto(valor, alternativa = null) {
  if (valor == null) {
    return alternativa;
  }
  return valor;
}


function resumirSerie(calculado, media, maxima, minima) {
  if (media == null) {
    media = calculado.media;
  }
  if (maxima == null) {
    maxima = calculado.maxima;
  }
  if (minima == null) {
    minima = calculado.minima;
  }

  return {media: redondearOpcional(media),
    maxima: redondearOpcional(maxima),
    minima: redondearOpcional(minima)};
}


export function instanteApiMs(valor) {
  if (!valor) {
    return NaN;
  }
  const tieneZonaHoraria = /(?:Z|[+-]\d{2}:\d{2})$/.test(valor);
  if (tieneZonaHoraria) {
    return Date.parse(valor);
  }
  return Date.parse(valor + "Z");
}


function convertirMedicion(medicion, muestrasApi, docente) {
  if (!medicion) {
    return null;
  }
  let fechaInicio = medicion.fecha_inicio;

  if (!fechaInicio && muestrasApi.length > 0) {
    fechaInicio = muestrasApi[0].instante;
  }
  const inicio = instanteApiMs(fechaInicio);
  const muestras = [];

  for (let indice = 0; indice < muestrasApi.length; indice++) {
    const muestra = muestrasApi[indice];
    let segundo = indice + 1;

    if (Number.isFinite(inicio) && muestra.instante) {
      const instante = instanteApiMs(muestra.instante);
      const diferencia = (instante - inicio) / 1000;
      segundo = Math.max(0, diferencia);
    }

    let flujoestable = null;

    if (typeof muestra.flujo_estable === "boolean") {
      flujoestable = muestra.flujo_estable;
    }
    const muestraconvertida = {
      segundo: segundo,
      velms: numero(muestra.velocidad_ms),
      tempc: numero(muestra.temperatura_c),
      potpct: numero(muestra.potencia_porcentaje),
      consignaobjetivopct: numero(muestra.consigna_objetivo),
      flujoestable: flujoestable,
      caudalm3s: numero(muestra.caudal_m3s),
      presionpa: numero(muestra.presion_pa),
      frechz: numero(muestra.frecuencia_hz),
      corra: numero(muestra.corriente_a),
      rpm: numero(muestra.rpm),
      fuente: "api"
    };
    if (muestra.instante) {
      muestraconvertida.instante = muestra.instante;
    }
    muestras.push(muestraconvertida);
  }

  const calculado = analizarMuestras(muestras);
  const resumenVelocidad = resumirSerie(calculado.velocidad,medicion.velocidad_media,medicion.velocidad_maxima,medicion.velocidad_minima);
  let estabilidad = calculado.velocidad.estabilidad;
  if (estabilidad == null && resumenVelocidad.maxima != null && resumenVelocidad.minima != null) {
    estabilidad = Math.max(0,resumenVelocidad.maxima - resumenVelocidad.minima);
  }

  resumenVelocidad.estabilidad = redondearOpcional(estabilidad);
  const tecnicos = calculado.tecnicos;
  let rpmMedia = null;

  if (tecnicos.rpmMedia != null) {
    rpmMedia = Math.round(tecnicos.rpmMedia);
  }

  let fecha;

  if (docente) {
    fecha = formatearfyh(medicion.creado_en);
  } else {
    fecha = formatearfecha(medicion.creado_en);
  }

  const duracion = valorPorDefecto(medicion.duracion_segundos,muestras.length);

  const resultado = {
    id: medicion.id,
    nombre: medicion.nombre,
    estado: medicion.estado,
    fuente: medicion.fuente,
    calibracionVersion: valorPorDefecto(medicion.calibracion_version),
    fechaInicio: valorPorDefecto(medicion.fecha_inicio),
    fechaFin: valorPorDefecto(medicion.fecha_fin),
    fecha: fecha,
    durSeg: duracion,
    duracionPrevistaSeg: valorPorDefecto(medicion.duracion_prevista_segundos),
    totalMuestras: muestras.length,
    objVelMs: numero(medicion.velocidad_objetivo),
    objPotPct: numero(medicion.potencia_objetivo),
    velocidad: resumenVelocidad,
    temperatura: resumirSerie(calculado.temperatura,medicion.temperatura_media),
    potencia: resumirSerie(calculado.potencia,medicion.potencia_media),
    tecnicos: {
      presionMediaPa: redondearOpcional(tecnicos.presionMediaPa),
      caudalMedioM3s: redondearOpcional(tecnicos.caudalMedioM3s),
      frecuenciaMedia: redondearOpcional(tecnicos.frecuenciaMedia),
      corrienteMedia: redondearOpcional(tecnicos.corrienteMedia),
      rpmMedia: rpmMedia
    },muestras: muestras
  };


  if (!docente) {
    resultado.hora = formatearhora(medicion.creado_en);
  }
  return resultado;}

export function crearMedicionDesdeApi(medicion, muestrasApi = []) {
  return convertirMedicion(medicion, muestrasApi, false);
}

export function crearDetalleMedicionDocente(medicion, muestrasApi = []) {
  return convertirMedicion(medicion, muestrasApi, true);
}

export function crearEnsayoDesdeApi(ensayo) {
  let estado = "Preparado";
  if (ensayo.total_mediciones > 0) {
    estado = "Con mediciones";
  }
  return {
    id: ensayo.id,
    nombre: ensayo.nombre,
    objetivo: ensayo.objetivo || "Sin objetivo definido",
    descripcion: ensayo.descripcion || "",
    fecha: formatearfecha(ensayo.creado_en),
    hora: formatearhora(ensayo.creado_en),
    estado: estado,
    totalMediciones: valorPorDefecto(ensayo.total_mediciones, 0)
  };
}
