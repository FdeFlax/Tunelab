import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { Window } from 'happy-dom';
import * as React from 'react';
import * as jsx from 'react/jsx-runtime';
import { transformWithOxc } from 'vite';
import { BoxGeometry } from 'three';
import * as modelos from '../src/servicios/modelos3d.js';
import * as campo from '../src/aerodinamica/campo.js';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const { createRoot } = await import('react-dom/client');
after(() => window.happyDOM.close());

async function montar(t) {
  const workers = [], temporizadores = new Map(), geometrías = [];
  let contador = 0, objetoActual, activo = false;
  const configuracion = { configurado: true, parametros: {
    minimoObjetoCm: 2, maximosObjetoCm: [60, 60, 60], pasoCm: 1, consignaPct: 100, aire: { velocidadMs: 19.8 },
  } };
  const reposo = { ...configuracion, parametros: { ...configuracion.parametros, aire: { velocidadMs: 0 } } };
  class Worker {
    constructor() { workers.push(this); }
    postMessage(buffer, transferencias) { this.buffer = buffer; this.transferencias = transferencias; }
    terminate() { this.terminado = true; }
  }
  const contexto = vm.createContext({ console, URL, Intl, Worker,
    setTimeout: fn => { temporizadores.set(++contador, fn); return contador; },
    clearTimeout: id => temporizadores.delete(id),
  });
  const ruta = new URL('../src/aerodinamica/Laboratorio.jsx', import.meta.url);
  const { code } = await transformWithOxc(readFileSync(ruta, 'utf8'), ruta.pathname, { jsx: { runtime: 'automatic' } });
  const programa = new vm.SourceTextModule(code, { context: contexto, initializeImportMeta: meta => { meta.url = ruta.href; } });
  const dependencias = {
    react: React, 'react/jsx-runtime': jsx, './campo.js': campo, './estilo.css': {},
    './mapas.js': { pintarPlano() {}, gradienteRapidez: '' },
    './vistaObjeto.jsx': { default: () => React.createElement('span', null, 'Vista previa') },
    '../servicios/modelos3d.js': { ...modelos, geometriaAjustada: (...args) => {
      const resultado = modelos.geometriaAjustada(...args);
      const registro = { geometria: resultado.geometry, liberada: false };
      resultado.geometry.addEventListener('dispose', () => { registro.liberada = true; });
      geometrías.push(registro);
      return resultado;
    } },
    './flujo.js': { useFlujo: (objeto, consigna) => {
      objetoActual = objeto;
      return { activo, aviso: activo ? 'Calculando' : '', consignaValida: consigna === null || (typeof consigna === 'number' && consigna >= 0 && consigna <= 100),
        capacidad: { data: consigna === 0 ? reposo : configuracion, refetch() {} }, calcular() {}, cancelar() {} };
    } },
  };
  await programa.link(nombre => new vm.SyntheticModule(Object.keys(dependencias[nombre]), function () {
    for (const [clave, valor] of Object.entries(dependencias[nombre])) this.setExport(clave, valor);
  }, { context: contexto }));
  await programa.evaluate();
  const contenedor = document.createElement('div'); document.body.append(contenedor);
  const raiz = createRoot(contenedor);
  const render = () => React.act(async () => raiz.render(React.createElement(programa.namespace.default)));
  await render();
  const desmontar = () => React.act(async () => raiz.unmount());
  t.after(async () => { await desmontar(); contenedor.remove(); });
  return {
    contenedor, workers, temporizadores, geometrías, desmontar, objeto: () => objetoActual,
    progreso: async () => { activo = true; await render(); },
    importar: archivo => React.act(async () => {
      const entrada = contenedor.querySelector('input[type=file]');
      Object.defineProperty(entrada, 'files', { configurable: true, value: [archivo] });
      entrada.dispatchEvent(new window.Event('change', { bubbles: true }));
    }),
    cambiar: (id, valor) => React.act(async () => {
      const entrada = contenedor.querySelector(id);
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(entrada, valor);
      entrada.dispatchEvent(new window.Event('input', { bubbles: true }));
    }),
  };
}

function archivo(nombre = 'cubo.glb') {
  return { name: nombre, size: 128, arrayBuffer: async () => new ArrayBuffer(128) };
}

async function entregar(worker) {
  const cubo = new BoxGeometry(1, 1, 1).toNonIndexed();
  await React.act(async () => worker.onmessage({ data: { positions: cubo.attributes.position.array } }));
  cubo.dispose();
}

test('importar muestra el objeto y actualizar el progreso conserva la geometría hasta desmontar', async t => {
  const vista = await montar(t);
  await vista.importar(archivo());
  const worker = vista.workers[0];
  assert.equal(worker.transferencias[0], worker.buffer);
  await entregar(worker);
  const objeto = vista.objeto();
  assert.equal(objeto.tamano, 20);
  assert.match(vista.contenedor.textContent, /Vista previa/);
  assert.equal(vista.temporizadores.size, 0);
  assert.equal(worker.terminado, true);
  await vista.progreso();
  assert.equal(vista.objeto(), objeto);
  assert.equal(vista.contenedor.querySelector('button.primario').disabled, true);
  assert.match(vista.contenedor.textContent, /Cancelar/);
  await vista.desmontar();
  assert.ok(vista.geometrías.every(g => g.liberada));
});

test('las lecturas y respuestas tardías de otra importación no sustituyen el modelo actual', async t => {
  const vista = await montar(t);
  let resolver;
  await vista.importar({ ...archivo('primero.glb'), arrayBuffer: () => new Promise(r => { resolver = r; }) });
  await vista.importar(archivo('segundo.glb'));
  const anterior = vista.workers[0];
  await React.act(async () => resolver(new ArrayBuffer(128)));
  assert.equal(vista.workers.length, 1);
  await vista.importar(archivo('tercero.glb'));
  assert.equal(anterior.terminado, true);
  await entregar(vista.workers[1]);
  await entregar(anterior);
  assert.equal(vista.objeto().nombre, 'tercero.glb');
  assert.equal(vista.temporizadores.size, 0);
});

test('los archivos inválidos no se leen y el tiempo límite termina el Worker', async t => {
  const vista = await montar(t);
  for (const datos of [{ name: 'cubo.txt', size: 20 }, { name: 'vacio.glb', size: 0 }, { name: 'grande.glb', size: modelos.LIMITES_GLB.bytesEntrada + 1 }]) {
    await vista.importar({ ...datos, arrayBuffer: () => assert.fail('No debe leer el archivo') });
  }
  assert.equal(vista.workers.length, 0);
  await vista.importar(archivo());
  await React.act(async () => [...vista.temporizadores.values()][0]());
  assert.equal(vista.workers[0].terminado, true);
  assert.equal(vista.temporizadores.size, 0);
  assert.match(vista.contenedor.textContent, /30 segundos/);
});

test('el cálculo sigue bloqueado en reposo, con consigna vacía o tamaño inválido', async t => {
  const vista = await montar(t);
  await vista.importar(archivo());
  await entregar(vista.workers[0]);
  const boton = vista.contenedor.querySelector('button.primario');
  assert.equal(boton.disabled, false);
  await vista.cambiar('#consigna-flujo', '0');
  assert.equal(boton.disabled, true);
  assert.match(vista.contenedor.textContent, /reposo/);
  await vista.cambiar('#consigna-flujo', '');
  assert.equal(boton.disabled, true);
  assert.match(vista.contenedor.textContent, /entre 0 y 100/);
  await vista.cambiar('#consigna-flujo', '100');
  await vista.cambiar('#tamano-objeto', '');
  assert.equal(boton.disabled, true);
  await vista.cambiar('#tamano-objeto', '100');
  assert.equal(boton.disabled, true);
  await vista.cambiar('#tamano-objeto', '10');
  assert.equal(boton.disabled, false);
  assert.equal(vista.objeto().tamano, 10);
});
