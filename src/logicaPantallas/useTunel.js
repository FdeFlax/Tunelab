import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { consultaTunel, estadodesdeconsulta, ejecutarOrdenTunel } from "../servicios/tunel/tunelApi";
import { conectarTunelApi, desconectarTunelApi, verConexionTunelApi } from "../servicios/api/controlApi";
import { leerIdentidadApi, versionSesionApi } from "../servicios/api/clienteApi";
import { actualizarConsultasEnsayo, claveListaEnsayos } from "../servicios/api/registroApi";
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
    ...consultaTunel(clave),
    enabled: Boolean(usuario) && !orden.isPending,
    refetchInterval: 1000,
    refetchIntervalInBackground: true,
  });
  const estadotunel = useMemo(() => estadodesdeconsulta({ data, isError, dataUpdatedAt }),
    [data, isError, dataUpdatedAt]);
  const [seleccion, seleccionarEnsayo] = useBorradorSincronizado(sesion, null);
  const capturaId = data?.captura?.id;
  const estadoCaptura = data?.captura?.estado;
  const ensayoCapturando = data?.captura?.ensayo_id ?? null;
  useEffect(() => {
    if (usuario && capturaId && ensayoCapturando) {
      void actualizarConsultasEnsayo(cliente, ensayoCapturando, sesion);
    }
  }, [cliente, usuario, sesion, capturaId, estadoCaptura, ensayoCapturando]);

  if (estadotunel.medactiva && seleccion !== ensayoCapturando) seleccionarEnsayo(ensayoCapturando);

  const catalogo = useEnsayosPersistidos();
  const guardados = catalogo.data ?? [];
  const ensayos = guardados.map(crearEnsayoDesdeApi);
  let ensayoactivoid = estadotunel.medactiva ? ensayoCapturando : seleccion;
  if (!estadotunel.medactiva && !ensayos.some(ensayo => ensayo.id === ensayoactivoid)) {
    ensayoactivoid = ensayos[0]?.id ?? null;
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
    estadotunel: { ...estadotunel, ensayos, ensayoactivoid },
    accionesTunel: {
      iniciarMedicion, detenerMedicion,
      apagarTunel: () => orden.mutateAsync({ accion: "apagar", clave }),
      eliminarMedicion: (id, ensayoId) => orden.mutateAsync({ accion: "borrar", datos: id, ensayoId, clave }),
      activarEnsayo(id) {
        const catalogoActual = cliente.getQueryData(claveListaEnsayos("registro")) ?? [];
        if (!estadotunel.medactiva && catalogoActual.some(ensayo => ensayo.id === id)) seleccionarEnsayo(id);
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

  async function guardarConexion(respuesta, sesion) {
    if (sesion !== versionSesionApi) return false;
    await cliente.cancelQueries({ queryKey: clave, exact: true });
    if (sesion !== versionSesionApi) return false;
    cliente.setQueryData(clave, respuesta);
    return true;
  }

  async function refrescarConexion(sesion = versionSesionApi) {
    if (sesion !== versionSesionApi) return;
    await cliente.cancelQueries({ queryKey: clave, exact: true });
    if (sesion === versionSesionApi) await cliente.invalidateQueries({ queryKey: clave, exact: true });
  }

  async function conectar() {
    const sesion = versionSesionApi;
    try {
      const respuesta = await conectarTunelApi();
      if (await guardarConexion(respuesta, sesion)) setAvisoConexion(respuesta.mensaje || '');
    } catch {
      if (sesion === versionSesionApi) setAvisoConexion('No se ha podido conectar con el túnel');
    }
  }

  async function desconectar({
    mensaje = 'Túnel desconectado',
    error = 'No se ha podido desconectar el túnel',
  } = {}) {
    const sesion = versionSesionApi;
    try {
      const respuesta = await desconectarTunelApi();
      const actualizada = await guardarConexion(respuesta, sesion);
      if (!actualizada) return;
      setAvisoConexion(respuesta.ocupado ? '' : respuesta.mensaje || mensaje);
      await refrescarConexion(sesion);
    } catch {
      if (sesion === versionSesionApi) setAvisoConexion(error);
    }
  }

  return {
    conexion: consulta.isError ? null : consulta.data ?? null,
    avisoConexion: avisoConexion || (consulta.isError ? "No se ha podido consultar la conexión con el túnel." : ""),
    setAvisoConexion, conectar, desconectar, refrescarConexion,
  };
}
