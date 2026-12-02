import { useEffect, useMemo, useRef, useState } from "react";
import {
  describirConsigna,
  crearTrazas,
  numeroInforme,
  tramosEstables,
  cambiosConsigna,
  prepararGrafica,
} from "../../servicios/mediciones/analisisMedicion.js";

import { Chart, LineController, LineElement, PointElement, LinearScale, Tooltip } from 'chart.js';
import annotationPlugin from 'chartjs-plugin-annotation';
Chart.register(LineController, LineElement, PointElement, LinearScale, Tooltip, annotationPlugin);
const VACIO = [];

const magnitudes = {
  velocidad: { titulo: "Velocidad del aire", unidad: "m/s" },
  caudal: { titulo: "Caudal", unidad: "m³/s" },
  potencia: { titulo: "Consigna variador", unidad: "%" },
  presion: { titulo: "Presión dinámica", unidad: "Pa" },
  temperatura: { titulo: "Temperatura", unidad: "°C" },
};

export function GraficaMedicion({ titulo, color, unidad = "", datos = VACIO,
  yDesdeCero = false, tramos = VACIO, marcas = VACIO, mostrarResumen = true, alto = 220, interactiva = false }) {
  const lienzo = useRef(null);
  const instancia = useRef(null);
  const consulta = useRef(-1);
  const [lectura, setLectura] = useState(null);
  const grafica = useMemo(() => prepararGrafica({ nombre: titulo, color, datos }), [titulo, color, datos]);
  const resumen = grafica.resumen;
  const total = resumen.n;

  useEffect(() => {
    const estilos = getComputedStyle(lienzo.current);
    const resolverColor = valor => valor?.startsWith('var(')
      ? estilos.getPropertyValue(valor.slice(4, -1)).trim() : valor || '#1e506d';
    const series = grafica.datasets.map(serie => {
      const colorSerie = resolverColor(serie.borderColor);
      return { ...serie, borderColor: colorSerie, backgroundColor: colorSerie };
    });
    const chart = new Chart(lienzo.current, {
      type: 'line',
      data: { datasets: series },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: false,
        parsing: false,
        color: estilos.color,
        font: { family: estilos.fontFamily, size: 13 },
        elements: {
          line: { borderWidth: 2, tension: 0 },
          point: { radius: 0, hoverRadius: 4 },
        },
        interaction: { mode: 'nearest', axis: 'x', intersect: false },
        events: interactiva ? ['mousemove', 'mouseout', 'click', 'touchstart', 'touchmove'] : [],
        scales: {
          x: {
            type: 'linear',
            min: 0,
            grid: { display: false },
            ticks: { maxTicksLimit: 6, callback: v => `${numeroInforme(v)} s` },
          },
          y: {
            beginAtZero: yDesdeCero,
            grid: { display: false },
            ticks: { maxTicksLimit: 5, callback: v => numeroInforme(v) },
          },
        },
        plugins: {
          tooltip: {
            enabled: interactiva,
            callbacks: {
              title: items => `${numeroInforme(items[0].parsed.x, 2)} s`,
              label: item => `${item.dataset.label}: ${numeroInforme(item.parsed.y)} ${unidad.trim()}`,
            },
          },
          annotation: {
            annotations: [
              ...tramos.map(tramo => ({
                type: 'box',
                xMin: tramo.inicio,
                xMax: tramo.fin,
                backgroundColor: '#e4f1e8',
                borderWidth: 0,
                drawTime: 'beforeDatasetsDraw',
                adjustScaleRange: false,
              })),
              ...marcas.map(marca => ({
                type: 'line',
                xMin: marca.segundo,
                xMax: marca.segundo,
                borderColor: '#8799aa',
                borderWidth: 1,
                borderDash: [4, 4],
                adjustScaleRange: false,
              })),
            ],
          },
        },
      },
    });
    instancia.current = chart;
    consulta.current = -1;
    return () => {
      chart.destroy();
      instancia.current = null;
    };
  }, [grafica, yDesdeCero, tramos, marcas, interactiva, unidad]);

  function consultarConTeclado(evento) {
    const chart = instancia.current;
    const puntos = grafica.consultas;
    if (!chart || !puntos.length) return;
    const actual = Math.max(0, consulta.current);
    const teclas = {
      ArrowLeft: Math.max(0, actual - 1),
      ArrowRight: Math.min(puntos.length - 1, actual + 1),
      Home: 0,
      End: puntos.length - 1,
      Escape: -1,
    };
    if (!(evento.key in teclas)) return;
    evento.preventDefault();
    consulta.current = teclas[evento.key];
    const punto = puntos[consulta.current];
    const seleccion = [];
    let posicion = { x: 0, y: 0 };
    let texto = '';
    if (punto) {
      seleccion.push({ datasetIndex: punto.datasetIndex, index: punto.index });
      posicion = {
        x: chart.scales.x.getPixelForValue(punto.x),
        y: chart.scales.y.getPixelForValue(punto.y),
      };
      texto = `${numeroInforme(punto.x, 2)} s: ${numeroInforme(punto.y)} ${unidad.trim()}`;
    }
    chart.setActiveElements(seleccion);
    chart.tooltip.setActiveElements(seleccion, posicion);
    chart.update('none');
    setLectura({ grafica, texto });
  }

  return <article className="analisis-grafica">
    <header className="analisis-grafica-cabecera">
      <h4>{titulo}</h4>
    </header>
    {tramos.length > 0 && <div className="analisis-leyenda-flujo">
      <span className="analisis-leyenda-estable">Flujo estable</span>
    </div>}
    <div className="analisis-grafica-lienzo" style={{ height: alto }}>
      <canvas ref={lienzo} role="img" tabIndex={interactiva ? 0 : undefined}
        aria-label={`${titulo} durante la medición. ${total} valores válidos. Los huecos no se interpolan. ${interactiva ? "Flechas, Inicio y Fin para consultar muestras." : ""}`}
        onKeyDown={interactiva ? consultarConTeclado : undefined} />
    </div>
    <span className="solo-lector" aria-live="polite">{lectura?.grafica === grafica ? lectura.texto : ""}</span>
    {mostrarResumen && <footer className="analisis-grafica-pie">
      <table aria-label={`Estadísticas de ${titulo.toLowerCase()}`}>
        <thead><tr><th scope="col">Media</th><th scope="col">Mínimo</th><th scope="col">Máximo</th></tr></thead>
        <tbody><tr><td>{numeroInforme(resumen?.media)}{unidad}</td><td>{numeroInforme(resumen?.minima)}{unidad}</td><td>{numeroInforme(resumen?.maxima)}{unidad}</td></tr></tbody>
      </table>
      {total < datos.length && <span className="analisis-nota">{datos.length - total} sin dato</span>}
    </footer>}
  </article>;
}

function TablaMuestrasComun({ muestras }) {
  const [pagina, setPagina] = useState(0);
  const paginas = Math.max(1, Math.ceil(muestras.length / 100));
  const actual = Math.min(pagina, paginas - 1);
  const muestrasPagina = muestras.slice(actual * 100, (actual + 1) * 100);
  return (<>
    <div className="analisis-tabla analisis-muestras" tabIndex={0} role="region" aria-label="Tabla de muestras">
      <table aria-label="Muestras de la medición">
        <thead>
          <tr>
            <th>T (s)</th>
            <th>Velocidad (m/s)</th>
            <th>Caudal (m³/s)</th>
            <th>Consigna (%)</th>
            <th>Objetivo (%)</th>
            <th>Flujo</th>
            <th>Presión dinámica (Pa)</th>
            <th>Hz</th>
            <th>A</th>
            <th>RPM</th>
          </tr>
        </thead>
        <tbody>
          {muestrasPagina.map((muestra, indice) => (
            <tr key={muestra.id || indice}>
              <td>{numeroInforme(muestra.segundo)}</td>
              <td>{numeroInforme(muestra.velMs)}</td>
              <td>{numeroInforme(muestra.caudalM3s)}</td>
              <td>{numeroInforme(muestra.potPct)}</td>
              <td>{numeroInforme(muestra.consignaObjetivoPct)}</td>
              <td>{muestra.flujoEstable === true ? "Estable" : muestra.flujoEstable === false ? "Transición" : "—"}</td>
              <td>{numeroInforme(muestra.presionPa)}</td>
              <td>{numeroInforme(muestra.frecHz)}</td>
              <td>{numeroInforme(muestra.corrA)}</td>
              <td>{numeroInforme(muestra.rpm)}</td>
            </tr>
          ))}
          {!muestras.length && <tr><td colSpan={10} className="analisis-vacio">No hay muestras en esta selección.</td></tr>}
        </tbody>
      </table>
    </div>
    {paginas > 1 && <div className="analisis-paginacion">
      <button type="button" className="reg2boton reg2botonsecundario" disabled={!actual} onClick={() => setPagina(actual - 1)}>Anterior</button>
      <span>Página {actual + 1} de {paginas}</span>
      <button type="button" className="reg2boton reg2botonsecundario" disabled={actual === paginas - 1} onClick={() => setPagina(actual + 1)}>Siguiente</button>
    </div>}
  </>);
}

function ContenidoInforme({
  medicion,
  titulo = "Informe de medición",
  onDescargar,
  onBorrar,
  onCerrar,
  nombreEnsayo = "",
}) {
  const [vista, setVista] = useState("grafica");
  const [magnitud, setMagnitud] = useState("velocidad");
  const variable = magnitudes[magnitud];
  const muestras = medicion.muestras || VACIO;
  const consigna = useMemo(() => describirConsigna(medicion), [medicion]);
  const trazas = useMemo(() => crearTrazas(muestras), [muestras]);
  const tramos = useMemo(() => tramosEstables(muestras), [muestras]);
  const marcas = useMemo(() => cambiosConsigna(muestras), [muestras]);
  let duracionMostrada = '—';
  if (medicion.duracion) {
    duracionMostrada = medicion.duracion;
  } else if (medicion.duracionTexto) {
    duracionMostrada = medicion.duracionTexto;
  } else if (medicion.durSeg !== undefined) {
    duracionMostrada = `${numeroInforme(medicion.durSeg, 1)} s`;
  }

  return (
    <section className="analisis-ui analisis-informe">
      <header className="analisis-cabecera">
        <div className="analisis-titulo">
          <h3>{titulo}</h3>
        </div>
        <div className="analisis-acciones">
          {onDescargar ? (
            <button type="button" className="reg2boton reg2botonsecundario" onClick={onDescargar}>Descargar medición</button>
          ) : null}
          {onBorrar ? (
            <button type="button" className="reg2boton reg2botonsecundario" onClick={onBorrar}>Borrar medición</button>
          ) : null}
          {onCerrar ? (
            <button type="button" className="reg2boton reg2botonsecundario" onClick={onCerrar}>
              Ocultar
            </button>
          ) : null}
        </div>
      </header>

      <div className="analisis-resumen" tabIndex={0} role="region" aria-label="Resumen de la medición">
        <table>
          <thead><tr><th scope="col">Ensayo asociado</th><th scope="col">Nombre de la medición</th><th scope="col">Consigna</th><th scope="col">Duración</th><th scope="col">Muestras</th></tr></thead>
          <tbody><tr>
            <td>{nombreEnsayo || "—"}</td>
            <td>{medicion.nombre || "—"}</td>
            <td>{consigna}</td>
            <td>{duracionMostrada}</td>
            <td>{medicion.muestras?.length || 0}</td>
          </tr></tbody>
        </table>
      </div>
      <div className="analisis-vistas" role="group" aria-label="Contenido del informe">
        <button type="button" aria-pressed={vista === "grafica"} onClick={() => setVista("grafica")}>Gráfica</button>
        <button type="button" aria-pressed={vista === "muestras"} onClick={() => setVista("muestras")}>Muestras</button>
      </div>
      {vista === "grafica" && <div className="analisis-filtros">
        <label className="analisis-selector">Magnitud
          <select value={magnitud} onChange={e => setMagnitud(e.target.value)}>
            {Object.entries(magnitudes).map(([clave, v]) => <option key={clave} value={clave}>{v.titulo} ({v.unidad})</option>)}
          </select>
        </label>
      </div>}
      {vista === "grafica" && <section className="analisis-seccion" aria-label="Evolución de la medición">
        <GraficaMedicion key={magnitud} titulo={variable.titulo} color="var(--primary)" unidad={` ${variable.unidad}`}
          datos={trazas[magnitud] || []} tramos={tramos} marcas={marcas} alto={280} yDesdeCero={magnitud !== "temperatura"} interactiva />
      </section>}
      {vista === "muestras" && <TablaMuestrasComun muestras={muestras} />}

    </section>
  );
}

export function InformeMedicionComun({ medicion, cargando = false, textoCargando = "Cargando datos de la medición…",
  textoVacio = "Selecciona una medición para ver el informe.", ...props }) {
  if (cargando || !medicion) return <section className="analisis-ui analisis-informe"><p className="analisis-vacio">{cargando ? textoCargando : textoVacio}</p></section>;
  return <ContenidoInforme key={medicion.id} medicion={medicion} {...props} />;
}
