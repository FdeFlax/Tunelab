import { leerIdentidadApi, pedirApi, versionSesionApi } from "./clienteApi";
import { crearDetalleMedicionDocente, crearMedicionDesdeApi } from "../mediciones/adaptarRegistros.js";

function claveCatalogoEnsayos() {
  const { identificador, rol } = leerIdentidadApi() || {};
  return ["catalogo-ensayos", identificador, rol];
}
export function claveListaEnsayos(origen) {
  const clave = claveCatalogoEnsayos();
  clave.push("ensayos");
  if (origen) clave.push(origen);
  return clave;
}
export function claveListaMediciones(ensayoid, origen) {
  const clave = claveCatalogoEnsayos();
  clave.push("mediciones", ensayoid);
  if (origen) clave.push(origen);
  return clave;
}
export function claveDetalleMedicion(medicion = {}, origen) {
  const { identificador, rol } = leerIdentidadApi() || {};
  if (medicion == null) medicion = {};
  const clave = ["detalle-medicion", identificador, rol, medicion.ensayo_id];
  if (medicion.id != null) clave.push(medicion.id);
  if (origen) clave.push(origen, medicion.estado);
  return clave;
}



export async function actualizarConsultasEnsayo(cliente, ensayoid, sesion) {
  if(sesion!== versionSesionApi) return;
  const ensayos={queryKey: claveListaEnsayos() };
  const mediciones= { queryKey: claveListaMediciones(ensayoid) };
  await Promise.all([cliente.cancelQueries(ensayos), cliente.cancelQueries(mediciones)]);
  if (sesion !== versionSesionApi) 
    return;
  await Promise.all([cliente.invalidateQueries(ensayos), cliente.invalidateQueries(mediciones)]);
}

export async function retirarRegistroBorrado(cliente, { ensayoid, medicionid }, sesion) {
  if (sesion!==versionSesionApi) return;
  const ensayos={queryKey:claveListaEnsayos() };
  const mediciones={queryKey:claveListaMediciones(ensayoid) };
  const detalles={queryKey:claveDetalleMedicion({ensayo_id: ensayoid,id:medicionid }) };
  const {identificador ,rol} =leerIdentidadApi();
  const estado = {queryKey: ['estado-tunel',identificador,rol,sesion],exact: true };
  cliente.removeQueries(detalles);
  await Promise.all([ensayos, mediciones, estado].map(filtro => cliente.cancelQueries(filtro)));
 
  if (sesion !==versionSesionApi) return;

  if (medicionid!=null) {
    cliente.setQueriesData(mediciones, lista => lista?.filter(m=>m.id!==medicionid));
  }else {
    cliente.removeQueries(mediciones);
    cliente.setQueriesData(ensayos,lista=>lista?.filter(e =>e.id!==ensayoid));
  }

  cliente.setQueryData(estado.queryKey, actual => {
    const captura = actual?.captura;
    if (captura?.ensayo_id === ensayoid && (medicionid == null || captura.id === medicionid)) {
      return { ...actual, captura: null };
    }
    return undefined;
  });

  await Promise.all([ensayos, mediciones, estado].map(filtro => cliente.invalidateQueries(filtro)));
}

export async function listarEnsayosApi(signal) {
  return pedirApi("/ensayos", {signal});
}

export async function crearEnsayoApi({ nombre, objetivo, descripcion }) {
  return pedirApi("/ensayos", {  method: "POST", body: JSON.stringify({nombre,objetivo,descripcion,}), });
}


export async function actualizarEnsayoApi(ensayoid, { nombre, objetivo, descripcion }) {
  return pedirApi(`/ensayos/${ensayoid}`, {method: "PUT", body: JSON.stringify({nombre,objetivo,descripcion,}), });
}
export async function borrarEnsayoApi(ensayoid) {
  return pedirApi(`/ensayos/${ensayoid}`, {
    method: "DELETE",
  });
}

export async function listarMedicionesEnsayoApi(ensayoid, signal) {
  return pedirApi(`/ensayos/${ensayoid}/mediciones`, {signal});
}

export async function listarEnsayosDocenteApi(signal) {
  return pedirApi("/docente/ensayos", {signal});
}

export async function listarMedicionesDocenteApi(ensayoid, signal) {
  return pedirApi(`/docente/ensayos/${ensayoid}/mediciones`, {signal});
}
export async function listarMuestrasMedicionDocenteApi(medicionid, signal) {
  return pedirApi(`/docente/mediciones/${medicionid}/muestras`,{signal});
}

export async function borrarMedicionDocenteApi(medicionid) {
  return pedirApi(`/docente/mediciones/${medicionid}`,{method: "DELETE",});
}

export async function borrarEnsayoDocenteApi(ensayoid) {
  return pedirApi(`/docente/ensayos/${ensayoid}`,{method:"DELETE",});
}

export async function listarMuestrasMedicionApi(medicionid, signal) {
  return pedirApi(`/mediciones/${medicionid}/muestras`,{signal});
}
export async function borrarMedicionApi(medicionid) {
  return pedirApi(`/mediciones/${medicionid}`, {method: "DELETE",});
}

export async function cargarMedicionDocenteCompleta(medicion, signal) {
  const muestras = await listarMuestrasMedicionDocenteApi(medicion.id, signal);
  return crearDetalleMedicionDocente(medicion, muestras);
}

export async function cargarMedicionApiCompleta(medicion, signal) {
  const muestras = await listarMuestrasMedicionApi(medicion.id, signal);
  return crearMedicionDesdeApi(medicion, muestras);
}
