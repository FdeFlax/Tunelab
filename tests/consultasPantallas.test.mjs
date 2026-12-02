import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { Window } from 'happy-dom';
import * as React from 'react';
import * as jsx from 'react/jsx-runtime';
import { transformWithOxc } from 'vite';
import * as estado from '../src/servicios/tunel/estadoTunel.js';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const { createRoot } = await import('react-dom/client');
const query = await import('@tanstack/react-query');
after(() => window.happyDOM.close());

async function montar(t, pagina, servicios) {
  let usuario = 'profesor';
  const contexto = vm.createContext({ window, document, console });
  const dependencias = {
    react: React, 'react/jsx-runtime': jsx, '@tanstack/react-query': query,
    '../servicios/tunel/estadoTunel': estado,
    '../servicios/api/clienteApi': { leerIdentidadApi: () => ({ identificador: usuario, rol: 'profesor' }) },
    '../servicios/formato': { formatearFecha: String, formatearHora: String,
      formatearFechaHora: String, formatearNumero: String, redondear: Number },
    '../servicios/tunel/fichaTunel': { calcularCaudalMaximoM3s: () => 10, obtenerVelocidadMaximaCalibrada: () => 20 },
    '../components/visor/ajustesTunel.js': { VISTAS_TUNEL: { dashboard: {} } },
    '../logicaPantallas/useTunel': {
      useTunel: () => ({ estadoTunel: estado.crearEstadoTunelBase() }),
      useConexionTunel: () => ({ conexion: null }),
    },
    '../logicaPantallas/useEnsayos': {
      useCatalogoEnsayos: () => ({ ensayos: [], mediciones: [], porEnsayo: {}, recargar: async () => {} }),
      useDetalleMedicion: () => ({}),
    },
    '../components/mediciones/InformeMedicion': { InformeMedicionComun: () => null },
    '../servicios/archivos/medicionArchivo': { descargarArchivoMed() {} },
    'lucide-react': { Trash2: () => null },
  };
  const sintetico = valores => new vm.SyntheticModule(Object.keys(valores), function () {
    for (const [clave, valor] of Object.entries(valores)) this.setExport(clave, valor);
  }, { context: contexto });
  const ruta = new URL(`../src/paginas/${pagina}.jsx`, import.meta.url);
  const { code } = await transformWithOxc(readFileSync(ruta, 'utf8'), ruta.pathname, { jsx: { runtime: 'automatic' } });
  const modulo = new vm.SourceTextModule(code, { context: contexto, importModuleDynamically: async () => {
    const visor = sintetico({ default: () => null });
    await visor.link(() => {}); await visor.evaluate(); return visor;
  } });
  await modulo.link(nombre => sintetico(dependencias[nombre] || servicios));
  await modulo.evaluate();
  const cliente = new query.QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const contenedor = document.createElement('div'); document.body.append(contenedor);
  const raiz = createRoot(contenedor);
  const actualizar = () => React.act(async () => { await new Promise(r => setTimeout(r, 20)); });
  async function render(nombre = usuario) {
    usuario = nombre;
    await React.act(async () => raiz.render(React.createElement(query.QueryClientProvider, { client: cliente },
      React.createElement(modulo.namespace.default))));
    await actualizar();
  }
  t.after(async () => { await React.act(async () => raiz.unmount()); cliente.clear(); contenedor.remove(); });
  await render();
  return { contenedor, cliente, render, actualizar };
}

test('Dashboard descarta la respuesta anterior cuando llega un aviso de nueva medición', async t => {
  let resolver, signal, llamadas = 0;
  const vista = await montar(t, 'PaginaDashboard', {
    obtenerUltimaMedicionUsuarioApi: recibido => {
      if (++llamadas > 1) return Promise.resolve({ medicion: { nombre: 'Nueva medición' } });
      signal = recibido;
      return new Promise(r => { resolver = r; });
    },
  });
  await React.act(async () => window.dispatchEvent(new window.Event('tunelab:registro-actualizado')));
  await vista.actualizar();
  assert.equal(signal.aborted, true);
  await React.act(async () => resolver({ medicion: { nombre: 'Medición antigua' } }));
  assert.match(vista.contenedor.textContent, /Nueva medición/);
  assert.doesNotMatch(vista.contenedor.textContent, /Medición antigua/);
});

test('Dashboard cambia la consulta al cambiar de usuario y permite recuperar un error', async t => {
  let fallar = true;
  const vista = await montar(t, 'PaginaDashboard', {
    obtenerUltimaMedicionUsuarioApi: async () => {
      if (fallar) throw new Error('Sin conexión');
      return { medicion: { nombre: 'Medición recuperada' } };
    },
  });
  assert.match(vista.contenedor.textContent, /No se ha podido consultar/);
  fallar = false;
  await React.act(async () => window.dispatchEvent(new window.Event('focus')));
  await vista.actualizar();
  assert.match(vista.contenedor.textContent, /Medición recuperada/);
  fallar = true;
  await vista.render('otro');
  assert.doesNotMatch(vista.contenedor.textContent, /Medición recuperada/);
});

test('Docente actualiza por WebSocket y libera el túnel mediante la operación docente', async t => {
  let avisar, llamadas = 0, liberaciones = 0, historial = 0, cerrado = 0;
  let ocupante = 'Alumno A';
  const vista = await montar(t, 'PaginaDocente', {
    listarEnsayosDocenteApi() {}, listarMedicionesDocenteApi() {}, cargarMedicionDocenteCompleta() {},
    borrarEnsayoDocenteApi() {}, borrarMedicionDocenteApi() {},
    verConexionTunelApi: async () => { llamadas++; return { usuario: ocupante ? { nombre: ocupante } : null }; },
    escucharEventosTunel: fn => { avisar = fn; return () => { cerrado++; }; },
    listarEventosDocenteApi: async () => [{ id: 1, mensaje: `Historial ${++historial}` }],
    desconectarTunelDocenteApi: async () => { liberaciones++; ocupante = null; },
  });
  assert.equal(llamadas, 1);
  assert.match(vista.contenedor.textContent, /Alumno A/);
  ocupante = 'Alumno B';
  await React.act(async () => { await avisar(); });
  await vista.actualizar();
  assert.match(vista.contenedor.textContent, /Alumno B/);
  const boton = [...vista.contenedor.querySelectorAll('button')].find(b => b.textContent.includes('Desconectar'));
  await React.act(async () => boton.click());
  await vista.actualizar();
  assert.equal(liberaciones, 1);
  assert.match(vista.contenedor.textContent, /Tunel libre/);
  assert.match(vista.contenedor.textContent, /Historial 2/);
  await vista.render('otro-docente');
  assert.equal(cerrado, 1);
});
