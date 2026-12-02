import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { consultaTunel, estadoDesdeConsulta, ejecutarOrdenTunel } from "../servicios/tunel/tunelApi";
import { conectarTunelApi, desconectarTunelApi, verConexionTunelApi } from "../servicios/api/controlApi";
import { leerIdentidadApi, versionSesionApi } from "../servicios/api/clienteApi";
import { claveCatalogoEnsayos, listarMedicionesEnsayoApi } from "../servicios/api/registroApi";
import { crearEnsayoDesdeApi } from "../servicios/mediciones/adaptarRegistros";
import { useEnsayosPersistidos } from "./useEnsayos";
import useBorradorSincronizado from "./useBorradorSincronizado";

export const ContextoTunel = createContext(null);

export function useTunel() {
  return useContext(ContextoTunel);
}

// App monta una sola consulta; las pantallas reciben su resultado por contexto.
export function useEstadoTunel() {
  const cliente = useQueryClient();
  const { identificador: usuario, rol } = leerIdentidadApi() || {};
  const sesion = versionSesionApi;
  const clave = ["estado-tunel", usuario, rol, sesion];
  const orden = useMutation({
    scope: { id: "orden-tunel" },
    networkMode: "always",
    retry: false,
    mutationFn: solicitud => ejecutarOrdenTunel(cliente, solicitud),
  });
  const { data, isError, dataUpdatedAt } = useQuery({
    ...consultaTunel(cliente, clave),
    enabled: Boolean(usuario) && !orden.isPending,
    refetchInterval: 1000,
    refetchIntervalInBackground: true,
  });
  const estadoTunel = useMemo(() => estadoDesdeConsulta({ data, isError, dataUpdatedAt }),
    [data, isError, dataUpdatedAt]);
  const [seleccion, seleccionarEnsayo] = useBorradorSincronizado(sesion, null);
  const capturaId = data?.captura?.id;
  const estadoCaptura = data?.captura?.estado;
  useEffect(() => {
    if (usuario && capturaId) {
      void cliente.invalidateQueries({ queryKey: ["catalogo-ensayos", usuario, rol] });
    }
  }, [cliente, usuario, rol, capturaId, estadoCaptura]);

  const ensayoCapturando = `api-ensayo-${data?.captura?.ensayo_id}`;
  if (estadoTunel.medActiva && seleccion !== ensayoCapturando) seleccionarEnsayo(ensayoCapturando);

  const catalogo = useEnsayosPersistidos();
  const guardados = catalogo.data ?? [];
  const mediciones = useQueries({
    queries: guardados.map(ensayo => ({
      queryKey: [...claveCatalogoEnsayos(), "mediciones", ensayo.id],
      queryFn: ({ signal }) => listarMedicionesEnsayoApi(ensayo.id, signal),
      staleTime: 30000,
      refetchOnWindowFocus: "always",
    })),
  });
  const ensayos = guardados.map((ensayo, indice) => {
    const adaptado = crearEnsayoDesdeApi(ensayo, mediciones[indice].data ?? []);
    adaptado.medicionesDisponibles = Boolean(mediciones[indice].data);
    // El informe recién capturado conserva sus muestras completas hasta que se consulte Registro.
    const resumen = estadoTunel.resumenUltMed;
    if (resumen && ensayo.id === estadoTunel.capturaApi?.ensayo_id) {
      adaptado.mediciones = [resumen, ...adaptado.mediciones.filter(m => m.id !== resumen.id)];
    }
    return adaptado;
  });
  let ensayoActivoId = estadoTunel.medActiva ? ensayoCapturando : seleccion;
  if (!estadoTunel.medActiva && !ensayos.some(ensayo => ensayo.id === ensayoActivoId)) {
    ensayoActivoId = ensayos[0]?.id ?? null;
  }
  const ensayoCaptura = ensayos.find(ensayo => ensayo.apiId === estadoTunel.capturaApi?.ensayo_id);
  let resumenUltMed = estadoTunel.resumenUltMed;
  if (resumenUltMed) {
    resumenUltMed = { ...resumenUltMed, ensayoNombre: ensayoCaptura?.nombre || "" };
  }

  function iniciarMedicion(datos) {
    const claveIntento = `tunelab_inicio_medicion_${usuario}_${datos.ensayo_id}`;
    const solicitud = JSON.stringify(datos);
    const pendiente = JSON.parse(window.sessionStorage.getItem(claveIntento) || "null");
    const intento = pendiente?.solicitud === solicitud ? pendiente.clave : crypto.randomUUID();
    window.sessionStorage.setItem(claveIntento, JSON.stringify({ solicitud, clave: intento }));
    return orden.mutateAsync({ accion: "iniciar", datos: { ...datos, clave: intento }, clave, claveIntento });
  }

  function detenerMedicion() {
    const captura = cliente.getQueryData(clave)?.captura;
    if (captura?.estado !== "en_curso") return Promise.reject(new Error("No hay una medición que detener"));
    return orden.mutateAsync({ accion: "detener", datos: captura.id, clave });
  }

  return {
    estadoTunel: { ...estadoTunel, ensayos, ensayoActivoId, resumenUltMed },
    accionesTunel: {
      iniciarMedicion, detenerMedicion,
      apagarTunel: () => orden.mutateAsync({ accion: "apagar", clave }),
      eliminarMedicion: id => orden.mutateAsync({ accion: "borrar", datos: id, clave }),
      activarEnsayo(id) {
        if (!estadoTunel.medActiva && ensayos.some(ensayo => ensayo.id === id)) seleccionarEnsayo(id);
      },
    },
  };
}

export function useConexionTunel() {
  const cliente = useQueryClient();
  const { identificador: usuario, rol } = leerIdentidadApi() || {};
  const clave = ["conexion-tunel", usuario, rol];
  const consulta = useQuery({
    queryKey: clave,
    queryFn: ({ signal }) => verConexionTunelApi(signal),
    enabled: Boolean(usuario),
    refetchOnWindowFocus: "always",
    networkMode: "always",
  });
  const [avisoConexion, setAvisoConexion] = useState('');

  function mismaSesion() {
    const actual = leerIdentidadApi();
    return actual?.identificador === usuario && actual?.rol === rol;
  }

  async function guardarConexion(respuesta) {
    await cliente.cancelQueries({ queryKey: clave, exact: true });
    if (!mismaSesion()) return false;
    cliente.setQueryData(clave, respuesta);
    return true;
  }

  async function refrescarConexion() {
    await cliente.cancelQueries({ queryKey: clave, exact: true });
    if (mismaSesion()) await cliente.invalidateQueries({ queryKey: clave, exact: true });
  }

  async function conectar() {
    try {
      const respuesta = await conectarTunelApi();
      if (await guardarConexion(respuesta)) setAvisoConexion(respuesta.mensaje || '');
    } catch {
      if (mismaSesion()) setAvisoConexion('No se ha podido conectar con el túnel');
    }
  }

  async function desconectar({
    mensaje = 'Túnel desconectado',
    error = 'No se ha podido desconectar el túnel',
  } = {}) {
    try {
      const respuesta = await desconectarTunelApi();
      const actualizada = await guardarConexion(respuesta);
      if (!actualizada) return;
      setAvisoConexion(respuesta.ocupado ? '' : respuesta.mensaje || mensaje);
      await refrescarConexion();
    } catch {
      if (mismaSesion()) setAvisoConexion(error);
    }
  }

  return {
    conexion: consulta.isError ? null : consulta.data ?? null,
    avisoConexion: avisoConexion || (consulta.isError ? "No se ha podido consultar la conexión con el túnel." : ""),
    setAvisoConexion, conectar, desconectar, refrescarConexion,
  };
}
