import { crearEstadoTunelBase } from "./estadoTunel";
import { versionSesionApi } from "../api/clienteApi";
import { borrarMedicionApi, retirarRegistroBorrado } from "../api/registroApi";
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
    const medActiva = datos.captura?.estado === "en_curso";
    Object.assign(estado, {
      marcaAct: consulta.dataUpdatedAt,
      estadoTunel: datos.encendido ? "RUNNING" : "READY",
      permiteCtrl: true, conVariador: "Servidor conectado",
      consignaVariadorPct: datos.potencia_aplicada,
      tiempoSeg: datos.tiempo_funcionamiento_segundos ?? 0,
      velMs: datos.velocidad_ms, tempC: datos.temperatura_c,
      frecHz: datos.frecuencia_hz, corrA: datos.corriente_a, rpm: datos.rpm,
      presionPa: datos.presion_pa, caudalM3s: datos.caudal_m3s,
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

export async function ejecutarOrdenTunel(cliente, { accion, datos, ensayoId, clave, claveIntento }) {
  const [, usuario, , sesion] = clave;
  function comprobarSesion() {
    if (!usuario || sesion !== versionSesionApi) throw new Error("La sesión ha cambiado");
  }
  comprobarSesion();
  // Cancelar lecturas anteriores antes de modificar el túnel.
  await cliente.cancelQueries({ queryKey: clave, exact: true });
  comprobarSesion();
  let respuesta;
  if (accion === "iniciar") respuesta = await iniciarMedicionApi(datos);
  else if (accion === "detener") respuesta = await detenerMedicionApi(datos);
  else if (accion === "apagar") respuesta = await apagarTunelApi();
  else if (accion === "borrar") await borrarMedicionApi(datos);
  else throw new Error("Orden de túnel desconocida");
  comprobarSesion();

  if (accion === "borrar") {
    await retirarRegistroBorrado(cliente, { ensayoId, medicionId: datos }, sesion);
  } else {
    cliente.setQueryData(clave, respuesta);
  }
  comprobarSesion();
  if (claveIntento) {
    const pendiente = JSON.parse(window.sessionStorage.getItem(claveIntento) || "null");
    if (pendiente?.clave === datos.clave) window.sessionStorage.removeItem(claveIntento);
  }
  return respuesta;
}
