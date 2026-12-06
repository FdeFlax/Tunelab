import { FICHA_TUNEL_ACTIVO } from "./fichaTunel.js";

export function crearestadotunelbase() {
  return {
    ensayoactivoid: null,
    marcaact: Date.now(),
    estadotunel: "READY",
    convariador: "Variador online",
    permitectrl: true,
    medactiva: false,
    medseg: 0,
    flujoestable: false,
    consignavariadorpct: 0,
    tempc: FICHA_TUNEL_ACTIVO.simulador.temperaturaInicialC,
    velms: 0,
    presionpa: 0,
    caudalm3s: 0,
    frechz: 0,
    corra: 0,
    rpm: 0,
    tiemposeg: 0,
  };
}

export function obtenerEnsayoActivo(estadotunel) {
  return estadotunel.ensayos.find((ensayo) => ensayo.id === estadotunel.ensayoactivoid) || null;
}

export function validarMedicion(datos) {
  if (!datos.nombre.trim()) return "Escribe el nombre de la medición.";
  if (datos.nombre.trim().length > 40) return "El nombre admite hasta 40 caracteres.";
  if (!Number.isFinite(datos.consigna) || datos.consigna < 1 || datos.consigna > 100) {
    return "La consigna debe estar entre 1 y 100 %.";
  }
  if (Number(datos.consigna.toFixed(1)) !== datos.consigna) return "La consigna admite como máximo un decimal.";
  if (!Number.isInteger(datos.duracion_segundos) || datos.duracion_segundos < 1 || datos.duracion_segundos > 300) {
    return "La duración debe ser un número entero entre 1 y 300 segundos.";
  }
  return "";
}

export function motivoBloqueoMedicion(tunel, ensayo, puedeOperar, totalMediciones) {
  if (!ensayo) return "Selecciona un ensayo antes de medir.";
  if (!tunel.permitectrl) return "Espera a recuperar la conexión con el servidor.";
  if (!puedeOperar) return "Conecta el túnel para iniciar la medición.";
  if (tunel.medactiva) return "Ya hay una medición en curso.";
  if (!["READY", "RUNNING"].includes(tunel.estadotunel)) return "El túnel no está disponible para iniciar la medición.";
  const limite = Number(tunel.limitesUso?.medicionesPorEnsayo || 15);
  if (totalMediciones >= limite) return "Este ensayo ha alcanzado el límite de mediciones.";
  return "";
}

export function formatearTiempoFuncionamiento(segundosTotales) {
  const horas = Math.floor(segundosTotales / 3600)
    .toString()
    .padStart(2, "0");
  const minutos = Math.floor((segundosTotales % 3600) / 60)
    .toString()
    .padStart(2, "0");
  const segundos = Math.floor(segundosTotales % 60)
    .toString()
    .padStart(2, "0");

  return `${horas}:${minutos}:${segundos}`;
}

export function formatearSegundosDesdeActualizacion(marcaact) {
  const segundos = Math.max(0.1, (Date.now() - marcaact) / 1000);
  return `${segundos.toFixed(1)} s`;
}

export function obtenerEstadoOperativoTunel(
  estadotunel,
  {
    conectado = true,
    comprobacionPendiente = false,
  } = {}
) {
  if (!estadotunel?.permitectrl) {
    return {
      codigo: "SIN_SERVIDOR",
      etiqueta: "Sin comunicación",
      detalle: estadotunel?.errorcaptura || "Esperando conexión con el servidor",
      tono: "gris",
    };
  }

  if (estadotunel.errorcaptura) {
    return {
      codigo: "ERROR_CAPTURA",
      etiqueta: "Error de captura",
      detalle: estadotunel.errorcaptura,
      tono: "ambar",
    };
  }

  if (!conectado || estadotunel.estadotunel === "DESCONECTADO") {
    return {
      codigo: "SIN_CONEXION",
      etiqueta: "Sin conectar",
      detalle: "Conecta el túnel para poder operar",
      tono: "gris",
    };
  }

  if (comprobacionPendiente) {
    return {
      codigo: "COMPROBACION_PENDIENTE",
      etiqueta: "Comprobacion pendiente",
      detalle: "Completa la lista de seguridad para encender",
      tono: "ambar",
    };
  }

  if (estadotunel?.medactiva) {
    return {
      codigo: "MIDIENDO",
      etiqueta: "Midiendo",
      detalle: "Captura de datos en curso",
      tono: "verde",
    };
  }

  if (estadotunel?.estadotunel === "RUNNING") {
    return {
      codigo: "EN_MARCHA",
      etiqueta: "En marcha",
      detalle: "Tunel encendido y flujo activo",
      tono: "verde",
    };
  }

  if (estadotunel?.estadotunel === "READY") {
    return {
      codigo: "PREPARADO",
      etiqueta: "Preparado / Ready",
      detalle: "Listo para iniciar el procedimiento",
      tono: "verde",
    };
  }

  return {
    codigo: "CONECTADO",
    etiqueta: "Conectado",
    detalle: "Sistema conectado, pendiente de preparacion",
    tono: "azul",
  };
}
