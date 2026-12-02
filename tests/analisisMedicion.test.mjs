import assert from "node:assert/strict";
import test from "node:test";
import {
  describirConsigna,
  crearTrazas,
  prepararSerie,
  resumirValores,
  cambiosConsigna,
  tramosEstables,
  prepararGrafica,
} from "../src/servicios/mediciones/analisisMedicion.js";
import { crearDocumentoMedicionTunelab, normalizarDocumentoMedicionTunelab, leerArchivoMedicionTunelab, comprobarCapacidadImportacion } from "../src/servicios/archivos/medicionArchivo.js";
import { crearMedicionDesdeApi, crearDetalleMedicionDocente, crearEnsayoDesdeApi } from "../src/servicios/mediciones/adaptarRegistros.js";
import { fechaApi } from "../src/servicios/formato.js";

function captura(convertir = crearMedicionDesdeApi) {
  return convertir({id: 7, nombre: "Captura", estado: "finalizada", fuente: "real", calibracion_version: 3,
    fecha_inicio: "2026-09-30T08:00:00", fecha_fin: "2026-09-30T08:00:13", creado_en: "2026-09-30T08:00:00",
    duracion_segundos: 13}, [0, 1, 2, 10, 11, 12, 13].map((s, i) => ({
      instante: `2026-09-30T08:00:${String(s).padStart(2,"0")}`, velocidad_ms: i < 3 ? 2.561 : 8.180,
      caudal_m3s: 1.25489, temperatura_c: 23.845, potencia_porcentaje: i < 3 ? 25 : 75,
      consigna_objetivo: i < 3 ? 25 : 75,
      frecuencia_hz: 12.345, corriente_a: 1.789, rpm: 752.333, presion_pa: 3.90567,
    })), [{id: 2, creado_en: "2026-09-30T08:00:10", tipo: "info", mensaje: "Cambio de consigna"}]);
}
const ensayo = {id: "api-ensayo-1", apiId: 1, nombre: "Prueba"};

test("la descarga desde Registro conserva la fecha del ensayo de MySQL al volver a importar", () => {
  const ensayoApi = { id: 63, nombre: "Prueba 1", objetivo: "Objetivo 1", descripcion: "Descripción 1",
    creado_en: "2026-11-23T19:00:29" };
  const ensayoVista = crearEnsayoDesdeApi(ensayoApi);
  for (const origen of [ensayoApi, ensayoVista]) {
    const documento = crearDocumentoMedicionTunelab({ ensayo: origen, medicion: captura() });
    const recuperado = normalizarDocumentoMedicionTunelab(JSON.parse(JSON.stringify(documento))).ensayo;
    assert.deepEqual(recuperado, { id: 63, nombre: ensayoApi.nombre, objetivo: ensayoApi.objetivo,
      descripcion: ensayoApi.descripcion, fecha: ensayoVista.fecha, hora: ensayoVista.hora });
    assert.ok(recuperado.fecha && recuperado.hora);
  }
});

test("la exportación respeta fechas de archivos importados y no inventa las que faltan", () => {
  for (const fechas of [{ fecha: "12/05/2025", hora: "09:35" }, { fecha: "", hora: "" }]) {
    const documento = crearDocumentoMedicionTunelab({ ensayo: { ...ensayo, ...fechas }, medicion: captura() });
    const recuperado = normalizarDocumentoMedicionTunelab(JSON.parse(JSON.stringify(documento))).ensayo;
    assert.equal(recuperado.fecha, fechas.fecha);
    assert.equal(recuperado.hora, fechas.hora);
  }
});

test("una medición simple conserva consigna, duración prevista y muestras al exportar", () => {
  const medicion = { ...captura(), duracionPrevistaSeg: 20, objPotPct: 25 };
  medicion.muestras = medicion.muestras.map(m => ({ ...m, consignaObjetivoPct: 25 }));
  const doc = crearDocumentoMedicionTunelab({ ensayo, medicion });
  const recuperada = normalizarDocumentoMedicionTunelab(JSON.parse(JSON.stringify(doc))).medicion;
  assert.equal(recuperada.duracionPrevistaSeg, 20);
  assert.equal(recuperada.objPotPct, 25);
  assert.equal(describirConsigna(recuperada), "25 %");
  assert.deepEqual(recuperada.muestras, medicion.muestras);
});

test("exporta el ID del ensayo sin código y permite importar los archivos anteriores", () => {
  const documento = crearDocumentoMedicionTunelab({ ensayo, medicion: captura() });
  assert.equal(documento.ensayo.id, 1);
  assert.equal("codigo" in documento.ensayo, false);
  assert.equal(normalizarDocumentoMedicionTunelab(documento).ensayo.id, 1);
  for (const version of ["1.0", "1.1", "1.2"]) {
    const antiguo = { ...documento, version, ensayo: { ...documento.ensayo, codigo: "A-001" } };
    delete antiguo.ensayo.id;
    const recuperado = normalizarDocumentoMedicionTunelab(antiguo);
    assert.equal(recuperado.ensayo.codigo, "A-001");
    assert.equal(recuperado.medicion.totalMuestras, documento.muestras.length);
  }
});

function capturaContinua() {
  const original = captura();
  return {...original, muestras: Array.from({length:11}, (_, segundo) => ({...original.muestras[0],segundo,
      velMs: segundo <= 5 ? Math.min(segundo, 2) : Math.min(segundo, 8),
      flujoEstable: (segundo >= 3 && segundo <= 5) || segundo >= 8, consignaObjetivoPct: segundo <= 5 ? 25 : 75,
    }))};
}

test("las mediciones se analizan completas, sin excluir transiciones ni duplicar muestras", () => {
  for (const m of [captura(), capturaContinua()]) {
    const trazas = crearTrazas(m.muestras);
    const grafica = prepararGrafica({ nombre: 'Velocidad', datos: trazas.velocidad });
    assert.equal(grafica.resumen.n, m.muestras.length);
    assert.equal(grafica.resumen.media, resumirValores(m.muestras.map(x => x.velMs)).media);
    assert.deepEqual(grafica.consultas.map(p => [p.x, p.y]), m.muestras.map(x => [x.segundo, x.velMs]));
    assert.equal(describirConsigna(m), 'Varias: 25 % / 75 %');
  }
});

test("la captura continua conserva las marcas de estabilidad y de cambios de consigna", () => {
  const m = capturaContinua();
  assert.equal(prepararSerie(crearTrazas(m.muestras).velocidad).length, 1);
  assert.deepEqual(tramosEstables(m.muestras), [{inicio:3,fin:5},{inicio:8,fin:10}]);
  assert.deepEqual(cambiosConsigna(m.muestras), [{segundo:0,texto:"25 %"},{segundo:6,texto:"75 %"}]);
});

test("parar antes de estabilizar conserva todas las muestras y sus estadísticas generales", () => {
  const m = capturaContinua();
  m.muestras = m.muestras.slice(0,2);
  const doc = crearDocumentoMedicionTunelab({ensayo,medicion:m});
  const recuperada = normalizarDocumentoMedicionTunelab(doc).medicion;
  assert.deepEqual(recuperada.muestras, m.muestras);
  assert.deepEqual(tramosEstables(recuperada.muestras), []);
  assert.equal(prepararGrafica({ nombre: 'Parcial', datos: recuperada.trazas.velocidad }).resumen.media, 0.5);
  assert.deepEqual(tramosEstables([{segundo:0,velMs:1,flujoEstable:true},{segundo:1,velMs:1,flujoEstable:true},
    {segundo:20,velMs:1,flujoEstable:true},{segundo:21,velMs:1,flujoEstable:true}]), [{inicio:0,fin:1},{inicio:20,fin:21}]);
});

test("exportar e importar conserva muestras, origen, fechas y calibración también desde Docente", () => {
  for (const convertir of [crearMedicionDesdeApi, crearDetalleMedicionDocente]) {
    const original = captura(convertir);
    const documento = crearDocumentoMedicionTunelab({ensayo, medicion: original, fuenteTunel: "mysql"});
    const recuperada = normalizarDocumentoMedicionTunelab(JSON.parse(JSON.stringify(documento))).medicion;
    assert.equal(documento.version, "1.3");
    for (const campo of ["fuente", "estado", "fechaInicio", "fechaFin", "calibracionVersion", "durSeg", "trazas", "muestras", "tecnicos"]) {
      assert.deepEqual(recuperada[campo], original[campo], campo);
    }
    assert.equal(recuperada.muestras[0].corrA, 1.789);
    assert.equal(recuperada.muestras[0].segundo, 0);
    assert.equal(recuperada.eventos[0].instante, original.eventos[0].instante);
  }
});

test("los archivos 1.0 siguen cargando sin atribuir a simulación un origen desconocido", () => {
  const documento = crearDocumentoMedicionTunelab({ensayo, medicion: captura()});
  documento.version = "1.0";
  documento.fuenteTunel = "mysql";
  delete documento.medicion.calibracionVersion;
  documento.muestras.forEach(m => { delete m.caudalM3s; delete m.presionPa; });
  const m = normalizarDocumentoMedicionTunelab(documento).medicion;
  assert.equal(m.fuente, "desconocida");
  assert.equal(m.muestras[0].caudalM3s, null);
  assert.equal(m.muestras[0].presionPa, null);
});

test("la consigna del informe distingue objetivos múltiples, rampas y referencias antiguas", () => {
  const m = { objPotPct: 25, duracionPrevistaSeg: 20,
    muestras: [0, 10, 25].map(potPct => ({ potPct, consignaObjetivoPct: 25 })) };
  assert.equal(describirConsigna(m), '25 %'); // La rampa aplicada no son tres consignas.
  assert.equal(describirConsigna({ ...m, muestras: [{ consignaObjetivoPct: 25 }, { consignaObjetivoPct: 75 }] }), 'Varias: 25 % / 75 %');
  assert.equal(describirConsigna({ objPotPct: 25 }), 'Referencia: 25 %');
  assert.equal(describirConsigna({ muestras: [] }), 'No documentada');
});

test("la media y la desviación ignoran ausencias pero conservan ceros reales", () => {
  assert.deepEqual(resumirValores([0, 2, 4, null, undefined, NaN]), {n: 3, media: 2, minima: 0, maxima: 4, desviacion: 2});
  assert.equal(resumirValores([]).media, null);
  assert.equal(resumirValores([2]).desviacion, null);
});

test("Chart.js conserva los tiempos y separa los huecos de una medición", () => {
  const datos = crearTrazas(captura().muestras).velocidad;
  const grafica = prepararGrafica({nombre: 'a', datos});
  assert.equal(grafica.datasets.length, 2);
  assert.deepEqual(grafica.datasets[0].data[0], {x: 0, y: 2.561});
  assert.deepEqual(grafica.datasets[1].data[0], {x: 10, y: 8.18});
  assert.deepEqual(grafica.datasets[1].data.at(-1), {x: 13, y: 8.18});
  assert.equal(grafica.resumen.minima, 2.561);
  assert.equal(prepararSerie([{segundo: 0, valor: 1}, {segundo: 1, valor: null}, {segundo: 2, valor: 3}]).length, 2);
  assert.equal(prepararSerie([{segundo: 0, valor: 1}, {segundo: 1, valor: 2}, {segundo: 15, valor: 3}]).length, 2);
});

test("la consulta por teclado apunta a las mismas muestras originales enviadas a Chart.js", () => {
  const puntos = [{segundo:0,valor:0}, {segundo:1,valor:3.42}, {segundo:8,valor:6.31}];
  const grafica = prepararGrafica({nombre: 'a', datos: puntos});
  assert.equal(grafica.consultas.length, 3);
  for (const [i, p] of grafica.consultas.entries()) {
    assert.deepEqual(grafica.datasets[p.datasetIndex].data[p.index], {x: puntos[i].segundo, y: puntos[i].valor});
  }
});

test("registros de 15 horas llegan completos a Chart.js, sin perder extremos ni muestras consultables", async () => {
  const documento = crearDocumentoMedicionTunelab({ensayo, medicion: captura()});
  documento.medicion.durSeg = 54000;
  documento.muestras = Array.from({length: 54001}, (_, i) => ({segundo:i,velMs:i === 31000 ? 59 : i === 7000 ? 0 : 5,tempC:null,potPct:50}));
  const texto = JSON.stringify(documento);
  const importada = await leerArchivoMedicionTunelab({name:"larga.json",size:Buffer.byteLength(texto),text:async()=>texto});
  const grafica = prepararGrafica({nombre: 'larga', datos: importada.medicion.trazas.velocidad});
  assert.equal(grafica.datasets[0].data.length, 54001);
  assert.equal(grafica.resumen.minima, 0);
  assert.equal(grafica.resumen.maxima, 59);
  assert.equal(grafica.consultas.at(-1).x, 54000);
});

test("rechaza archivos demasiado grandes antes de leerlos", async () => {
  await assert.rejects(leerArchivoMedicionTunelab({size:33*1024*1024,text:()=>assert.fail("No debe leerlo")}), /grande/);
});

test("las fechas sin zona del servidor se interpretan como UTC", () => {
  assert.equal(fechaApi("2026-09-30T08:00:00").toISOString(), "2026-09-30T08:00:00.000Z");
  assert.equal(fechaApi("2026-09-30T10:00:00+02:00").toISOString(), "2026-09-30T08:00:00.000Z");
});

test("los errores de fecha y estabilidad importadas explican el campo en español", () => {
  const documento = crearDocumentoMedicionTunelab({ ensayo, medicion: captura() });
  documento.medicion.fechaInicio = 'ayer';
  assert.throws(() => normalizarDocumentoMedicionTunelab(documento), /fechaInicio.*no es una fecha ISO válida/);
  documento.medicion.fechaInicio = null;
  documento.muestras[0].flujoEstable = 'sí';
  assert.throws(() => normalizarDocumentoMedicionTunelab(documento), /flujoEstable.*verdadero o falso/);
});

test("el límite acumulado impide saturar el visor con varios archivos grandes", () => {
  const archivos = [{medicion:{muestras:Array(100000)}}, {medicion:{muestras:Array(100000)}}];
  assert.doesNotThrow(() => comprobarCapacidadImportacion(archivos, 50000));
  assert.throws(() => comprobarCapacidadImportacion(archivos, 50001), /muestras importadas en total/);
});

test("Zod mantiene los límites y rechaza campos inválidos", () => {
  const cambios = [
    d => { d.formato = 'otro'; },
    d => { d.version = '9.0'; },
    d => { d.ensayo.nombre = ''; },
    d => { d.medicion.nombre = 'a'.repeat(81); },
    d => { d.medicion.objetivos.potPct = 101; },
    d => { d.medicion.durSeg = 86401; },
    d => { d.medicion.duracionPrevistaSeg = 1.5; },
    d => { d.medicion.calibracionVersion = Infinity; },
    d => { d.muestras[0].velMs = '2'; },
    d => { d.muestras[0].velMs = NaN; },
    d => { d.muestras[0].segundo = -1; },
    d => { d.muestras = []; },
    d => { d.muestras = Array(100001).fill(d.muestras[0]); },
    d => { d.eventos = Array(501).fill(d.eventos[0]); },
    d => { d.eventos[0].mensaje = 'a'.repeat(301); },
  ];
  for (const cambiar of cambios) {
    const documento = structuredClone(crearDocumentoMedicionTunelab({ ensayo, medicion: captura() }));
    cambiar(documento);
    assert.throws(() => normalizarDocumentoMedicionTunelab(documento), Error, String(cambiar));
  }
});

test("las cuatro versiones de archivo conservan las muestras y las fechas", () => {
  for (const medicion of [captura(), capturaContinua()]) {
    for (const version of ['1.0', '1.1', '1.2', '1.3']) {
      const documento = { ...crearDocumentoMedicionTunelab({ ensayo, medicion }), version };
      const copia = JSON.stringify(documento);
      const recuperada = normalizarDocumentoMedicionTunelab(documento).medicion;
      const reexportada = crearDocumentoMedicionTunelab({ ensayo, medicion: recuperada });
      assert.deepEqual(reexportada.muestras, documento.muestras);
      assert.equal(reexportada.medicion.fechaInicio, documento.medicion.fechaInicio);
      assert.equal(reexportada.medicion.fechaFin, documento.medicion.fechaFin);
      assert.equal(JSON.stringify(documento), copia);
      assert.equal(describirConsigna(recuperada), 'Varias: 25 % / 75 %');
    }
  }
});

test("los campos ajenos al formato se ignoran al importar y no se vuelven a exportar", () => {
  const documento = crearDocumentoMedicionTunelab({ ensayo, medicion: captura() });
  documento.medicion.programa = { version: 2, etapas: 'dato obsoleto' };
  const copia = JSON.stringify(documento);
  const recuperada = normalizarDocumentoMedicionTunelab(documento).medicion;
  const reexportada = crearDocumentoMedicionTunelab({ ensayo, medicion: recuperada });
  assert.equal(Object.hasOwn(recuperada, 'programa'), false);
  assert.equal(Object.hasOwn(reexportada.medicion, 'programa'), false);
  assert.deepEqual(recuperada.muestras, documento.muestras);
  assert.equal(JSON.stringify(documento), copia);
});
