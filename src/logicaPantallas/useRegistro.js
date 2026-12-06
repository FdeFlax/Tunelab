import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { versionSesionApi } from '../servicios/api/clienteApi';
import {
  borrarEnsayoApi,
  listarEnsayosApi,
  listarMedicionesEnsayoApi,
  borrarMedicionApi,
  retirarRegistroBorrado,
} from "../servicios/api/registroApi";
import { descargarArchivoMed, descargarZipEnsayo, leerArchivoMedicionTunelab } from '../servicios/archivos/medicionArchivo';
import { formatearfecha, formatearhora } from '../servicios/formato';
import { useCatalogoEnsayos, useDetalleMedicion } from './useEnsayos';

function coincideBusquedaEnsayo(ensayo, texto) {
  if (!texto) return true;

  return [
    ensayo.nombre,
    ensayo.objetivo,
    ensayo.usuario?.nombre,
    ensayo.usuario?.identificador_uacloud,
  ].some((valor) => String(valor ?? "").toLocaleLowerCase("es").includes(texto));
}

function coincideBusquedaMedicion(medicion, texto) {
  if (!texto) return true;

  const fecha = `${formatearfecha(medicion.creado_en)} ${formatearhora(medicion.creado_en)}`;

  return [
    medicion.id,
    medicion.nombre,
    fecha,
    medicion.duracion_segundos,
    medicion.velocidad_media,
  ].some((valor) => String(valor ?? "").toLocaleLowerCase("es").includes(texto));
}

export default function useRegistro() {
  const cliente = useQueryClient();
  const {
    ensayos: ensayosApi, ensayo: ensayoApiSeleccionado,
    setEnsayoId: setEnsayoApiSeleccionadoId, mediciones: medicionesGuardadas,
    conteos: conteoMedicionesApi,
    medicion: medicionApiSeleccionada, setMedicionId: setMedicionApiSeleccionadaId,
    error: errorApi, errorMediciones, cargandoEnsayos, cargandoMediciones, reintentarConsultas,
  } = useCatalogoEnsayos({ origen: 'registro', listarEnsayos: listarEnsayosApi, listarMediciones: listarMedicionesEnsayoApi,
    mensajeError: "No se ha podido conectar con MySQL." });
  const [archivoImportado, setArchivoImportado] = useState(null);
  const [errorImportacion, setErrorImportacion] = useState("");
  const [importando, setImportando] = useState(false);
  const [busquedaEnsayos, setBusquedaEnsayos] = useState("");
  const [busquedaMediciones, setBusquedaMediciones] = useState("");
  const [errorOperacion, setErrorOperacion] = useState("");
  const usaApi = !archivoImportado;
  const medicionesApi = usaApi && ensayosApi.length ? medicionesGuardadas : [];

  const textoBusquedaEnsayos = busquedaEnsayos.trim().toLocaleLowerCase("es");
  const ensayosApiFiltrados = ensayosApi.filter(
    ensayo => coincideBusquedaEnsayo(ensayo, textoBusquedaEnsayos)
  );
  const textoBusquedaMediciones = busquedaMediciones.trim().toLocaleLowerCase("es");
  const medicionesApiFiltradas = medicionesApi.filter(
    medicion => coincideBusquedaMedicion(medicion, textoBusquedaMediciones)
  );
  const hayEnsayosGuardados = ensayosApi.length > 0;
  const hayEnsayosVisibles = ensayosApiFiltrados.length > 0;

  const { medicionApiDetalle, cargarDetalle, reintentarDetalle, errorDetalle, cargandoDetalle } =
    useDetalleMedicion(medicionApiSeleccionada, { habilitada: usaApi });

  function seleccionarEnsayoApi(idEnsayo) {
    setEnsayoApiSeleccionadoId(idEnsayo);
    setErrorOperacion("");
  }

  async function importarArchivo(archivo) {
    if (!archivo || importando) return;
    const sesion = versionSesionApi;
    setImportando(true);
    setErrorImportacion("");
    try {
      const documento = await leerArchivoMedicionTunelab(archivo);
      if (sesion === versionSesionApi) setArchivoImportado(documento);
    } catch (error) {
      if (sesion === versionSesionApi) setErrorImportacion(error.message || "No se ha podido abrir el informe.");
    } finally {
      if (sesion === versionSesionApi) setImportando(false);
    }
  }

  function cerrarInformeImportado() {
    setArchivoImportado(null);
    setErrorImportacion("");
  }

  function descargarMedicionRegistro() {
    if (!usaApi || !medicionApiDetalle) return;

    descargarArchivoMed({
      ensayo: ensayoApiSeleccionado,
      medicion: medicionApiDetalle,
    });
  }

  async function descargarMedicionApiRegistro(medicion) {
    const sesion = versionSesionApi;
    setErrorOperacion("");
    setMedicionApiSeleccionadaId(medicion.id);

    try {
      const medicionDescarga = await cargarDetalle(medicion);
      if (sesion !== versionSesionApi) return;
      descargarArchivoMed({
        ensayo: ensayoApiSeleccionado,
        medicion: medicionDescarga,
      });
    } catch {
      if (sesion === versionSesionApi) setErrorOperacion("No se ha podido descargar la medicion.");
    }
  }

  async function borrarMedicionApiRegistro(medicion) {
    const confirmado = window.confirm(
      `Vas a borrar la medicion "${medicion.nombre}". Esta accion no se puede deshacer.`
    );

    if (!confirmado) return;
    const sesion = versionSesionApi;
    setErrorOperacion("");

    try {
      await borrarMedicionApi(medicion.id);
      if (sesion !== versionSesionApi) return;
      await retirarRegistroBorrado(cliente, { ensayoid: ensayoApiSeleccionado.id, medicionid: medicion.id }, sesion);
      if (sesion !== versionSesionApi) return;
      const restantes = medicionesApi.filter((item) => item.id !== medicion.id);
      setMedicionApiSeleccionadaId((actual) => (actual === medicion.id ? restantes[0]?.id || null : actual));
    } catch {
      if (sesion === versionSesionApi) setErrorOperacion("No se ha podido borrar la medicion.");
    }
  }

  async function borrarMedicionRegistro() {
    if (usaApi && medicionApiSeleccionada?.id) {
      await borrarMedicionApiRegistro(medicionApiSeleccionada);
    }
  }

  async function descargarEnsayoApiRegistro(ensayo) {
    const sesion = versionSesionApi;
    setErrorOperacion("");
    try {
      const mediciones = await listarMedicionesEnsayoApi(ensayo.id);
      if (sesion !== versionSesionApi) return;
      const medicionesDetalle = await Promise.all(
        mediciones.map(medicion => cargarDetalle(medicion))
      );
      if (sesion !== versionSesionApi) return;
      descargarZipEnsayo({
        ensayo,
        mediciones: medicionesDetalle,
      });
    } catch {
      if (sesion === versionSesionApi) setErrorOperacion("No se ha podido descargar el ensayo.");
    }
  }

  async function borrarEnsayoApiRegistro(ensayo) {
    const confirmado = window.confirm(
      "Vas a borrar el ensayo \"" + ensayo.nombre + "\" y todas sus mediciones. Esta accion no se puede deshacer."
    );

    if (!confirmado) return;
    const sesion = versionSesionApi;
    setErrorOperacion("");

    try {
      await borrarEnsayoApi(ensayo.id);
      if (sesion !== versionSesionApi) return;
      await retirarRegistroBorrado(cliente, { ensayoid: ensayo.id }, sesion);
    } catch {
      if (sesion === versionSesionApi) setErrorOperacion("No se ha podido borrar el ensayo.");
    }
  }

  return {
    medicionesApi, conteoMedicionesApi, setMedicionApiSeleccionadaId,
    reintentarDetalle, errorDetalle, cargandoDetalle,
    errorMediciones, cargandoEnsayos, cargandoMediciones, reintentarConsultas,
    errorApi, errorOperacion, archivoImportado, errorImportacion, importando,
    busquedaEnsayos, setBusquedaEnsayos, busquedaMediciones,
    setBusquedaMediciones, ensayosApiFiltrados, medicionesApiFiltradas,
    hayEnsayosGuardados, hayEnsayosVisibles,
    ensayoApiSeleccionado, medicionApiSeleccionada,
    medicionApiDetalle, seleccionarEnsayoApi, importarArchivo, cerrarInformeImportado,
    descargarMedicionRegistro, descargarMedicionApiRegistro,
    borrarMedicionApiRegistro, borrarMedicionRegistro,
    descargarEnsayoApiRegistro, borrarEnsayoApiRegistro,
  };
}
