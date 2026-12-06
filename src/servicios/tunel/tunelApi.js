import { crearestadotunelbase } from "./estadoTunel";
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

export function estadodesdeconsulta(consulta) {
  const datos = consulta.data;
  const estado = crearestadotunelbase();
  estado.estadotunel = "DESCONECTADO";
  estado.convariador = "Pendiente de servidor";
  estado.permitectrl = false;
  estado.capturaapi = null;
  estado.errorcaptura = null;

  if (datos) {
    estado.marcaact = consulta.dataUpdatedAt;
    if (datos.encendido) {
      estado.estadotunel = "RUNNING";
    } else {
      estado.estadotunel = "READY";
    }

    estado.permitectrl = true;
    estado.convariador = "Servidor conectado";
    estado.consignavariadorpct = datos.potencia_aplicada;
    estado.tiemposeg = 0;
    if (datos.tiempo_funcionamiento_segundos != null) {
      estado.tiemposeg = datos.tiempo_funcionamiento_segundos;
    }

    estado.velms = datos.velocidad_ms;
    estado.tempc = datos.temperatura_c;
    estado.frechz = datos.frecuencia_hz;
    estado.corra = datos.corriente_a;
    estado.rpm = datos.rpm;
    estado.presionpa = datos.presion_pa;
    estado.caudalm3s = datos.caudal_m3s;
    estado.fuente = "Simulador del servidor";
    estado.flujoestable = datos.flujo_estable;

    const captura = datos.captura;
    estado.capturaapi = captura;
    if (captura) {
      estado.medactiva = captura.estado === "en_curso";
      if (captura.duracion_segundos != null) {
        estado.medseg = captura.duracion_segundos;
      }
    }

    if (datos.error_captura) {
      estado.errorcaptura = datos.error_captura;
    } else if (captura && captura.estado === "error") {
      estado.errorcaptura = "Captura interrumpida. Las muestras confirmadas se conservan en Registro.";
    }
  }

  if (consulta.isError) {
    // Perder la conexión no confirma que la medición se haya detenido.
    estado.permitectrl = false;
    estado.convariador = "Sin conexión con el servidor";
    estado.errorcaptura = "Sin enlace con el servidor. Reconectando para recuperar la captura.";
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
    await retirarRegistroBorrado(cliente, { ensayoid: ensayoId, medicionid: datos }, sesion);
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
