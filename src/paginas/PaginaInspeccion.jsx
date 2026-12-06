import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import CONFIGURACION_TUNEL from "../../shared/tunel.json";
import { VISUAL, VISTAS_TUNEL } from "../components/visor/ajustesTunel.js";

const VisorTunel = lazy(() => import("../components/visor/VisorTunel"));

const { geometria: GEOMETRIA } = CONFIGURACION_TUNEL;
const numero = valor => valor.toLocaleString('es-ES', { maximumFractionDigits: 3 });
const seccion = ({ anchoM, altoM }) => `${numero(anchoM)} × ${numero(altoM)} m`;

const PUNTOS_TUNEL = [
  {
    id: "embocadura",
    etiqueta: "Embocadura",
    resumen: "Entrada inicial del túnel: recoge el aire y lo dirige de forma ordenada hacia la línea aerodinámica.",
    descripcion:
      "La embocadura incorpora curvas de entrada pensadas para reducir perturbaciones y turbulencias desde el inicio. Su geometría ayuda a que el flujo entre de manera uniforme antes de pasar a la cámara de estabilización.",
    detalles: [
      {
        etiqueta: "Función",
        texto: "Canaliza el aire exterior hacia el resto del túnel evitando entradas bruscas o desordenadas.",
      },
      {
        etiqueta: "Diseño",
        texto: "Tiene una abertura de entrada con bordes curvos que enlazan con la cámara de estabilización. Estas curvas suavizan el paso del aire hacia el interior del túnel.",
      },
    ],
  },
  {
    id: "camara-estabilizacion",
    etiqueta: "Cámara de estabilización",
    resumen: "Homogeneiza y suaviza el flujo antes de que entre en la contracción.",
    descripcion:
      GEOMETRIA.camaraEstabilizacion.honeycomb
        ? "En esta zona se estabiliza el aire que viene de la embocadura. El panel honeycomb ayuda a reducir los movimientos transversales del flujo."
        : "En esta zona se estabiliza el aire que viene de la embocadura. La configuración actual no incluye un panel honeycomb.",
    detalles: [
      {
        etiqueta: "Función",
        texto: "Suaviza el flujo para que llegue a la contracción de forma más estable y repetible.",
      },
      {
        etiqueta: "Diseño",
        texto: `Tiene una sección de ${seccion(GEOMETRIA.camaraEstabilizacion)} y se sitúa entre la embocadura y la contracción. ${GEOMETRIA.camaraEstabilizacion.honeycomb ? "Incluye un panel honeycomb, formado por pequeños canales que orientan el aire en la dirección del flujo." : "La configuración actual no incluye un panel honeycomb."}`,
      },
    ],
  },
  {
    id: "contraccion",
    etiqueta: "Contracción",
    resumen: "Reduce progresivamente la sección de paso para acelerar el aire hacia la zona de ensayo.",
    descripcion:
      "La contracción utiliza una geometría decreciente y una curva optimizada para acelerar el flujo de forma controlada. Su objetivo es conseguir una transición eficiente hacia la sección de ensayo manteniendo un flujo homogéneo.",
    detalles: [
      {
        etiqueta: "Función",
        texto: "Incrementa la velocidad del aire sin introducir cambios bruscos en el flujo.",
      },
      {
        etiqueta: "Diseño",
        texto: `Sus paredes se estrechan de forma gradual desde ${seccion(GEOMETRIA.camaraEstabilizacion)} hasta ${seccion(GEOMETRIA.seccionEnsayo)}. Este cambio de sección se realiza a lo largo de ${numero(GEOMETRIA.contraccion.longitudM)} m mediante superficies curvas.`,
      },
    ],
  },
  {
    id: "seccion-ensayo",
    etiqueta: "Sección de ensayo",
    resumen: "Zona principal de pruebas: aquí se colocan los modelos, sensores o equipos de medida.",
    descripcion:
      `Es el tramo donde se realizan los ensayos. La sección configurada mide ${seccion(GEOMETRIA.seccionEnsayo)} y ${numero(GEOMETRIA.seccionEnsayo.longitudM)} m de longitud. Las ventanas permiten observar el ensayo.`,
    detalles: [
      {
        etiqueta: "Función",
        texto: "Permite colocar el modelo de ensayo y registrar la velocidad del flujo con el sistema de medida.",
      },
      {
        etiqueta: "Diseño",
        texto: `Es un tramo recto de sección ${seccion(GEOMETRIA.seccionEnsayo)} y ${numero(GEOMETRIA.seccionEnsayo.longitudM)} m de longitud. Dispone de ventanas para observar el modelo y el desarrollo del ensayo.`,
      },
    ],
  },
  {
    id: "difusor-adaptador",
    etiqueta: "Difusor",
    resumen: "Conecta la sección de ensayo con la turbomáquina.",
    descripcion:
      "El difusor actúa como transición geométrica y como difusor del flujo. Aumenta progresivamente el área de paso para reducir la velocidad, recuperar presión y minimizar pérdidas por separación del flujo.",
    detalles: [
      {
        etiqueta: "Función",
        texto: "Reduce la velocidad del aire a la salida de la sección de ensayo y favorece la recuperación de presión antes de llegar a la turbomáquina.",
      },
      {
        etiqueta: "Diseño",
        texto: `Es un conducto de transición entre la sección de ensayo y la brida de conexión. Su envolvente tiene ${numero(GEOMETRIA.difusor.envolvente.longitudM)} m de longitud y unas dimensiones exteriores de ${seccion(GEOMETRIA.difusor.envolvente)}.`,
      },
    ],
  },
  {
    id: "brida-conexion",
    etiqueta: "Brida",
    resumen: "Une el difusor con la turbomáquina y ayuda a mantener la integridad estructural del conjunto.",
    descripcion:
      "La brida asegura la unión entre el difusor-adaptador y la turbomáquina. También contribuye a amortiguar vibraciones generadas por la turbomáquina para que no se transmitan al resto de la instalación.",
    detalles: [
      {
        etiqueta: "Función",
        texto: "Mantiene conectados y alineados los dos módulos finales del túnel.",
      },
      {
        etiqueta: "Diseño",
        texto: "Es una pieza de unión situada entre el difusor y la turbomáquina. Rodea la abertura de paso del aire y permite fijar ambos componentes manteniendo su alineación.",
      },
    ],
  },
  {
    id: "turbomaquina",
    etiqueta: "Turbomáquina",
    resumen: "Genera el caudal de aire necesario para que el túnel funcione.",
    descripcion:
      "La turbomáquina impulsa el flujo de aire y su régimen se ajusta mediante el variador de frecuencia. Esto permite modificar la velocidad del flujo de forma precisa y adaptarla al ensayo.",
    detalles: [
      {
        etiqueta: "Función",
        texto: "Aporta la energía necesaria para mover el aire a lo largo del túnel. Al variar su velocidad de giro, cambia el caudal y la velocidad del aire en la sección de ensayo.",
      },
      {
        etiqueta: "Diseño",
        texto: "El conjunto tiene un elemento giratorio alojado en una carcasa y está conectado al difusor mediante la brida. Su velocidad de giro se regula con el variador de frecuencia.",
      },
    ],
  },
].map(punto => ({ ...punto, ...VISUAL.puntosInspeccion[punto.id] }));

const PUNTO_VISTA_GENERAL = {
  id: "",
  etiqueta: "Vista general del túnel",
  resumen: "Selecciona una etiqueta para enfocar una zona concreta del túnel.",
  descripcion:
    "Desde la vista general puedes explorar el modelo libremente y elegir una zona para centrar la cámara. La información inferior explica la función y el diseño de cada componente.",
  detalles: [
    {
      etiqueta: "Cómo usar esta vista",
      texto: "Pulsa una etiqueta del modelo o un punto de la lista para enfocar la cámara sobre esa parte del túnel.",
    },
    {
      etiqueta: "Objetivo",
      texto: "Relacionar visualmente cada componente con su función real dentro del flujo de aire.",
    },
  ],
};

function PaginaInspeccion() {
  const [puntoActivoId, setPuntoActivoId] = useState("");
  const [contadorReinicioVista, setContadorReinicioVista] = useState(0);
  const [vistaCamaraActiva, setVistaCamaraActiva] = useState(null);
  const [desplegableEtiquetasAbierto, setDesplegableEtiquetasAbierto] = useState(false);
  const selectorEtiquetasRef = useRef(null);

  const puntoActivo = PUNTOS_TUNEL.find((punto) => punto.id === puntoActivoId) || PUNTO_VISTA_GENERAL;

  useEffect(() => {
    function cerrarSiSeHaceClickFuera(evento) {
      if (!selectorEtiquetasRef.current?.contains(evento.target)) {
        setDesplegableEtiquetasAbierto(false);
      }
    }

    function cerrarConEscape(evento) {
      if (evento.key === "Escape") {
        setDesplegableEtiquetasAbierto(false);
      }
    }

    document.addEventListener("mousedown", cerrarSiSeHaceClickFuera);
    document.addEventListener("keydown", cerrarConEscape);

    return () => {
      document.removeEventListener("mousedown", cerrarSiSeHaceClickFuera);
      document.removeEventListener("keydown", cerrarConEscape);
    };
  }, []);

  const seleccionarPunto = useCallback((puntoId) => {
    const puntoSeleccionado = PUNTOS_TUNEL.find((punto) => punto.id === puntoId);

    setPuntoActivoId(puntoId);
    // Una nueva solicitud permite volver a enfocar incluso la misma pieza.
    setVistaCamaraActiva({
      camara: [...puntoSeleccionado.vista.camara],
      objetivo: [...puntoSeleccionado.vista.objetivo],
    });
    setDesplegableEtiquetasAbierto(false);
  }, []);

  const gestionarInteraccionManualModelo = useCallback(() => {
    setPuntoActivoId("");
    setDesplegableEtiquetasAbierto(false);
  }, []);

  const volverAVistaInicial = useCallback(() => {
    setPuntoActivoId("");
    setVistaCamaraActiva(null);
    setContadorReinicioVista((valorActual) => valorActual + 1);
    setDesplegableEtiquetasAbierto(false);
  }, []);

  return (
    <div className="page page--inspeccion">
      <section className="inspescena">
        <div className="inspescenafondo">
          <Suspense fallback={<div className="inspescenacanvas inspescenacanvasplaceholder" />}>
            <VisorTunel
              className="inspescenacanvas"
              vistaActiva={vistaCamaraActiva}
              puntosInteres={PUNTOS_TUNEL}
              puntoActivoId={puntoActivoId}
              onSeleccionarPunto={seleccionarPunto}
              {...VISTAS_TUNEL.inspeccion}
              zoomHabilitado={false}
              solicitudReinicio={contadorReinicioVista}
              onInteraccionUsuario={gestionarInteraccionManualModelo}
              dprMaximo={1}
              ocultarEtiquetasDuranteMovimiento
            />
          </Suspense>
        </div>

        <div className="inspescenalateral">
          <div ref={selectorEtiquetasRef} className="inspselector">
            <span className="inspselectoretiqueta">Etiquetas del túnel</span>
            <button
              type="button"
              className="inspselectorcontrol"
              onClick={() =>
                setDesplegableEtiquetasAbierto((valorActual) => !valorActual)
              }
              aria-haspopup="listbox"
              aria-expanded={desplegableEtiquetasAbierto}
            >
              <span className="inspselectorvalor">
                {puntoActivoId ? puntoActivo.etiqueta : "Selecciona una etiqueta"}
              </span>
              <span
                className={`inspselectorflecha ${
                  desplegableEtiquetasAbierto ? "inspselectorflechaabierta" : ""
                }`}
                aria-hidden="true"
              >
                ▾
              </span>
            </button>

            {desplegableEtiquetasAbierto ? (
              <div className="inspselectorlista" role="listbox">
                {PUNTOS_TUNEL.map((punto) => (
                  <button
                    key={punto.id}
                    type="button"
                    className={`inspselectoritem ${
                      punto.id === puntoActivoId ? "inspselectoritemactivo" : ""
                    }`}
                    onClick={() => seleccionarPunto(punto.id)}
                  >
                    {punto.etiqueta}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        </div>

        <button
          type="button"
          className="inspreset"
          onClick={volverAVistaInicial}
        >
          Volver a la posición inicial
        </button>

        <div className="inspescenainferior">
          <article className="inspactivo">
            <div className="inspactivocabecera">
              <div>
                <h3 className="inspactivotitulo">{puntoActivo.etiqueta}</h3>
              </div>
            </div>

            <div className="inspactivocuerpo">
              <p className="inspactivoresumen">{puntoActivo.resumen}</p>
              <p className="inspactivotexto">{puntoActivo.descripcion}</p>

              {puntoActivo.detalles?.length ? (
                <div className="inspdetalles">
                  {puntoActivo.detalles.map((detalle) => (
                    <section key={detalle.etiqueta} className="inspdetalle">
                      <div>
                        <span>{detalle.etiqueta}</span>
                        <p>{detalle.texto}</p>
                      </div>
                    </section>
                  ))}
                </div>
              ) : null}
            </div>
          </article>

          <aside className="insppuntos">
            <div className="insppuntoscabecera">
              <div>
                <h3 className="inspactivotitulo">Puntos de interés</h3>
              </div>
            </div>

            <div className="insplista">
              {PUNTOS_TUNEL.map((punto) => (
                <button
                  key={punto.id}
                  type="button"
                  className={`inspitem ${
                    punto.id === puntoActivoId ? "inspitemactivo" : ""
                  }`}
                  onClick={() => seleccionarPunto(punto.id)}
                >
                  <span>
                    <strong>{punto.etiqueta}</strong>
                    <small>{punto.resumen}</small>
                  </span>
                </button>
              ))}
            </div>
          </aside>
        </div>
      </section>
    </div>
  );
}

export default PaginaInspeccion;
