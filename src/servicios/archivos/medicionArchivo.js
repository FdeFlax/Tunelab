import { z } from 'zod';
import { strToU8, zipSync } from 'fflate';
import { formatearFecha, formatearHora, redondear } from "../formato.js";
import { crearTrazas, resumirValores } from "../mediciones/analisisMedicion.js";

const FORMATO_MEDICION_TUNELAB = "tunelab.medicion";
const VERSION_FORMATO_MEDICION = "1.3";

export const LIMITE_TAMANO_ARCHIVO_MEDICION_BYTES = 32 * 1024 * 1024;
export const LIMITE_ARCHIVOS_IMPORTACION = 20;
export const LIMITE_MUESTRAS_MEDICION = 100000;
export const LIMITE_MUESTRAS_IMPORTADAS = 250000;
export const LIMITE_EVENTOS_MEDICION = 500;

const FUENTES_TUNEL_VALIDAS = new Set(["simulado", "real", "desconocida"]);
const NIVELES_EVENTO_VALIDOS = new Set(["info", "advertencia", "critica"]);
const LIMITES_TEXTO = {
  codigo: 30,
  nombreEnsayo: 80,
  objetivo: 120,
  descripcion: 500,
  nombreMedicion: 80,
  fecha: 30,
  hora: 30,
  exportadoEn: 60,
  eventoEtiqueta: 40,
  eventoMensaje: 300,
  nombreArchivo: 180,
};
const RANGOS_NUMERICOS = {
  segundo: { min: 0, max: 24 * 60 * 60 },
  velMs: { min: 0, max: 60 },
  tempC: { min: -20, max: 80 },
  potPct: { min: 0, max: 100 },
  frecHz: { min: 0, max: 500 },
  corrA: { min: 0, max: 500 },
  rpm: { min: 0, max: 20000 },
  presionPa: { min: 0, max: 5000 },
  caudalM3s: { min: 0, max: 100 },
  durSeg: { min: 0, max: 24 * 60 * 60 },
  objVelMs: { min: 0, max: 60 },
  objPotPct: { min: 0, max: 100 },
  potConsPct: { min: 0, max: 100 },
};

function normalizarNombreArchivo(texto) {
  return String(texto || "medicion")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .toLowerCase();
}

function esObjeto(valor) {
  return Boolean(valor) && typeof valor === "object" && !Array.isArray(valor);
}

function limitarTexto(texto, maximo) {
  return String(texto || "").trim().slice(0, maximo);
}

const numeroEnRango = ({ min, max }) => z.number({ error: 'debe ser un número válido' })
  .min(min, 'está fuera de rango').max(max, 'está fuera de rango');
const numeroOpcional = rango => numeroEnRango(rango).nullish().transform(v => v ?? null);
const textoLimitado = (maximo, requerido = false) => z.preprocess(v => v == null ? '' : v,
  z.string({ error: 'debe ser texto' }).max(maximo, `supera ${maximo} caracteres`).trim().min(requerido ? 1 : 0, 'es obligatorio'));
const instanteISO = z.preprocess(v => v === '' || v == null ? null : v,
  z.string({ error: 'debe ser una fecha en texto' }).max(40, 'supera 40 caracteres')
    .regex(/^\d{4}-\d{2}-\d{2}T/, 'no es una fecha ISO válida')
    .refine(v => Number.isFinite(Date.parse(v)), 'no es una fecha ISO válida').nullable());

function validar(esquema, valor, campo) {
  const resultado = esquema.safeParse(valor);
  if (resultado.success) return resultado.data;
  const error = resultado.error.issues[0];
  throw new Error(`El campo ${[campo, ...error.path].join('.')} ${error.message}.`);
}

function obtenerValorTraza(traza, indice) {
  return traza?.[indice]?.valor ?? null;
}

function calcularResumenDesdeMuestras({ muestras }) {
  const serie = campo => resumirValores(muestras.map(m => m[campo]));
  const resumen = campo => {
    const { media, maxima, minima } = serie(campo);
    return Object.fromEntries(Object.entries({ media, maxima, minima }).map(([k, v]) => [k, v == null ? null : redondear(v)]));
  };
  const v = serie("velMs");
  const media = campo => { const valor = serie(campo).media; return valor == null ? null : redondear(valor); };
  return {
    velocidad: { ...resumen("velMs"), estabilidad: v.n ? redondear(v.maxima - v.minima) : null },
    temperatura: resumen("tempC"), potencia: resumen("potPct"),
    tecnicos: { frecuenciaMedia: media("frecHz"), corrienteMedia: media("corrA"), rpmMedia: media("rpm"),
      presionMediaPa: media("presionPa"), caudalMedioM3s: media("caudalM3s") },
  };
}

function conservarResumen(original, calculado) {
  if (!esObjeto(original)) return calculado;
  return Object.fromEntries(Object.entries(calculado).map(([grupo, valores]) => [grupo,
    Object.fromEntries(Object.entries(valores).map(([campo, valor]) => {
      const guardado = original[grupo]?.[campo];
      return [campo, guardado === null || (typeof guardado === "number" && Number.isFinite(guardado)) ? guardado : valor];
    })),
  ]));
}

const esquemaEnsayo = z.object({
  id: z.number().int().positive().optional(),
  codigo: textoLimitado(LIMITES_TEXTO.codigo, true).optional(), // Archivos anteriores a 1.3.
  nombre: textoLimitado(LIMITES_TEXTO.nombreEnsayo, true),
  objetivo: textoLimitado(LIMITES_TEXTO.objetivo),
  descripcion: textoLimitado(LIMITES_TEXTO.descripcion),
  fecha: textoLimitado(LIMITES_TEXTO.fecha),
  hora: textoLimitado(LIMITES_TEXTO.hora),
});
const esquemaMuestra = z.object({
  segundo: numeroEnRango(RANGOS_NUMERICOS.segundo),
  ...Object.fromEntries(['velMs', 'tempC', 'potPct', 'frecHz', 'corrA', 'rpm', 'presionPa', 'caudalM3s']
    .map(campo => [campo, numeroOpcional(RANGOS_NUMERICOS[campo])])),
  flujoEstable: z.boolean({ error: 'debe ser verdadero o falso' }).nullish().transform(v => v ?? null),
  consignaObjetivoPct: numeroOpcional(RANGOS_NUMERICOS.potPct),
  instante: instanteISO,
  fuente: z.preprocess(v => typeof v === 'string' ? limitarTexto(v, 30) : '', z.string()),
});
const esquemaMuestras = z.array(esquemaMuestra).min(1, 'no contiene muestras de medición')
  .max(LIMITE_MUESTRAS_MEDICION, `supera el límite de ${LIMITE_MUESTRAS_MEDICION} muestras`);

const esquemaEvento = z.preprocess(e => esObjeto(e) ? {
  id: limitarTexto(e.id, LIMITES_TEXTO.nombreArchivo),
  instante: e.instante || e.creado_en,
  tipo: e.tipo || e.etiqueta,
  hora: e.hora,
  nivel: e.nivel || (e.tipo === 'error' ? 'critica' : 'info'),
  etiqueta: e.etiqueta || e.tipo || 'Info',
  mensaje: e.mensaje || 'Evento sin descripcion',
} : e, z.object({
  id: z.string(), instante: instanteISO,
  tipo: textoLimitado(40), hora: textoLimitado(LIMITES_TEXTO.hora),
  nivel: textoLimitado(LIMITES_TEXTO.eventoEtiqueta).transform(v => NIVELES_EVENTO_VALIDOS.has(v) ? v : 'info'),
  etiqueta: textoLimitado(LIMITES_TEXTO.eventoEtiqueta),
  mensaje: textoLimitado(LIMITES_TEXTO.eventoMensaje),
}));
const esquemaEventos = z.array(esquemaEvento, { error: 'deben estar en una lista' })
  .max(LIMITE_EVENTOS_MEDICION, `supera el límite de ${LIMITE_EVENTOS_MEDICION} eventos`)
  .nullish().transform(eventos => (eventos || []).map((e, i) => ({ ...e, id: e.id || `evento-${i + 1}` })));

const esquemaMedicion = z.object({
  id: z.preprocess(v => limitarTexto(v || 'medicion-importada', LIMITES_TEXTO.nombreArchivo), z.string()),
  nombre: z.preprocess(v => v || 'Medicion importada', textoLimitado(LIMITES_TEXTO.nombreMedicion)),
  fecha: textoLimitado(LIMITES_TEXTO.fecha),
  hora: textoLimitado(LIMITES_TEXTO.hora),
  durSeg: numeroEnRango(RANGOS_NUMERICOS.durSeg),
  duracionPrevistaSeg: z.number().int().min(1).max(3600).nullish().transform(v => v ?? null),
  estado: textoLimitado(30).transform(v => v || null),
  fechaInicio: instanteISO, fechaFin: instanteISO,
  calibracionVersion: numeroOpcional({ min: 1, max: 1000000 }),
  potConsPct: numeroOpcional(RANGOS_NUMERICOS.potConsPct),
  objetivos: z.preprocess(v => esObjeto(v) ? v : {}, z.object({
    velocidadMs: numeroOpcional(RANGOS_NUMERICOS.objVelMs),
    potPct: numeroOpcional(RANGOS_NUMERICOS.objPotPct),
  })),
}).transform(({ objetivos, ...medicion }) => ({
  ...medicion, objVelMs: objetivos.velocidadMs, objPotPct: objetivos.potPct,
}));

const esquemaCabecera = z.object({
  formato: z.literal(FORMATO_MEDICION_TUNELAB, { error: 'no es una medición Tunelab válida' }),
  version: z.enum(['1.0', '1.1', '1.2', VERSION_FORMATO_MEDICION], { error: 'no es una versión compatible' }),
}, { error: 'no contiene un objeto JSON válido' });

export function crearMuestrasDesdeMedicion(medicion) {
  const velocidades = medicion?.trazas?.velocidad || [];
  const temperaturas = medicion?.trazas?.temperatura || [];
  const potencias = medicion?.trazas?.potencia || [];
  const presiones = medicion?.trazas?.presion || [];

  return velocidades.map((punto, indice) => ({
    segundo: punto.segundo,
    velMs: punto.valor,
    tempC: obtenerValorTraza(temperaturas, indice),
    potPct: obtenerValorTraza(potencias, indice),
    presionPa: obtenerValorTraza(presiones, indice),
    caudalM3s: obtenerValorTraza(medicion?.trazas?.caudal, indice),
  }));
}

export function crearDocumentoMedicionTunelab({
  ensayo,
  medicion,
  fuenteTunel,
  estadoTunel,
}) {
  const muestras = medicion.muestras?.length
    ? medicion.muestras
    : crearMuestrasDesdeMedicion(medicion);

  return {
    formato: FORMATO_MEDICION_TUNELAB,
    version: VERSION_FORMATO_MEDICION,
    exportadoEn: new Date().toISOString(),
    fuenteTunel: FUENTES_TUNEL_VALIDAS.has(medicion.fuente) ? medicion.fuente
      : FUENTES_TUNEL_VALIDAS.has(fuenteTunel) ? fuenteTunel : "desconocida",
    ensayo: {
      id: ensayo?.apiId ?? (typeof ensayo?.id === "number" ? ensayo.id : undefined),
      nombre: ensayo?.nombre || "Ensayo sin nombre",
      objetivo: ensayo?.objetivo || "",
      descripcion: ensayo?.descripcion || "",
      fecha: ensayo?.fecha || (ensayo?.creado_en ? formatearFecha(ensayo.creado_en) : ""),
      hora: ensayo?.hora || (ensayo?.creado_en ? formatearHora(ensayo.creado_en) : ""),
    },
    medicion: {
      id: medicion.id,
      nombre: medicion.nombre || "Medicion sin nombre",
      fecha: medicion.fecha || "",
      hora: medicion.hora || "",
      estado: medicion.estado ?? null,
      fechaInicio: medicion.fechaInicio ?? null,
      fechaFin: medicion.fechaFin ?? null,
      calibracionVersion: medicion.calibracionVersion ?? null,
      durSeg: medicion.durSeg ?? 0,
      duracionPrevistaSeg: medicion.duracionPrevistaSeg ?? null,
      totalMuestras: medicion.totalMuestras || muestras.length,
      potConsPct: medicion.potConsPct ?? estadoTunel?.potPct ?? null,
      objetivos: {
        velocidadMs: medicion.objVelMs ?? estadoTunel?.objVelMs ?? null,
        potPct: medicion.objPotPct ?? estadoTunel?.objPotPct ?? null,
      },
      resumen: {
        velocidad: medicion.velocidad,
        temperatura: medicion.temperatura,
        potencia: medicion.potencia,
        tecnicos: medicion.tecnicos,
      },
    },
    muestras,
    eventos: medicion.eventos || [],
  };
}

export function crearNombreArchivoMedicion(documento) {
  const nombreEnsayo = normalizarNombreArchivo(documento?.ensayo?.nombre || "ensayo");
  const nombreMedicion = normalizarNombreArchivo(documento?.medicion?.nombre || "medicion");

  return `${nombreEnsayo}_${nombreMedicion}.json`;
}

function descargarBlob(blob, nombreArchivo) {
  const url = URL.createObjectURL(blob);
  const enlace = document.createElement("a");

  enlace.href = url;
  enlace.download = nombreArchivo;
  document.body.appendChild(enlace);
  enlace.click();
  enlace.remove();
  URL.revokeObjectURL(url);

  return true;
}

export function descargarArchivoMed({ ensayo, medicion, fuenteTunel, estadoTunel }) {
  if (!ensayo || !medicion) {
    return false;
  }

  const documento = crearDocumentoMedicionTunelab({
    ensayo,
    medicion,
    fuenteTunel,
    estadoTunel,
  });
  const blob = new Blob([JSON.stringify(documento, null, 2)], {
    type: "application/json;charset=utf-8",
  });
  return descargarBlob(blob, crearNombreArchivoMedicion(documento));
}

export function descargarZipEnsayo({ ensayo, mediciones = [], fuenteTunel }) {
  if (!ensayo) {
    return false;
  }

  const archivos = [
    {
      nombre: "ficha_ensayo.json",
      contenido: JSON.stringify({ ensayo, totalMediciones: mediciones.length }, null, 2),
    },
    ...mediciones.map((medicion, indice) => {
    const documento = crearDocumentoMedicionTunelab({
      ensayo,
      medicion,
      fuenteTunel,
    });
    const nombreMedicion = crearNombreArchivoMedicion(documento).replace(/\.json$/i, "");
      return {
        nombre: String(indice + 1).padStart(2, "0") + "_" + nombreMedicion + ".json",
        contenido: JSON.stringify(documento, null, 2),
      };
    }),
  ];
  const entradas = Object.fromEntries(archivos.map(({ nombre, contenido }) => [nombre, strToU8(contenido)]));
  const blob = new Blob([zipSync(entradas, { level: 0 })], { type: 'application/zip' });
  return descargarBlob(blob, normalizarNombreArchivo(ensayo.nombre || "ensayo") + ".zip");
}

export function normalizarDocumentoMedicionTunelab(documento, nombreArchivo = "") {
  validar(esquemaCabecera, documento, 'archivo');

  const ensayo = validar(esquemaEnsayo, documento.ensayo, 'ensayo');
  const muestras = validar(esquemaMuestras, documento.muestras, 'muestras');
  const medicionBase = validar(esquemaMedicion, esObjeto(documento.medicion) ? {
    ...documento.medicion,
    durSeg: Number(documento.medicion.durSeg ?? muestras.at(-1)?.segundo ?? 0),
  } : documento.medicion, 'medicion');
  const eventos = validar(esquemaEventos, documento.eventos, 'eventos');
  const exportadoEn = validar(textoLimitado(LIMITES_TEXTO.exportadoEn), documento.exportadoEn, 'exportadoEn');
  const resumenCalculado = conservarResumen(documento.medicion.resumen, calcularResumenDesdeMuestras({
    muestras,
  }));
  const fuenteTunel = FUENTES_TUNEL_VALIDAS.has(documento.fuenteTunel)
    ? documento.fuenteTunel
    : "desconocida";

  return {
    id: `${normalizarNombreArchivo(nombreArchivo || "archivo")}-${exportadoEn || Date.now()}`,
    nombreArchivo: limitarTexto(nombreArchivo, LIMITES_TEXTO.nombreArchivo),
    formato: documento.formato,
    version: documento.version,
    exportadoEn,
    fuenteTunel,
    ensayo,
    medicion: {
      ...medicionBase,
      totalMuestras: muestras.length,
      fuente: fuenteTunel,
      velocidad: resumenCalculado.velocidad,
      temperatura: resumenCalculado.temperatura,
      potencia: resumenCalculado.potencia,
      tecnicos: resumenCalculado.tecnicos,
      trazas: crearTrazas(muestras),
      eventos,
      muestras,
    },
  };
}

export async function leerArchivoMedicionTunelab(archivo) {
  if (archivo.size > LIMITE_TAMANO_ARCHIVO_MEDICION_BYTES) {
    throw new Error("El archivo es demasiado grande para importarlo con seguridad.");
  }

  const texto = await archivo.text();
  let documento;

  try {
    documento = JSON.parse(texto);
  } catch {
    throw new Error("No se ha podido leer el JSON del archivo.");
  }

  return normalizarDocumentoMedicionTunelab(documento, archivo.name);
}

export function comprobarCapacidadImportacion(archivos, muestrasNuevas) {
  const total = archivos.reduce((n, archivo) => n + (archivo.medicion?.muestras?.length || 0), muestrasNuevas);
  if (total > LIMITE_MUESTRAS_IMPORTADAS) {
    throw new Error(`El visor admite hasta ${LIMITE_MUESTRAS_IMPORTADAS.toLocaleString("es-ES")} muestras importadas en total. Quita archivos antes de cargar más.`);
  }
}
