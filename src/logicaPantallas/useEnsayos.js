import { isCancelledError, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { leerIdentidadApi } from '../servicios/api/clienteApi';
import { useCallback, useEffect, useState } from "react";
import {
  asegurarUsuarioApi,
  listarEnsayosApi,
  listarMedicionesEnsayoApi,
  cargarMedicionApiCompleta,
} from "../servicios/api/registroApi";
import { crearEnsayoDesdeApi } from "../servicios/mediciones/adaptarRegistros";

export function useCatalogoEnsayos({ listarEnsayos, listarMediciones, precargar = false, mensajeError }) {
  const cliente = useQueryClient();
  const { identificador: usuario, rol } = leerIdentidadApi() || {};
  const origen = precargar ? 'docente' : 'registro';
  const clave = ['catalogo-ensayos', usuario, rol, origen];
  const [seleccion, seleccionarEnsayo] = useState(null);
  const [medicionId, seleccionarMedicion] = useState(null);
  const catalogo = useQuery({
    queryKey: [...clave, 'ensayos'],
    queryFn: ({ signal }) => listarEnsayos(signal),
    enabled: Boolean(usuario),
  });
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
      queryKey: [...clave, 'mediciones', e.id],
      queryFn: ({ signal }) => listarMediciones(e.id, signal),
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

  const recargar = useCallback(async () => {
    const filtro = { queryKey: ['catalogo-ensayos', usuario, rol, origen] };
    await cliente.cancelQueries(filtro);
    await cliente.invalidateQueries(filtro);
  }, [cliente, usuario, rol, origen]);

  useEffect(() => {
    const refrescar = () => { if (!document.hidden) void recargar(); };
    window.addEventListener("focus", refrescar);
    window.addEventListener("tunelab:registro-actualizado", refrescar);
    return () => {
      window.removeEventListener("focus", refrescar);
      window.removeEventListener("tunelab:registro-actualizado", refrescar);
    };
  }, [recargar]);

  function setEnsayoId(id) {
    seleccionarEnsayo(id);
    seleccionarMedicion(null);
  }

  function setEnsayos(cambio) {
    cliente.setQueryData([...clave, 'ensayos'], cambio);
  }

  function setMediciones(cambio) {
    cliente.setQueryData([...clave, 'mediciones', ensayo?.id], cambio);
  }

  return { ensayos, setEnsayos, ensayo, setEnsayoId, mediciones, setMediciones,
    medicion, medicionId, setMedicionId: seleccionarMedicion, porEnsayo, conteos,
    error: catalogo.isError ? mensajeError : '',
    cargando: catalogo.isLoading || (precargar && consultas.some(c => c.isLoading)), recargar };
}

export function useDetalleMedicion(medicionApiSeleccionada, usaApi = true, cargar = cargarMedicionApiCompleta) {
  const cliente = useQueryClient();
  const usuario = leerIdentidadApi()?.identificador;
  const origen = cargar === cargarMedicionApiCompleta ? 'registro' : 'docente';

  function opcionesConsulta(medicion) {
    return {
      queryKey: ['detalle-medicion', usuario, origen, medicion?.id],
      queryFn: ({ signal }) => cargar(medicion, signal),
    };
  }

  const consulta = useQuery({
    ...opcionesConsulta(medicionApiSeleccionada),
    enabled: Boolean(usaApi && medicionApiSeleccionada?.id),
    // Al seleccionar una descarga recién resuelta, reutilizar esa misma lectura.
    staleTime: 1000,
  });

  async function cargarDetalle(medicion) {
    const opciones = { ...opcionesConsulta(medicion), staleTime: 0 };
    try {
      return await cliente.fetchQuery(opciones);
    } catch (error) {
      if (!isCancelledError(error) || leerIdentidadApi()?.identificador !== usuario) throw error;
      // Cambiar la selección cancela el informe, pero no la descarga solicitada.
      return cliente.fetchQuery(opciones);
    }
  }

  async function retirarDetalle(medicion) {
    const filtro = { queryKey: opcionesConsulta(medicion).queryKey, exact: true };
    await cliente.cancelQueries(filtro);
    cliente.removeQueries(filtro);
  }

  return {
    medicionApiDetalle: usaApi && medicionApiSeleccionada ? consulta.data ?? null : null,
    cargarDetalle, retirarDetalle, reintentarDetalle: consulta.refetch,
    errorDetalle: usaApi && medicionApiSeleccionada && consulta.isError ? 'No se han podido cargar las muestras de esta medición.' : '',
    cargandoDetalle: consulta.isLoading,
  };
}

export function useEnsayosPersistidos(usuario, accionesTunel) {
  useEffect(() => {
    if (!usuario) return;
    let cancelado = false;

    async function cargar() {
      try {
        await asegurarUsuarioApi(usuario);
        if (cancelado) return;
        const ensayos = await listarEnsayosApi();
        if (cancelado) return;

        const guardados = await Promise.all(ensayos.map(async ensayo => {
          const mediciones = await listarMedicionesEnsayoApi(ensayo.id);
          if (cancelado) return null;
          return crearEnsayoDesdeApi(ensayo, mediciones);
        }));

        if (!cancelado) accionesTunel.cargarEnsayosPersistidos?.(guardados);
      } catch (error) {
        if (!cancelado) console.warn('No se han podido recuperar los ensayos guardados.', error);
      }
    }

    void cargar();
    return () => { cancelado = true; };
  }, [usuario, accionesTunel]);
}
