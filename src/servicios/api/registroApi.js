import { leerIdentidadApi, pedirApi } from "./clienteApi";
import { crearDetalleMedicionDocente, crearMedicionDesdeApi } from "../mediciones/adaptarRegistros.js";

export function claveCatalogoEnsayos(origen = "registro") {
  const { identificador, rol } = leerIdentidadApi() || {};
  return ["catalogo-ensayos", identificador, rol, origen];
}

export async function listarEnsayosApi(signal) {
  return pedirApi("/ensayos", { signal });
}

export async function crearEnsayoApi({ nombre, objetivo, descripcion }) {
  return pedirApi("/ensayos", {
    method: "POST",
    body: JSON.stringify({
      nombre,
      objetivo,
      descripcion,
    }),
  });
}


export async function actualizarEnsayoApi(ensayoId, { nombre, objetivo, descripcion }) {
  return pedirApi(`/ensayos/${ensayoId}`, {
    method: "PUT",
    body: JSON.stringify({
      nombre,
      objetivo,
      descripcion,
    }),
  });
}
export async function borrarEnsayoApi(ensayoId) {
  return pedirApi(`/ensayos/${ensayoId}`, {
    method: "DELETE",
  });
}

export async function listarMedicionesEnsayoApi(ensayoId, signal) {
  return pedirApi(`/ensayos/${ensayoId}/mediciones`, { signal });
}

export async function listarEnsayosDocenteApi(signal) {
  return pedirApi("/docente/ensayos", { signal });
}

export async function listarMedicionesDocenteApi(ensayoId, signal) {
  return pedirApi(`/docente/ensayos/${ensayoId}/mediciones`, { signal });
}
export async function listarMuestrasMedicionDocenteApi(medicionId, signal) {
  return pedirApi(`/docente/mediciones/${medicionId}/muestras`, { signal });
}

export async function borrarMedicionDocenteApi(medicionId) {
  return pedirApi(`/docente/mediciones/${medicionId}`, {
    method: "DELETE",
  });
}

export async function borrarEnsayoDocenteApi(ensayoId) {
  return pedirApi(`/docente/ensayos/${ensayoId}`, {
    method: "DELETE",
  });
}

export async function listarMuestrasMedicionApi(medicionId, signal) {
  return pedirApi(`/mediciones/${medicionId}/muestras`, { signal });
}

export async function borrarMedicionApi(medicionId) {
  return pedirApi(`/mediciones/${medicionId}`, {
    method: "DELETE",
  });
}

export async function cargarMedicionDocenteCompleta(medicion, signal) {
  const muestras = await listarMuestrasMedicionDocenteApi(medicion.id, signal);
  return crearDetalleMedicionDocente(medicion, muestras);
}

export async function cargarMedicionApiCompleta(medicion, signal) {
  const muestras = await listarMuestrasMedicionApi(medicion.id, signal);
  return crearMedicionDesdeApi(medicion, muestras);
}
