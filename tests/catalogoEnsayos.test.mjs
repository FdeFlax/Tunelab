import assert from "node:assert/strict";
import fs from "node:fs";
import test, { after } from "node:test";
import vm from "node:vm";
import { Window } from "happy-dom";
import * as React from "react";

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const { createRoot } = await import("react-dom/client");
const query = await import("@tanstack/react-query");
after(() => window.happyDOM.close());

const pendiente = () => {
  let resolver;
  const promesa = new Promise(resolve => { resolver = resolve; });
  return { promesa, resolver };
};

async function montar(t, opciones) {
  let resultado, usuario = "alumno", rol = "alumno";
  const contexto = vm.createContext({ window, document, console });
  const servicios = {
    leerIdentidadApi: () => ({ identificador: usuario, rol }),
    asegurarUsuarioApi() {}, listarEnsayosApi() {}, listarMedicionesEnsayoApi() {},
    cargarMedicionApiCompleta() {}, crearEnsayoDesdeApi() {},
  };
  const dependencias = { react: React, "@tanstack/react-query": query };
  const modulo = new vm.SourceTextModule(fs.readFileSync(new URL("../src/logicaPantallas/useEnsayos.js", import.meta.url), "utf8"), { context: contexto });
  await modulo.link(nombre => {
    const valores = dependencias[nombre] || servicios;
    return new vm.SyntheticModule(Object.keys(valores), function () {
      for (const [clave, valor] of Object.entries(valores)) this.setExport(clave, valor);
    }, { context: contexto });
  });
  await modulo.evaluate();
  const cliente = new query.QueryClient({ defaultOptions: { queries: { retry: false } } });
  const contenedor = document.createElement("div"); document.body.append(contenedor);
  const raiz = createRoot(contenedor);
  function Prueba() { resultado = modulo.namespace.useCatalogoEnsayos(opciones); return null; }
  async function render(identificador = usuario, nuevoRol = rol, nuevasOpciones = opciones) {
    usuario = identificador; rol = nuevoRol; opciones = nuevasOpciones;
    await React.act(async () => raiz.render(React.createElement(query.QueryClientProvider, { client: cliente }, React.createElement(Prueba))));
    await actualizar();
  }
  const actualizar = () => React.act(async () => { await new Promise(r => setTimeout(r, 25)); });
  const desmontar = () => React.act(async () => raiz.unmount());
  t.after(async () => { await desmontar(); cliente.clear(); contenedor.remove(); });
  await render();
  return { leer: () => resultado, actualizar, desmontar, render, cliente };
}

test("Docente precarga una vez por ensayo y reutiliza la lista al seleccionarlo", async t => {
  const llamadas = [];
  const vista = await montar(t, {
    listarEnsayos: async () => [{ id: 1 }, { id: 2 }],
    listarMediciones: async id => { llamadas.push(id); return [{ id: id * 10 }]; },
    precargar: true, mensajeError: "Error",
  });
  assert.deepEqual(llamadas, [1, 2]);
  await React.act(async () => vista.leer().setEnsayoId(2));
  await vista.actualizar();
  assert.equal(vista.leer().mediciones[0].id, 20);
  assert.deepEqual(llamadas, [1, 2]);
});

test("una respuesta tardía no sustituye las mediciones del ensayo seleccionado", async t => {
  const primera = pendiente();
  const vista = await montar(t, {
    listarEnsayos: async () => [{ id: 1 }, { id: 2 }],
    listarMediciones: id => id === 1 ? primera.promesa : Promise.resolve([{ id: 20 }]),
    mensajeError: "Error",
  });
  await React.act(async () => vista.leer().setEnsayoId(2));
  await vista.actualizar();
  await React.act(async () => primera.resolver([{ id: 10 }]));
  await vista.actualizar();
  assert.equal(vista.leer().ensayo.id, 2);
  assert.equal(vista.leer().mediciones[0].id, 20);
});

test("la recarga retira un ensayo eliminado y descarta la respuesta anterior", async t => {
  const antigua = pendiente();
  let numero = 0;
  const vista = await montar(t, {
    listarEnsayos: () => ++numero === 1 ? antigua.promesa : Promise.resolve([{ id: 2, total_mediciones: 0 }]),
    listarMediciones: async () => [], mensajeError: "Error",
  });
  await React.act(async () => { await vista.leer().recargar(); });
  await vista.actualizar();
  await React.act(async () => antigua.resolver([{ id: 1 }]));
  await vista.actualizar();
  assert.equal(vista.leer().ensayos.length, 1);
  assert.equal(vista.leer().ensayo.id, 2);
});

test("recargar actualiza los contadores de ensayos visitados anteriormente", async t => {
  let total = 2;
  const vista = await montar(t, {
    listarEnsayos: async () => [{ id: 1, total_mediciones: total }, { id: 2, total_mediciones: 0 }],
    listarMediciones: async id => id === 1 ? [{ id: 10 }, { id: 11 }] : [],
    mensajeError: "Error",
  });
  assert.equal(vista.leer().conteos[1], 2);
  await React.act(async () => vista.leer().setEnsayoId(2));
  await vista.actualizar();
  total = 1;
  await React.act(async () => { await vista.leer().recargar(); });
  await vista.actualizar();
  assert.equal(vista.leer().conteos[1], 1);
});

test("mantiene ensayo y medición seleccionados aunque cambie el orden del catálogo", async t => {
  let lista = [{ id: 1 }, { id: 2 }];
  const vista = await montar(t, {
    listarEnsayos: async () => lista,
    listarMediciones: async id => [{ id: id * 10 }], mensajeError: "Error",
  });
  await React.act(async () => vista.leer().setMedicionId(10));
  lista = [{ id: 2 }, { id: 1 }];
  await React.act(async () => { await vista.leer().recargar(); });
  await vista.actualizar();
  assert.equal(vista.leer().ensayo.id, 1);
  assert.equal(vista.leer().medicion.id, 10);
});

test("otro usuario, rol o vista no reutilizan listas con los mismos identificadores", async t => {
  const original = pendiente();
  let signalAnterior;
  const opciones = {
    listarEnsayos: async () => [{ id: 1 }],
    listarMediciones: (_id, signal) => { signalAnterior = signal; return original.promesa; },
    mensajeError: "Error",
  };
  const vista = await montar(t, opciones);
  await vista.render('otro', 'alumno', { ...opciones,
    listarMediciones: async () => [{ id: 10, nombre: 'Otro usuario' }],
  });
  assert.equal(signalAnterior.aborted, true);
  await React.act(async () => original.resolver([{ id: 10, nombre: 'Usuario anterior' }]));
  assert.equal(vista.leer().mediciones[0].nombre, 'Otro usuario');
  await vista.render('otro', 'profesor', { ...opciones,
    listarMediciones: async () => [{ id: 10, nombre: 'Otro rol' }],
  });
  assert.equal(vista.leer().mediciones[0].nombre, 'Otro rol');
  await vista.render('otro', 'profesor', { ...opciones, precargar: true,
    listarMediciones: async () => [{ id: 10, nombre: 'Vista docente' }],
  });
  assert.equal(vista.leer().mediciones[0].nombre, 'Vista docente');
});

test("Docente conserva las mediciones de ensayos no seleccionados y las actualiza con el aviso", async t => {
  let nombre = 'Buscar esta medición';
  const vista = await montar(t, {
    listarEnsayos: async () => [{ id: 1 }, { id: 2 }],
    listarMediciones: async id => [{ id: id * 10, nombre }],
    precargar: true, mensajeError: 'Error',
  });
  assert.equal(vista.leer().ensayo.id, 1);
  assert.equal(vista.leer().porEnsayo[2][0].nombre, nombre);
  nombre = 'Nombre actualizado';
  await React.act(async () => window.dispatchEvent(new window.Event('tunelab:registro-actualizado')));
  await vista.actualizar();
  assert.equal(vista.leer().porEnsayo[1][0].nombre, nombre);
  assert.equal(vista.leer().porEnsayo[2][0].nombre, nombre);
});

test("un error del catálogo permite reintentar sin reinstanciar el hook", async t => {
  let fallar = true;
  const vista = await montar(t, {
    listarEnsayos: async () => { if (fallar) throw new Error('Sin conexión'); return [{ id: 1 }]; },
    listarMediciones: async () => [{ id: 10 }], mensajeError: 'Error visible',
  });
  assert.equal(vista.leer().error, 'Error visible');
  fallar = false;
  await React.act(async () => { await vista.leer().recargar(); });
  await vista.actualizar();
  assert.equal(vista.leer().error, '');
  assert.equal(vista.leer().mediciones[0].id, 10);
});

test("una petición anterior al borrado no restaura la medición retirada de la caché", async t => {
  const anterior = pendiente();
  let veces = 0, signal;
  const vista = await montar(t, {
    listarEnsayos: async () => [{ id: 1 }],
    listarMediciones: (_id, recibido) => {
      if (++veces === 1) return Promise.resolve([{ id: 10 }, { id: 11 }]);
      if (veces === 2) { signal = recibido; return anterior.promesa; }
      return Promise.resolve([{ id: 11 }]);
    }, mensajeError: 'Error',
  });
  await React.act(async () => { void vista.leer().recargar(); });
  await React.act(async () => {
    vista.leer().setMediciones(lista => lista.filter(m => m.id !== 10));
    await vista.leer().recargar();
  });
  await vista.actualizar();
  assert.equal(signal.aborted, true);
  await React.act(async () => anterior.resolver([{ id: 10 }, { id: 11 }]));
  assert.deepEqual(Array.from(vista.leer().mediciones, m => m.id), [11]);
});
