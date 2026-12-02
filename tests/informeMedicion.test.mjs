import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { Window } from 'happy-dom';
import * as React from 'react';
import * as jsx from 'react/jsx-runtime';
import { transformWithOxc } from 'vite';
import * as analisis from '../src/servicios/mediciones/analisisMedicion.js';
import { descargarArchivoMed, descargarZipEnsayo, normalizarDocumentoMedicionTunelab } from '../src/servicios/archivos/medicionArchivo.js';
import { unzipSync, strFromU8 } from 'fflate';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const { createRoot } = await import('react-dom/client');
after(() => window.happyDOM.close());

const graficas = [];
const instancias = [];
class Chart {
  static register() {}
  constructor(canvas, configuracion) {
    graficas.push(configuracion);
    instancias.push(this);
    this.scales = { x: { getPixelForValue: v => v }, y: { getPixelForValue: v => v } };
    this.tooltip = { setActiveElements: seleccion => { this.tooltipActivo = seleccion; } };
  }
  setActiveElements(seleccion) { this.seleccion = seleccion; }
  update() {}
  destroy() { this.destruida = true; }
}
const contexto = vm.createContext({ console, getComputedStyle: e => window.getComputedStyle(e) });
const ruta = new URL('../src/components/mediciones/InformeMedicion.jsx', import.meta.url);
const { code } = await transformWithOxc(readFileSync(ruta, 'utf8'), ruta.pathname, { jsx: { runtime: 'automatic' } });
const modulo = new vm.SourceTextModule(code, { context: contexto });
const dependencias = {
  react: React, 'react/jsx-runtime': jsx,
  '../../servicios/mediciones/analisisMedicion.js': analisis,
  'chart.js': { Chart, LineController: {}, LineElement: {}, PointElement: {}, LinearScale: {}, Tooltip: {} },
  'chartjs-plugin-annotation': { default: {} },
};
await modulo.link(nombre => new vm.SyntheticModule(Object.keys(dependencias[nombre]), function () {
  for (const [clave, valor] of Object.entries(dependencias[nombre])) this.setExport(clave, valor);
}, { context: contexto }));
await modulo.evaluate();

async function montar(t, medicion, onDescargar = () => {}) {
  const contenedor = document.createElement('div');
  document.body.append(contenedor);
  const raiz = createRoot(contenedor);
  t.after(async () => { await React.act(async () => raiz.unmount()); contenedor.remove(); });
  await React.act(async () => raiz.render(React.createElement(modulo.namespace.InformeMedicionComun,
    { medicion, onDescargar, nombreEnsayo: 'Prueba' })));
  return {
    contenedor,
    pulsar: texto => React.act(async () => [...contenedor.querySelectorAll('button')].find(b => b.textContent === texto).click()),
  };
}

test('el teclado consulta las muestras sin reconstruir la gráfica y Escape limpia el aviso', async t => {
  const vista = await montar(t, { id: 'teclado', durSeg: 0, muestras: [
    { segundo: 0, velMs: 1 }, { segundo: 1, velMs: 2 }, { segundo: 2, velMs: 3 },
  ] });
  const canvas = vista.contenedor.querySelector('canvas');
  const aviso = vista.contenedor.querySelector('[aria-live]');
  const instancia = instancias.at(-1);
  const total = instancias.length;
  const pulsar = key => React.act(async () => canvas.dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })));
  await pulsar('Home');
  assert.match(aviso.textContent, /0 s: 1 m\/s/);
  await pulsar('ArrowRight');
  assert.match(aviso.textContent, /1 s: 2 m\/s/);
  await pulsar('End');
  await pulsar('ArrowRight');
  assert.match(aviso.textContent, /2 s: 3 m\/s/);
  await pulsar('ArrowLeft');
  assert.equal(instancia.seleccion[0].index, 1);
  await pulsar('Escape');
  assert.equal(aviso.textContent, '');
  assert.equal(instancia.tooltipActivo.length, 0);
  assert.equal(instancias.length, total);
  assert.match(vista.contenedor.textContent, /0 s/);
});

test('el informe muestra todas las muestras y sus consignas, sin pestaña ni filtro por etapas', async t => {
  const medicion = { id: 'captura', nombre: 'Completa', objPotPct: 25, durSeg: 204,
    muestras: Array.from({ length: 205 }, (_, i) => ({
      segundo: i, velMs: i / 10, potPct: i < 100 ? 25 : 75, consignaObjetivoPct: i < 100 ? 25 : 75,
    })) };
  let descargada;
  const vista = await montar(t, medicion, () => { descargada = medicion; });
  const texto = vista.contenedor.textContent;
  assert.match(texto, /Varias: 25 % \/ 75 %/);
  assert.doesNotMatch(texto, /Etapas|Intervalo|Número de etapas/);
  assert.equal(vista.contenedor.querySelectorAll('select').length, 1);
  assert.equal(graficas.at(-1).data.datasets.length, 1);
  assert.equal(graficas.at(-1).data.datasets.flatMap(d => d.data).length, 205);
  assert.match(vista.contenedor.querySelector('[aria-label="Estadísticas de velocidad del aire"]').textContent, /10,2 m\/s/);
  await vista.pulsar('Muestras');
  assert.equal(vista.contenedor.querySelectorAll('.analisis-muestras tbody tr').length, 100);
  await vista.pulsar('Siguiente');
  await vista.pulsar('Siguiente');
  assert.equal(vista.contenedor.querySelectorAll('.analisis-muestras tbody tr').length, 5);
  assert.equal(vista.contenedor.querySelector('.analisis-muestras tbody tr:last-child td').textContent, '204');
  await vista.pulsar('Descargar medición');
  assert.equal(descargada, medicion);
  await vista.pulsar('Gráfica');
  assert.equal(graficas.at(-1).data.datasets.flatMap(d => d.data).length, 205);
});

test('el informe actual conserva una única consigna y permite cambiar la magnitud', async t => {
  const vista = await montar(t, { id: 'actual', nombre: 'Actual', objPotPct: 25, duracionPrevistaSeg: 20,
    muestras: [{ segundo: 0, velMs: 0, tempC: 22, potPct: 0 }, { segundo: 1, velMs: 2, tempC: 23, potPct: 25 }] });
  assert.equal(vista.contenedor.querySelector('.analisis-resumen tbody td:nth-child(3)').textContent, '25 %');
  await React.act(async () => {
    const select = vista.contenedor.querySelector('select');
    select.value = 'temperatura';
    select.dispatchEvent(new window.Event('change', { bubbles: true }));
  });
  assert.deepEqual(graficas.at(-1).data.datasets[0].data.map(p => p.y), [22, 23]);
});

test('las descargas JSON y ZIP conservan las muestras y sus consignas al reimportar', async t => {
  const blobs = [], enlaces = [], liberadas = [];
  t.mock.method(URL, 'createObjectURL', blob => { blobs.push(blob); return `blob:prueba-${blobs.length}`; });
  t.mock.method(URL, 'revokeObjectURL', url => liberadas.push(url));
  t.mock.method(window.HTMLAnchorElement.prototype, 'click', function () {
    enlaces.push({ nombre: this.download, url: this.href });
  });
  const documento = { formato: 'tunelab.medicion', version: '1.3', ensayo: { nombre: 'Prueba histórica' },
    medicion: { nombre: 'Dos consignas', durSeg: 3 }, muestras: [
      { segundo: 0, velMs: 2, potPct: 25, consignaObjetivoPct: 25 },
      { segundo: 2, velMs: 8, potPct: 75, consignaObjetivoPct: 75 },
    ],
  };
  const { ensayo, medicion } = normalizarDocumentoMedicionTunelab(documento);
  assert.equal(descargarArchivoMed({ ensayo, medicion }), true);
  assert.equal(descargarZipEnsayo({ ensayo, mediciones: [medicion] }), true);
  const json = JSON.parse(await blobs[0].text());
  const zip = unzipSync(new Uint8Array(await blobs[1].arrayBuffer()));
  assert.equal(enlaces[0].nombre, 'prueba-historica_dos-consignas.json');
  assert.equal(enlaces[1].nombre, 'prueba-historica.zip');
  assert.deepEqual(Object.keys(zip), ['ficha_ensayo.json', '01_prueba-historica_dos-consignas.json']);
  const jsonZip = JSON.parse(strFromU8(zip['01_prueba-historica_dos-consignas.json']));
  for (const archivo of [json, jsonZip]) {
    const recuperada = normalizarDocumentoMedicionTunelab(archivo).medicion;
    assert.deepEqual(recuperada.muestras, medicion.muestras);
    assert.equal(Object.hasOwn(archivo.medicion, 'programa'), false);
    assert.equal(analisis.describirConsigna(recuperada), 'Varias: 25 % / 75 %');
  }
  assert.deepEqual(liberadas, enlaces.map(e => e.url));
  assert.equal(document.querySelectorAll('a[download]').length, 0);
});
