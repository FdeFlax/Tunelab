import { useState } from 'react';
import {
  borrarEnsayoApi,
  listarEnsayosApi,
  listarMedicionesEnsayoApi,
  borrarMedicionApi,
} from "../servicios/api/registroApi";
import { descargarArchivoMed, descargarZipEnsayo, leerArchivoMedicionTunelab } from '../servicios/archivos/medicionArchivo';
import { formatearFecha, formatearHora } from '../servicios/formato';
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

  const fecha = `${formatearFecha(medicion.creado_en)} ${formatearHora(medicion.creado_en)}`;

  return [
    medicion.id,
    medicion.nombre,
    fecha,
    medicion.duracion_segundos,
    medicion.velocidad_media,
  ].some((valor) => String(valor ?? "").toLocaleLowerCase("es").includes(texto));
}

export default function useRegistro() {
  const {
    ensayos: ensayosApi, setEnsayos: setEnsayosApi, ensayo: ensayoApiSeleccionado,
    setEnsayoId: setEnsayoApiSeleccionadoId, mediciones: medicionesGuardadas,
    setMediciones: setMedicionesApi, conteos: conteoMedicionesApi,
    medicionId: medicionApiSeleccionadaId, setMedicionId: setMedicionApiSeleccionadaId,
    error: errorApi, recargar: cargarEnsayosApi,
  } = useCatalogoEnsayos({ listarEnsayos: listarEnsayosApi, listarMediciones: listarMedicionesEnsayoApi,
    mensajeError: "No se ha podido conectar con MySQL." });
  const [archivoImportado, setArchivoImportado] = useState(null);
  const [errorImportacion, setErrorImportacion] = useState("");
  const [importando, setImportando] = useState(false);
  const [busquedaEnsayos, setBusquedaEnsayos] = useState("");
  const [busquedaMediciones, setBusquedaMediciones] = useState("");
  const [errorOperacion, setErrorOperacion] = useState("");
  const apiDisponible = !errorApi;
  const usaApi = apiDisponible && !archivoImportado;
  const medicionesApi = usaApi && ensayosApi.length ? medicionesGuardadas : [];

  const textoBusquedaEnsayos = busquedaEnsayos.trim().toLocaleLowerCase("es");
  const ensayosApiFiltrados = ensayosApi.filter(
    ensayo => coincideBusquedaEnsayo(ensayo, textoBusquedaEnsayos)
  );
  const textoBusquedaMediciones = busquedaMediciones.trim().toLocaleLowerCase("es");
  const medicionesApiFiltradas = medicionesApi.filter(
    medicion => coincideBusquedaMedicion(medicion, textoBusquedaMediciones)
  );
  const hayEnsayosGuardados = apiDisponible && ensayosApi.length > 0;
  const hayEnsayosVisibles = apiDisponible && ensayosApiFiltrados.length > 0;

  const medicionApiSeleccionada =
    medicionesApi.find((medicion) => medicion.id === medicionApiSeleccionadaId) ||
    null;
  const { medicionApiDetalle, cargarDetalle, retirarDetalle, reintentarDetalle, errorDetalle, cargandoDetalle } =
    useDetalleMedicion(medicionApiSeleccionada, usaApi);
  const medicionSeleccionada = archivoImportado ? archivoImportado.medicion : medicionApiDetalle;

  function seleccionarEnsayoApi(idEnsayo) {
    setEnsayoApiSeleccionadoId(idEnsayo);
    setErrorOperacion("");
  }

  async function importarArchivo(archivo) {
    if (!archivo || importando) return;
    setImportando(true);
    setErrorImportacion("");
    try {
      const documento = await leerArchivoMedicionTunelab(archivo);
      setArchivoImportado(documento);
    } catch (error) {
      setErrorImportacion(error.message || "No se ha podido abrir el informe.");
    } finally {
      setImportando(false);
    }
  }

  function cerrarInformeImportado() {
    setArchivoImportado(null);
    setErrorImportacion("");
  }

  function descargarMedicionRegistro() {
    if (!usaApi || !medicionSeleccionada) return;

    descargarArchivoMed({
      ensayo: ensayoApiSeleccionado,
      medicion: medicionSeleccionada,
    });
  }

  async function descargarMedicionApiRegistro(medicion) {
    setErrorOperacion("");
    setMedicionApiSeleccionadaId(medicion.id);

    try {
      const medicionDescarga = await cargarDetalle(medicion);
      descargarArchivoMed({
        ensayo: ensayoApiSeleccionado,
        medicion: medicionDescarga,
      });
    } catch {
      setErrorOperacion("No se ha podido descargar la medicion.");
    }
  }

  async function borrarMedicionApiRegistro(medicion) {
    const confirmado = window.confirm(
      `Vas a borrar la medicion "${medicion.nombre}". Esta accion no se puede deshacer.`
    );

    if (!confirmado) return;
    setErrorOperacion("");

    try {
      await borrarMedicionApi(medicion.id);
      await retirarDetalle(medicion);
      const restantes = medicionesApi.filter((item) => item.id !== medicion.id);
      setMedicionesApi(actuales => actuales.filter(item => item.id !== medicion.id));
      setMedicionApiSeleccionadaId((actual) => (actual === medicion.id ? restantes[0]?.id || null : actual));
      await cargarEnsayosApi();
    } catch {
      setErrorOperacion("No se ha podido borrar la medicion.");
    }
  }

  async function borrarMedicionRegistro() {
    if (usaApi && medicionApiSeleccionada?.id) {
      await borrarMedicionApiRegistro(medicionApiSeleccionada);
    }
  }

  async function descargarEnsayoApiRegistro(ensayo) {
    setErrorOperacion("");
    try {
      const mediciones = await listarMedicionesEnsayoApi(ensayo.id);
      const medicionesDetalle = await Promise.all(
        mediciones.map(medicion => cargarDetalle(medicion))
      );

      descargarZipEnsayo({
        ensayo,
        mediciones: medicionesDetalle,
      });
    } catch {
      setErrorOperacion("No se ha podido descargar el ensayo.");
    }
  }

  async function borrarEnsayoApiRegistro(ensayo) {
    const confirmado = window.confirm(
      "Vas a borrar el ensayo \"" + ensayo.nombre + "\" y todas sus mediciones. Esta accion no se puede deshacer."
    );

    if (!confirmado) return;
    setErrorOperacion("");

    try {
      await borrarEnsayoApi(ensayo.id);
      setEnsayosApi((actuales) => actuales.filter((item) => item.id !== ensayo.id));
      await cargarEnsayosApi();
    } catch {
      setErrorOperacion("No se ha podido borrar el ensayo.");
    }
  }

  return {
    medicionesApi, conteoMedicionesApi, setMedicionApiSeleccionadaId,
    reintentarDetalle, errorDetalle, cargandoDetalle,
    errorApi, errorOperacion, archivoImportado, errorImportacion, importando,
    busquedaEnsayos, setBusquedaEnsayos, busquedaMediciones,
    setBusquedaMediciones, ensayosApiFiltrados, medicionesApiFiltradas, apiDisponible,
    usaApi, hayEnsayosGuardados, hayEnsayosVisibles,
    ensayoApiSeleccionado, medicionApiSeleccionada,
    medicionSeleccionada, seleccionarEnsayoApi, importarArchivo, cerrarInformeImportado,
    descargarMedicionRegistro, descargarMedicionApiRegistro,
    borrarMedicionApiRegistro, borrarMedicionRegistro,
    descargarEnsayoApiRegistro, borrarEnsayoApiRegistro,
  };
}
