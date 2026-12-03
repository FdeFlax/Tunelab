import { leerIdentidadApi, pedirApi, versionSesionApi } from "./clienteApi";
import { crearDetalleMedicionDocente, crearMedicionDesdeApi } from "../mediciones/adaptarRegistros.js";

function claveCatalogoEnsayos() {
  const { identificador, rol } = leerIdentidadApi() || {};
  return ["catalogo-ensayos", identificador, rol];
}

// Sin origen, el prefijo permite actualizar las vistas normal y docente.
export function claveListaEnsayos(origen) {
  const clave = [...claveCatalogoEnsayos(), "ensayos"];
  return origen ? [...clave, origen] : clave;
}

export function claveListaMediciones(ensayoId, origen) {
  const clave = [...claveCatalogoEnsayos(), "mediciones", ensayoId];
  return origen ? [...clave, origen] : clave;
}

export function claveDetalleMedicion(medicion = {}, origen) {
  const { identificador, rol } = leerIdentidadApi() || {};
  const clave = ["detalle-medicion", identificador, rol, medicion?.ensayo_id];
  if (medicion?.id != null) clave.push(medicion.id);
  // El prefijo selecciona todo un ensayo o todas las variantes de una medición.
  return origen ? [...clave, origen, medicion?.estado] : clave;
}

export async function actualizarConsultasEnsayo(cliente, ensayoId, sesion) {
  if (sesion !== versionSesionApi) return;
  const filtros = [
    { queryKey: claveListaEnsayos() },
    { queryKey: claveListaMediciones(ensayoId) },
  ];
  await Promise.all(filtros.map(filtro => cliente.cancelQueries(filtro)));
  if (sesion !== versionSesionApi) return;
  await Promise.all(filtros.map(filtro => cliente.invalidateQueries(filtro)));
}

export async function retirarRegistroBorrado(cliente, { ensayoId, medicionId }, sesion) {
  if (sesion !== versionSesionApi) return;
  const ensayos = { queryKey: claveListaEnsayos() };
  const mediciones = { queryKey: claveListaMediciones(ensayoId) };
  const detalles = { queryKey: claveDetalleMedicion({ ensayo_id: ensayoId, id: medicionId }) };
  const { identificador, rol } = leerIdentidadApi();
  const estado = { queryKey: ['estado-tunel', identificador, rol, sesion], exact: true };
  // Eliminar también cancela las lecturas del informe, sin permitir reintentarlas.
  cliente.removeQueries(detalles);
  await Promise.all([ensayos, mediciones, estado].map(filtro => cliente.cancelQueries(filtro)));
  if (sesion !== versionSesionApi) return;

  if (medicionId != null) {
    cliente.setQueriesData(mediciones, lista => lista?.filter(m => m.id !== medicionId));
  } else {
    cliente.removeQueries(mediciones);
    cliente.setQueriesData(ensayos, lista => lista?.filter(e => e.id !== ensayoId));
  }
  cliente.setQueryData(estado.queryKey, actual => {
    const captura = actual?.captura;
    if (captura?.ensayo_id === ensayoId && (medicionId == null || captura.id === medicionId)) {
      return { ...actual, captura: null };
    }
    return undefined;
  });
  // Un borrado confirmado permanece visible aunque falle la siguiente lectura.
  await Promise.all([ensayos, mediciones, estado].map(filtro => cliente.invalidateQueries(filtro)));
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
