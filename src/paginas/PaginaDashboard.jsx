import { lazy, Suspense, useEffect, useState } from "react";
import {
  formatearTiempoFuncionamiento,
  obtenerEnsayoActivo,
  obtenerEstadoOperativoTunel,
} from "../servicios/tunel/estadoTunel";
import { useConexionTunel, useTunel } from "../logicaPantallas/useTunel";
import { formatearNumero } from "../servicios/formato";
import { calcularCaudalMaximoM3s, obtenerVelocidadMaximaCalibrada } from "../servicios/tunel/fichaTunel";
import { VISTAS_TUNEL } from "../components/visor/ajustesTunel.js";

const VisorTunel = lazy(() => import("../components/visor/VisorTunel"));

const ARCO_MEDIDOR = "M 20 96 A 76 76 0 0 1 172 96";
const VELOCIDAD_MAX_DASHBOARD_MS = obtenerVelocidadMaximaCalibrada();
const CAUDAL_MAX_DASHBOARD_M3S = calcularCaudalMaximoM3s();

function limitarPorcentaje(valor, maximo) {
  if (!maximo) {
    return 0;
  }

  return Math.max(0, Math.min(100, (Number(valor) / maximo) * 100));
}


function TarjetaPanel({ titulo, valor, detalle, tono = "azul", conAviso = false }) {
  return (
    <article className={`dash2tarjeta dash2tarjeta--${tono}`}>
      {conAviso ? <span className="dash2alertamini">!</span> : null}
      <span>{titulo}</span>
      <strong>{valor}</strong>
      <small>{detalle}</small>
    </article>
  );
}

function MedidorPanel({ titulo, valor, maximo, unidad, objetivo, tono = "azul" }) {
  const porcentaje = limitarPorcentaje(valor, maximo);

  return (
    <article className={`dash2tarjeta dash2tarjetamedidor dash2tarjeta--${tono}`}>
      <span>{titulo}</span>
      <div className="dash2medidor">
        <svg viewBox="0 -6 192 116" aria-hidden="true">
          <path className="dash2medidorfondo" d={ARCO_MEDIDOR} pathLength="100" />
          <path
            className="dash2medidorrelleno"
            d={ARCO_MEDIDOR}
            pathLength="100"
            style={{ "--dash2medidor": porcentaje }}
          />
        </svg>
        <strong>
          {formatearNumero(valor, 2)}
          <small>{unidad}</small>
        </strong>
      </div>
      {objetivo ? <small>{objetivo}</small> : null}
    </article>
  );
}

function PaginaDashboard({ onAbrirControl, onAbrirRegistro }) {
  const [mostrarVisor3d, setMostrarVisor3d] = useState(false);
  const { conexion: conexionTunel } = useConexionTunel();
  const { estadoTunel } = useTunel();
  const ensayoActivo = obtenerEnsayoActivo(estadoTunel);
  const hayError = !estadoTunel.permiteCtrl || Boolean(estadoTunel.errorCaptura);
  const estadoOperativo = obtenerEstadoOperativoTunel(estadoTunel, { conectado: Boolean(conexionTunel?.usuario || conexionTunel?.conectado) });

  useEffect(() => {
    const temporizador = window.setTimeout(() => {
      setMostrarVisor3d(true);
    }, 120);

    return () => {
      window.clearTimeout(temporizador);
    };
  }, []);

  const datosContexto = [
    {
      titulo: "Modo",
      valor: estadoTunel.fuente ? estadoTunel.fuente : "Desconocido",
      tono: "azul",
    },
    {
      titulo: "Ensayo",
      valor: ensayoActivo ? ensayoActivo.nombre : "Sin ensayo activo",
      tono: "cian",
    },
    {
      titulo: "Tiempo de funcionamiento",
      valor: formatearTiempoFuncionamiento(estadoTunel.tiempoSeg),
      tono: "azul",
    },
  ];

  const medidores = [
    {
      titulo: "Velocidad del aire",
      valor: estadoTunel.velMs,
      maximo: VELOCIDAD_MAX_DASHBOARD_MS,
      unidad: "m/s",
      tono: "cian",
    },
    {
      titulo: "Caudal",
      valor: estadoTunel.caudalM3s ?? 0,
      maximo: CAUDAL_MAX_DASHBOARD_M3S,
      unidad: "m³/s",
      tono: "azul",
    },
    {
      titulo: "Consigna variador",
      valor: estadoTunel.consignaVariadorPct,
      maximo: 100,
      unidad: "%",
      tono: "azul",
    },
  ];

  let usoTunel = "Sin información";
  let tonoUso = "gris";
  if (conexionTunel) {
    usoTunel = conexionTunel.usuario ? "Ocupado" : "Libre";
    tonoUso = conexionTunel.usuario ? "ambar" : "verde";
  }
  const datosEstado = [
    {
      titulo: "Uso del tunel",
      valor: usoTunel,
      tono: tonoUso,
    },
    {
      titulo: "Medicion activa",
      valor: estadoTunel.medActiva ? "SI" : "NO",
      tono: estadoTunel.medActiva ? "verde" : "azul",
    },
    {
      titulo: "Comunicación",
      valor: estadoTunel.permiteCtrl ? "Servidor conectado" : "Sin comunicación",
      detalle: estadoTunel.errorCaptura,
      tono: hayError ? "ambar" : "verde",
      conAviso: hayError,
    },
  ];


  return (
    <div className="page page--dashboard2">
      <section className="dash2operacion">
        <article className="dash2card dash2visorcard">
          <div className="dash2seccioncabecera">
            <div>
              <h2>Dashboard del tunel de viento</h2>
            </div>
          </div>

          <div className="dash2visor">
            <div className={`dash2estadoflotante dash2estadoflotante--${estadoOperativo.tono}`}>
              <span>Estado del tunel</span>
              <strong>{estadoOperativo.etiqueta}</strong>
              <small>{estadoOperativo.detalle}</small>
            </div>

            {mostrarVisor3d ? (
              <Suspense fallback={<div className="dash2visorcanvas dash2visorcanvasplaceholder" />}>
                <VisorTunel className="dash2visorcanvas" modoRendimiento="ligero" {...VISTAS_TUNEL.dashboard} />
              </Suspense>
            ) : (
              <div className="dash2visorcanvas dash2visorcanvasplaceholder" />
            )}
          </div>
        </article>

        <aside className="dash2card dash2panelprincipal">
          <div className="dash2seccioncabecera">
            <div>
              <h3>Panel principal</h3>
            </div>
          </div>

          <div className="dash2rejillapanel">
            {datosContexto.map((dato) => (
              <TarjetaPanel key={dato.titulo} {...dato} />
            ))}

            {medidores.map((medidor) => (
              <MedidorPanel key={medidor.titulo} {...medidor} />
            ))}

            {datosEstado.map((dato) => (
              <TarjetaPanel key={dato.titulo} {...dato} />
            ))}
          </div>

          <div className="dash2panelacciones">
            <button className="dash2boton dash2botonprimario" onClick={onAbrirControl}>
              Ir a control
            </button>
            <button className="dash2boton" onClick={onAbrirRegistro}>
              Ver registro
            </button>
          </div>
        </aside>
      </section>
    </div>
  );
}

export default PaginaDashboard;
