import { QueryClient } from '@tanstack/react-query';
export const consultasApi = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 0 }, mutations: { retry: false } } });
//para identif, sesuin actual
export let versionSesionApi = 0;
export const API_URL = import.meta.env.VITE_API_URL|| "http://127.0.0.1:8010/api";
const CLAVE_IDENTIDAD_API="tunelab_identidad_api";
function guardarIdentidadApi(identidad) {
  const datos = JSON.stringify(identidad);
  window.sessionStorage.setItem(CLAVE_IDENTIDAD_API, datos);
}
function cargarIdentidadApi() {
  const datos = window.sessionStorage.getItem(CLAVE_IDENTIDAD_API);
  if (!datos) {return null;}
  return JSON.parse(datos);
}
export class ErrorApi extends Error {
  constructor(mensaje,respuesta,detalle = "") {
    super(mensaje);
    this.name= "ErrorApi";
    this.respuesta=respuesta;
    this.detalle=detalle;
  }
}
export function configurarIdentidadApi(usuarioActual = {}) {
  const identidad = {
    identificador:usuarioActual.usuario||usuarioActual.id||"usuario-local",
    nombre:usuarioActual.nombre||"Usuario UACloud",
    email:usuarioActual.email||"",
    rol: usuarioActual.rol||"alumno",
  };

  const anterior = leerIdentidadApi();
  if (anterior?.identificador!== identidad.identificador||anterior?.rol!==identidad.rol) {
    versionSesionApi++;
    consultasApi.removeQueries();
  }
  guardarIdentidadApi(identidad);
}
function obtenerCabecerasIdentidad() {
  try {
    const identidad=cargarIdentidadApi();
    if (identidad&&identidad.identificador) {
      return {"X-Usuario-Uacloud":identidad.identificador };
    }
    return {};
  } catch {
    return {};
  }
}

export async function pedirApi(ruta, opciones = {}) {
  const { signal, tiempoLimiteMs = 10000, ...opcionesFetch } = opciones;
  const controlador = new AbortController();
  function cancelar() {
    controlador.abort(signal.reason);
  }
  if (signal) {
    if (signal.aborted) {
      cancelar();
    } else {
      signal.addEventListener("abort", cancelar, { once: true });
    }
  }

  const temporizador = setTimeout(() => {
    controlador.abort(new DOMException("Tiempo de espera agotado", "TimeoutError"));
  }, tiempoLimiteMs);

  try {
    const cabeceras = {
      "Content-Type": "application/json",
      ...obtenerCabecerasIdentidad(),
      ...(opciones.headers || {})
    };

    const respuesta = await fetch(API_URL + ruta, {
      ...opcionesFetch,
      signal: controlador.signal,
      headers: cabeceras
    });

    if (!respuesta.ok) {
      let detalle = "";
      try {
        const datosError = await respuesta.json();
        detalle = datosError.detail || datosError.mensaje || "";
      } catch {
        detalle = "";
      }
      throw new ErrorApi("Error API" + respuesta.status, respuesta, detalle);
    }
    if (respuesta.status === 204) {
      return null;
    }
    return await respuesta.json();
  } finally {
    clearTimeout(temporizador);
    if (signal) {
      signal.removeEventListener("abort", cancelar);
    }
  }
}

export function leerIdentidadApi() {
  try {
    return cargarIdentidadApi();
  } catch {
    return null;
  }
}

export function borrarIdentidadApi() {
  versionSesionApi++;
  consultasApi.removeQueries();
  window.sessionStorage.removeItem(CLAVE_IDENTIDAD_API);
}
