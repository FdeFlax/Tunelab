import { isCancelledError, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { leerIdentidadApi, versionSesionApi } from '../servicios/api/clienteApi';
import { useState } from "react";
import {
  claveListaEnsayos,
  claveListaMediciones,
  claveDetalleMedicion,
  listarEnsayosApi,
  cargarMedicionApiCompleta,
} from "../servicios/api/registroApi";

export function useEnsayosPersistidos(listarEnsayos = listarEnsayosApi, origen = "registro") {
  return useQuery({
    queryKey: claveListaEnsayos(origen),
    queryFn: ({ signal }) => listarEnsayos(signal),
    enabled: Boolean(leerIdentidadApi()?.identificador),
    staleTime: 30000,
    refetchOnWindowFocus: "always",
  });
}

export function useCatalogoEnsayos({ origen, listarEnsayos, listarMediciones, precargar = false, mensajeError }) {
  const [seleccion, seleccionarEnsayo] = useState(null);
  const [medicionId, seleccionarMedicion] = useState(null);
  const catalogo = useEnsayosPersistidos(listarEnsayos, origen);
  const ensayos = catalogo.data ?? [];
  const ensayo = ensayos.find(e => e.id === seleccion) || ensayos[0] || null;

  // Conservar la selección tras una recarga, o elegir el primero si se ha borrado.
  if (seleccion !== (ensayo?.id ?? null)) {
    seleccionarEnsayo(ensayo?.id ?? null);
    seleccionarMedicion(null);
  }

  // Docente necesita todas las mediciones para buscar; Registro solo las del ensayo abierto.
  const ensayosConsultados = ensayos.filter(e => precargar || e.id === ensayo?.id);
  const consultas = useQueries({
    queries: ensayosConsultados.map(e => ({
      queryKey: claveListaMediciones(e.id, origen),
      queryFn: ({ signal }) => listarMediciones(e.id, signal),
      staleTime: 30000,
      refetchOnWindowFocus: "always",
    })),
  });
  const porEnsayo = {};
  const conteos = Object.fromEntries(ensayos.map(e => [e.id, Number(e.total_mediciones || 0)]));
  ensayosConsultados.forEach((e, indice) => {
    const lista = consultas[indice].data;
    porEnsayo[e.id] = lista ?? [];
    if (lista) conteos[e.id] = lista.length;
  });
  const mediciones = porEnsayo[ensayo?.id] ?? [];
  const medicion = mediciones.find(m => m.id === medicionId) || null;
  const consultaSeleccionada = consultas[ensayosConsultados.findIndex(e => e.id === ensayo?.id)];

  function reintentarConsultas() {
    const fallidas = [catalogo, ...consultas].filter(consulta => consulta.isError);
    return Promise.all(fallidas.map(consulta => consulta.refetch()));
  }

  function setEnsayoId(id) {
    seleccionarEnsayo(id);
    seleccionarMedicion(null);
  }

  return { ensayos, ensayo, setEnsayoId, mediciones,
    medicion, medicionId, setMedicionId: seleccionarMedicion, porEnsayo, conteos,
    error: catalogo.isError ? mensajeError : '',
    errorMediciones: consultaSeleccionada?.isError ? 'No se han podido cargar las mediciones del ensayo.' : '',
    cargandoEnsayos: catalogo.isLoading, cargandoMediciones: Boolean(consultaSeleccionada?.isLoading),
    busquedaIncompleta: consultas.some(consulta => consulta.isError),
    cargando: catalogo.isLoading || (precargar && consultas.some(c => c.isLoading)), reintentarConsultas };
}

export function useDetalleMedicion(medicionApiSeleccionada, {
  habilitada = true, origen = 'registro', cargar = cargarMedicionApiCompleta,
} = {}) {
  const cliente = useQueryClient();

  function opcionesConsulta(medicion) {
    return {
      // Un informe terminado debe volver a cargar las muestras de una captura en curso.
      queryKey: claveDetalleMedicion(medicion, origen),
      queryFn: ({ signal }) => cargar(medicion, signal),
    };
  }

  const consulta = useQuery({
    ...opcionesConsulta(medicionApiSeleccionada),
    enabled: Boolean(habilitada && medicionApiSeleccionada?.id),
    // Al seleccionar una descarga recién resuelta, reutilizar esa misma lectura.
    staleTime: 1000,
  });

  async function cargarDetalle(medicion) {
    const sesion = versionSesionApi;
    const opciones = { ...opcionesConsulta(medicion), staleTime: 0 };
    let detalle;
    try {
      detalle = await cliente.fetchQuery(opciones);
    } catch (error) {
      const consultaRetirada = !cliente.getQueryState(opciones.queryKey);
      if (!isCancelledError(error) || sesion !== versionSesionApi || consultaRetirada) {
        throw error;
      }
      // Cambiar la selección cancela el informe, pero no la descarga solicitada.
      detalle = await cliente.fetchQuery(opciones);
    }
    if (sesion !== versionSesionApi) throw new Error('La sesión ha cambiado');
    return detalle;
  }

  return {
    medicionApiDetalle: habilitada && medicionApiSeleccionada ? consulta.data ?? null : null,
    cargarDetalle, reintentarDetalle: consulta.refetch,
    errorDetalle: habilitada && medicionApiSeleccionada && consulta.isError ? 'No se han podido cargar las muestras de esta medición.' : '',
    cargandoDetalle: consulta.isLoading,
  };
}
