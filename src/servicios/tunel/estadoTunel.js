import { FICHA_TUNEL_ACTIVO } from "./fichaTunel.js";

export function crearEstadoTunelBase() {
  return {
    ensayoActivoId: null,
    marcaAct: Date.now(),
    estadoTunel: "READY",
    conVariador: "Variador online",
    permiteCtrl: true,
    medActiva: false,
    medSeg: 0,
    flujoEstable: false,
    resumenUltMed: null,
    consignaVariadorPct: 0,
    tempC: FICHA_TUNEL_ACTIVO.simulador.temperaturaInicialC,
    velMs: 0,
    presionPa: 0,
    caudalM3s: 0,
    frecHz: 0,
    corrA: 0,
    rpm: 0,
    tiempoSeg: 0,
  };
}

export function obtenerEnsayoActivo(estadoTunel) {
  return estadoTunel.ensayos.find((ensayo) => ensayo.id === estadoTunel.ensayoActivoId) || null;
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
  if (!tunel.permiteCtrl) return "Espera a recuperar la conexión con el servidor.";
  if (!puedeOperar) return "Conecta el túnel para iniciar la medición.";
  if (tunel.medActiva) return "Ya hay una medición en curso.";
  if (!["READY", "RUNNING"].includes(tunel.estadoTunel)) return "El túnel no está disponible para iniciar la medición.";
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

export function formatearSegundosDesdeActualizacion(marcaAct) {
  const segundos = Math.max(0.1, (Date.now() - marcaAct) / 1000);
  return `${segundos.toFixed(1)} s`;
}

export function obtenerEstadoOperativoTunel(
  estadoTunel,
  {
    conectado = true,
    comprobacionPendiente = false,
  } = {}
) {
  if (!estadoTunel?.permiteCtrl) {
    return {
      codigo: "SIN_SERVIDOR",
      etiqueta: "Sin comunicación",
      detalle: estadoTunel?.errorCaptura || "Esperando conexión con el servidor",
      tono: "gris",
    };
  }

  if (estadoTunel.errorCaptura) {
    return {
      codigo: "ERROR_CAPTURA",
      etiqueta: "Error de captura",
      detalle: estadoTunel.errorCaptura,
      tono: "ambar",
    };
  }

  if (!conectado || estadoTunel.estadoTunel === "DESCONECTADO") {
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

  if (estadoTunel?.medActiva) {
    return {
      codigo: "MIDIENDO",
      etiqueta: "Midiendo",
      detalle: "Captura de datos en curso",
      tono: "verde",
    };
  }

  if (estadoTunel?.estadoTunel === "RUNNING") {
    return {
      codigo: "EN_MARCHA",
      etiqueta: "En marcha",
      detalle: "Tunel encendido y flujo activo",
      tono: "verde",
    };
  }

  if (estadoTunel?.estadoTunel === "READY") {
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
