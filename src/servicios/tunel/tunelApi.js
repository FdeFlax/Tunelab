import { crearEstadoTunelBase } from "./estadoTunel";
import { calcularMagnitudesDerivadas } from "./fichaTunel";
import { versionSesionApi } from "../api/clienteApi";
import { borrarMedicionApi } from "../api/registroApi";
import { apagarTunelApi, verEstadoTunelApi, iniciarMedicionApi, detenerMedicionApi } from "../api/controlApi";

export function consultaTunel(clave) {
  return {
    queryKey: clave,
    networkMode: "always",
    retry: false,
    staleTime: 0,
    queryFn: ({ signal }) => verEstadoTunelApi(signal),
  };
}

export function estadoDesdeConsulta(consulta) {
  const datos = consulta.data;
  const estado = {
    ...crearEstadoTunelBase(),
    estadoTunel: "DESCONECTADO", conVariador: "Pendiente de servidor",
    permiteCtrl: false, capturaApi: null, errorCaptura: null,
  };
  if (datos) {
    const magnitudes = calcularMagnitudesDerivadas({ velocidadMs: datos.velocidad_ms });
    const medActiva = datos.captura?.estado === "en_curso";
    Object.assign(estado, {
      marcaAct: consulta.dataUpdatedAt,
      estadoTunel: datos.encendido ? "RUNNING" : "READY",
      permiteCtrl: true, conVariador: "Servidor conectado",
      consignaVariadorPct: datos.potencia_aplicada,
      tiempoSeg: datos.tiempo_funcionamiento_segundos ?? 0,
      velMs: datos.velocidad_ms, tempC: datos.temperatura_c,
      frecHz: datos.frecuencia_hz, corrA: datos.corriente_a, rpm: datos.rpm,
      presionPa: magnitudes.presionDinamicaPa, caudalM3s: magnitudes.caudalM3s,
      fuente: "Simulador del servidor", flujoEstable: datos.flujo_estable,
      errorCaptura: datos.error_captura || (datos.captura?.estado === "error"
        ? "Captura interrumpida. Las muestras confirmadas se conservan en Registro." : null),
      capturaApi: datos.captura, medActiva, medSeg: datos.captura?.duracion_segundos ?? 0,
    });
  }
  if (consulta.isError) {
    // Perder la conexión no confirma que la medición se haya detenido.
    estado.permiteCtrl = false;
    estado.conVariador = "Sin conexión con el servidor";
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
      ? { ...actual, captura: null } : actual);
    await cliente.invalidateQueries(catalogo);
    comprobarSesion();
  }
  const respuesta = await cliente.fetchQuery(consultaTunel(clave));
  comprobarSesion();
  if (claveIntento) {
    const pendiente = JSON.parse(window.sessionStorage.getItem(claveIntento) || "null");
    if (pendiente?.clave === datos.clave) window.sessionStorage.removeItem(claveIntento);
  }
  return respuesta;
}
