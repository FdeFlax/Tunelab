import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { QueryClient } from '@tanstack/react-query';

async function preparar() {
  const plazos = [];
  let opcionesFetch;
  const contexto = vm.createContext({
    AbortController, DOMException,
    // Simula un navegador sin AbortSignal.any ni AbortSignal.timeout.
    setTimeout(disparar, ms) { plazos.push({ ms, disparar, cancelado: false }); return plazos.length - 1; },
    clearTimeout(id) { plazos[id].cancelado = true; },
    window: { sessionStorage: { getItem: () => null } },
    fetch: (_url, opciones) => {
      opcionesFetch = opciones;
      return new Promise((_resolve, reject) => {
        opciones.signal.addEventListener('abort', () => reject(opciones.signal.reason), { once: true });
      });
    },
  });
  const modulo = new vm.SourceTextModule(readFileSync(new URL('../src/servicios/api/clienteApi.js', import.meta.url), 'utf8'), {
    context: contexto, initializeImportMeta: meta => { meta.env = {}; },
  });
  await modulo.link(() => new vm.SyntheticModule(['QueryClient'], function () {
    this.setExport('QueryClient', QueryClient);
  }, { context: contexto }));
  await modulo.evaluate();
  return { pedir: modulo.namespace.pedirApi, plazos, opciones: () => opcionesFetch };
}

test('una señal de TanStack Query conserva el límite de diez segundos', async () => {
  const api = await preparar();
  const consulta = new AbortController();
  const resultado = api.pedir('/ensayos', { signal: consulta.signal }).catch(e => e);
  assert.equal(api.plazos[0].ms, 10000);
  api.plazos[0].disparar();
  assert.equal((await resultado).name, 'TimeoutError');
  assert.equal(api.plazos[0].cancelado, true);
  assert.equal(consulta.signal.aborted, false);
});

test('cancelar una consulta interrumpe la petición sin esperar al límite', async () => {
  const api = await preparar();
  const consulta = new AbortController();
  const resultado = api.pedir('/ensayos', { signal: consulta.signal }).catch(e => e);
  consulta.abort(new Error('Consulta cancelada'));
  assert.match((await resultado).message, /Consulta cancelada/);
  assert.equal(api.plazos[0].cancelado, true);
});

test('el envío de geometría puede conservar sus 25 segundos sin enviar esa opción al servidor', async () => {
  const api = await preparar();
  const resultado = api.pedir('/flujo3d/calculos', { method: 'POST', tiempoLimiteMs: 25000 }).catch(e => e);
  assert.equal(api.plazos[0].ms, 25000);
  assert.equal(api.opciones().tiempoLimiteMs, undefined);
  assert.equal(api.opciones().method, 'POST');
  api.plazos[0].disparar();
  assert.equal((await resultado).name, 'TimeoutError');
});
