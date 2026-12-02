import { crearEstadoTunelBase } from "./estadoTunel";
import { calcularMagnitudesDerivadas } from "./fichaTunel";
import { crearMedicionDesdeApi, instanteApiMs } from "../mediciones/adaptarRegistros";
import { versionSesionApi } from "../api/clienteApi";
import { borrarMedicionApi } from "../api/registroApi";
import { apagarTunelApi, leerMuestrasCapturaApi, verEstadoTunelApi, iniciarMedicionApi, detenerMedicionApi } from "../api/controlApi";

export function consultaTunel(cliente, clave) {
  return {
    queryKey: clave,
    networkMode: "always",
    retry: false,
    staleTime: 0,
    queryFn: async ({ signal }) => {
      const anterior = cliente.getQueryData(clave);
      const datos = await verEstadoTunelApi(signal);
      signal.throwIfAborted();
      const captura = datos.captura;
      let muestras = captura?.id === anterior?.captura?.id ? anterior?.muestras ?? [] : [];
      // Recuperar todas las páginas pendientes, también al volver a abrir la web.
      while (captura && muestras.length < datos.total_muestras) {
        const pagina = await leerMuestrasCapturaApi(captura.id, muestras.at(-1)?.id || 0, signal);
        signal.throwIfAborted();
        if (!pagina.length) break;
        muestras = [...muestras, ...pagina];
      }

      const instante = instanteApiMs(datos.actualizado_en);
      const nuevaMarcha = !anterior?.encendido ||
        datos.tiempo_funcionamiento_segundos < anterior.tiempo_funcionamiento_segundos;
      let lecturasEnVivo = datos.encendido && !nuevaMarcha ? anterior.lecturasEnVivo : [];
      if (datos.encendido && Number.isFinite(instante) && Number.isFinite(datos.velocidad_ms)) {
        if (instante < (lecturasEnVivo.at(-1)?.instante ?? 0)) lecturasEnVivo = [];
        if (instante !== lecturasEnVivo.at(-1)?.instante) {
          lecturasEnVivo = [...lecturasEnVivo, {
            instante, velMs: datos.velocidad_ms, flujoEstable: datos.flujo_estable,
            consignaObjetivoPct: datos.potencia_objetivo,
          }].slice(-300);
        }
      }
      return { ...datos, muestras, lecturasEnVivo };
    },
  };
}

export function estadoDesdeConsulta(consulta) {
  const datos = consulta.data;
  const estado = {
    ...crearEstadoTunelBase(),
    estadoTunel: "DESCONECTADO", conVariador: "Pendiente de servidor",
    permiteCtrl: false, bloqSeg: true, capturaApi: null,
    errorCaptura: null, lecturasEnVivo: [],
  };
  if (datos) {
    const magnitudes = calcularMagnitudesDerivadas({ velocidadMs: datos.velocidad_ms });
    const medicion = crearMedicionDesdeApi(datos.captura, datos.muestras);
    const medActiva = datos.captura?.estado === "en_curso";
    Object.assign(estado, {
      marcaAct: consulta.dataUpdatedAt,
      estadoTunel: datos.encendido ? "RUNNING" : "READY",
      permiteCtrl: true, bloqSeg: false, conVariador: "Servidor conectado",
      consignaVariadorPct: datos.potencia_aplicada,
      tiempoSeg: datos.tiempo_funcionamiento_segundos ?? 0,
      velMs: datos.velocidad_ms, tempC: datos.temperatura_c,
      frecHz: datos.frecuencia_hz, corrA: datos.corriente_a, rpm: datos.rpm,
      presionPa: magnitudes.presionDinamicaPa, caudalM3s: magnitudes.caudalM3s,
      fuente: "Simulador del servidor", flujoEstable: datos.flujo_estable,
      lecturasEnVivo: datos.lecturasEnVivo,
      errorCaptura: datos.error_captura || (datos.captura?.estado === "error"
        ? "Captura interrumpida. Las muestras confirmadas se conservan en Registro." : null),
      capturaApi: datos.captura, medActiva, medSeg: medicion?.durSeg ?? 0,
      resumenUltMed: medActiva ? null : medicion,
    });
  }
  if (consulta.isError) {
    // Perder la conexión no confirma que la medición se haya detenido.
    estado.permiteCtrl = false;
    estado.bloqSeg = true;
    estado.errorCaptura = "Sin enlace con el servidor. Reconectando para recuperar la captura.";
  }
  return estado;
}

export async function ejecutarOrdenTunel(cliente, { accion, datos, clave, claveIntento }) {
  const [, usuario, rol, sesion] = clave;
  function comprobarSesion() {
    if (!usuario || sesion !== versionSesionApi) throw new Error("La sesión ha cambiado");
  }
  comprobarSesion();
  // Cancelar lecturas anteriores antes de modificar el túnel.
  await cliente.cancelQueries({ queryKey: clave, exact: true });
  comprobarSesion();
  if (accion === "iniciar") await iniciarMedicionApi(datos);
  else if (accion === "detener") await detenerMedicionApi(datos);
  else if (accion === "apagar") await apagarTunelApi();
  else if (accion === "borrar") await borrarMedicionApi(datos);
  else throw new Error("Orden de túnel desconocida");
  comprobarSesion();

  if (accion === "borrar") {
    const catalogo = { queryKey: ["catalogo-ensayos", usuario, rol] };
    const detalle = { queryKey: ["detalle-medicion", usuario],
      predicate: consulta => consulta.queryKey[3] === datos };
    await cliente.cancelQueries(catalogo);
    await cliente.cancelQueries(detalle);
    comprobarSesion();
    cliente.removeQueries(detalle);
    // Un borrado confirmado no debe reaparecer aunque falle la siguiente consulta.
    cliente.setQueryData(clave, actual => actual?.captura?.id === datos
      ? { ...actual, captura: null, muestras: [], total_muestras: 0 } : actual);
    await cliente.invalidateQueries(catalogo);
    comprobarSesion();
  }
  const respuesta = await cliente.fetchQuery(consultaTunel(cliente, clave));
  comprobarSesion();
  if (claveIntento) {
    const pendiente = JSON.parse(window.sessionStorage.getItem(claveIntento) || "null");
    if (pendiente?.clave === datos.clave) window.sessionStorage.removeItem(claveIntento);
  }
  return respuesta;
}
