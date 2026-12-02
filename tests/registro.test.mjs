import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { Window } from 'happy-dom';
import * as React from 'react';
import * as jsx from 'react/jsx-runtime';
import * as query from '@tanstack/react-query';
import { transformWithOxc } from 'vite';
import * as almacenamiento from '../src/servicios/archivos/registroAlmacenamiento.js';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const { createRoot } = await import('react-dom/client');
after(() => window.happyDOM.close());

async function montar(t, opciones = {}) {
  let resultado;
  let ensayos = [{ id: 1, nombre: 'Ensayo 1' }, { id: 2, nombre: 'Ensayo 2' }];
  let mediciones = [{ id: 11, ensayo_id: 1, nombre: 'Primera' }, { id: 12, ensayo_id: 1, nombre: 'Segunda' },
    { id: 21, ensayo_id: 2, nombre: 'Otro ensayo' }];
  const borradas = [], descargas = [];
  window.confirm = () => true;
  const servicios = {
    leerIdentidadApi: () => ({ identificador: 'alumno' }),
    asegurarUsuarioApi() {}, crearEnsayoDesdeApi() {},
    listarEnsayosApi: async () => ensayos,
    listarMedicionesEnsayoApi: async id => mediciones.filter(m => m.ensayo_id === id),
    cargarMedicionApiCompleta: opciones.cargar || (async m => ({ ...m, id: `api-medicion-${m.id}`, muestras: [1, 2, 3] })),
    borrarMedicionApi: async id => {
      await opciones.antesDeBorrar?.();
      borradas.push(id);
      mediciones = mediciones.filter(m => m.id !== id);
    },
    borrarEnsayoApi: async id => { ensayos = ensayos.filter(e => e.id !== id); },
  };
  const archivos = {
    LIMITE_ARCHIVOS_IMPORTACION: 20, comprobarCapacidadImportacion() {},
    leerArchivoMedicionTunelab: async () => opciones.importado,
    descargarArchivoMed: datos => descargas.push(datos), descargarZipEnsayo: datos => descargas.push(datos),
  };
  const contexto = vm.createContext({ window, document, console });
  const fuentes = {};
  for (const nombre of ['useEnsayos', 'useArchivosRegistro', 'useRegistro']) {
    fuentes[nombre] = new vm.SourceTextModule(readFileSync(new URL(`../src/logicaPantallas/${nombre}.js`, import.meta.url), 'utf8'), { context: contexto });
  }
  const dependencias = {
    react: React, '@tanstack/react-query': query,
    '../servicios/archivos/medicionArchivo': archivos,
    '../servicios/archivos/registroAlmacenamiento': { ...almacenamiento, cargarArchivosRegistroGuardados: () => [], guardarArchivosRegistro() {} },
    '../servicios/formato': { formatearFecha: () => '', formatearHora: () => '' },
  };
  function enlazar(nombre) {
    if (nombre.startsWith('./use')) return fuentes[nombre.slice(2)];
    const valores = dependencias[nombre] || servicios;
    return new vm.SyntheticModule(Object.keys(valores), function () {
      for (const [clave, valor] of Object.entries(valores)) this.setExport(clave, valor);
    }, { context: contexto });
  }
  await fuentes.useRegistro.link(enlazar);
  await fuentes.useRegistro.evaluate();
  const cliente = new query.QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const contenedor = document.createElement('div');
  document.body.append(contenedor);
  const raiz = createRoot(contenedor);
  function Prueba() { resultado = fuentes.useRegistro.namespace.default(); return null; }
  await React.act(async () => raiz.render(React.createElement(query.QueryClientProvider, { client: cliente }, React.createElement(Prueba))));
  const actualizar = () => React.act(async () => { await new Promise(r => setTimeout(r, 20)); });
  await actualizar();
  t.after(async () => { await React.act(async () => raiz.unmount()); cliente.clear(); contenedor.remove(); });
  return { leer: () => resultado, borradas, descargas, actualizar };
}

test('un fallo de descarga no oculta los ensayos ni cambia a archivos importados', async t => {
  const vista = await montar(t, { cargar: async () => { throw new Error('Fallo de descarga'); } });
  await React.act(async () => { await vista.leer().descargarMedicionApiRegistro(vista.leer().medicionesApi[0]); });
  await vista.actualizar();
  assert.match(vista.leer().errorOperacion, /descargar/);
  assert.equal(vista.leer().errorApi, '');
  assert.equal(vista.leer().apiDisponible, true);
  assert.equal(vista.leer().usaApi, true);
  assert.equal(vista.leer().ensayosApiFiltrados.length, 2);
});

test('borrar desde el informe respeta la confirmación y conserva las otras mediciones', async t => {
  const vista = await montar(t);
  await React.act(async () => vista.leer().setMedicionApiSeleccionadaId(11));
  await vista.actualizar();
  window.confirm = () => false;
  await React.act(async () => { await vista.leer().borrarMedicionRegistro(); });
  assert.equal(vista.borradas.length, 0);
  window.confirm = () => true;
  await React.act(async () => { await vista.leer().borrarMedicionRegistro(); });
  await vista.actualizar();
  assert.deepEqual(vista.borradas, [11]);
  assert.equal(vista.leer().medicionesApi.length, 1);
  assert.equal(vista.leer().medicionApiSeleccionada.id, 12);
});

test('un borrado rechazado mantiene la lista y la medición seleccionada', async t => {
  const vista = await montar(t, { antesDeBorrar: async () => { throw new Error('No permitido'); } });
  await React.act(async () => vista.leer().setMedicionApiSeleccionadaId(11));
  await vista.actualizar();
  await React.act(async () => { await vista.leer().borrarMedicionRegistro(); });
  assert.match(vista.leer().errorOperacion, /borrar/);
  assert.equal(vista.leer().apiDisponible, true);
  assert.equal(vista.leer().medicionesApi.length, 2);
  assert.equal(vista.leer().medicionApiSeleccionada.id, 11);
});

test('un borrado pendiente no sustituye la selección de otro ensayo', async t => {
  let resolver;
  const vista = await montar(t, { antesDeBorrar: () => new Promise(r => { resolver = r; }) });
  let borrado;
  await React.act(async () => { borrado = vista.leer().borrarMedicionApiRegistro(vista.leer().medicionesApi[0]); });
  await React.act(async () => vista.leer().seleccionarEnsayoApi(2));
  await vista.actualizar();
  await React.act(async () => vista.leer().setMedicionApiSeleccionadaId(21));
  await React.act(async () => { resolver(); await borrado; });
  await vista.actualizar();
  assert.equal(vista.leer().ensayoApiSeleccionado.id, 2);
  assert.equal(vista.leer().medicionApiSeleccionada.id, 21);
});

test('quitar una medición importada solo la retira del visor', async t => {
  const importado = { id: 'archivo', ensayo: { id: 'local', nombre: 'Local' }, medicion: { nombre: 'Importada', muestras: [1, 2, 3] } };
  const vista = await montar(t, { importado });
  await React.act(async () => { await vista.leer().importarArchivos({ target: { files: [{}], value: 'archivo.json' } }); });
  await React.act(async () => vista.leer().setArchivoSeleccionadoId('archivo'));
  await React.act(async () => vista.leer().descargarMedicionRegistro());
  assert.equal(vista.descargas[0].medicion.muestras.length, 3);
  await React.act(async () => { await vista.leer().borrarMedicionRegistro(); });
  assert.equal(vista.borradas.length, 0);
  assert.equal(vista.leer().archivosCargados.length, 0);
});

test('los botones gestionan el clic y el teclado sin activar la fila', async t => {
  const contexto = vm.createContext({});
  const ruta = new URL('../src/components/mediciones/ControlesRegistro.jsx', import.meta.url);
  const { code } = await transformWithOxc(readFileSync(ruta, 'utf8'), ruta.pathname, { jsx: { runtime: 'automatic' } });
  const modulo = new vm.SourceTextModule(code, { context: contexto });
  await modulo.link(nombre => {
    const datos = nombre === 'react/jsx-runtime' ? jsx : { Download: () => null, Trash2: () => null };
    return new vm.SyntheticModule(Object.keys(datos), function () {
      for (const [clave, valor] of Object.entries(datos)) this.setExport(clave, valor);
    }, { context: contexto });
  });
  await modulo.evaluate();
  const contenedor = document.createElement('div'); document.body.append(contenedor);
  const raiz = createRoot(contenedor);
  t.after(async () => { await React.act(async () => raiz.unmount()); contenedor.remove(); });
  let filas = 0, descargas = 0, borrados = 0;
  await React.act(async () => raiz.render(React.createElement('article', { onClick: () => filas++, onKeyDown: () => filas++ },
    React.createElement(modulo.namespace.AccionesRegistro, { nombre: 'Prueba', onDescargar: () => descargas++, onBorrar: () => borrados++ }))));
  await React.act(async () => {
    for (const boton of contenedor.querySelectorAll('button')) {
      boton.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      boton.click();
    }
  });
  assert.equal(filas, 0);
  assert.equal(descargas, 1);
  assert.equal(borrados, 1);
});
