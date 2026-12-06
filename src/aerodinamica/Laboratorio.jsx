import { useEffect, useMemo, useRef, useState } from 'react';
import { LIMITES_GLB, geometriaAjustada, evaluarObjeto } from '../servicios/modelos3d.js';
import { ORIENTACIONES, cortarCampo, pintarPlano, gradienteRapidez } from './mapasFlujo.js';
import { useFlujo } from './flujo.js';
import VistaObjeto from './vistaObjeto.jsx';
import './estilo.css';

const formatoNumero = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 2 });
const numero = n => formatoNumero.format(n);
const cm = n => `${n > 0 ? '+' : ''}${numero(n)} cm`;
const etiquetas = { vertical: 'Posición en el ancho (cm)', horizontal: 'Altura (cm)', transversal: 'Posición a lo largo (cm)' };

function Plano({ campo, orientacion }) {
  const lienzo = useRef(null);
  const eje = ORIENTACIONES[orientacion].normal;
  const ultimoIndice = campo.shape[eje] - 1;
  const [indice, setIndice] = useState(() => Math.round(-campo.origin[eje] / campo.step));
  const indicePlano = Math.max(0, Math.min(ultimoIndice, indice));
  const posicionCm = campo.origin[eje] + indicePlano * campo.step;
  useEffect(() => {
    const frame = requestAnimationFrame(() => pintarPlano(lienzo.current, cortarCampo(campo, orientacion, indicePlano)));
    return () => cancelAnimationFrame(frame);
  }, [campo, orientacion, indicePlano]);
  return <section className="plano-flujo" aria-labelledby={`titulo-${orientacion}`}>
    <h3 id={`titulo-${orientacion}`}>{ORIENTACIONES[orientacion].nombre}</h3>
    <figure className="mapa"><div className="superficie-mapa"><canvas ref={lienzo} id={`mapa-${orientacion}`} role="img" aria-label={`Velocidad en m/s: plano ${orientacion}, ${cm(posicionCm)}, escala de 0 a ${numero(campo.escalaMaxMs)} m/s`} /></div></figure>
    <div className="control">
      <label htmlFor={`posicion-${orientacion}`}>{etiquetas[orientacion]}</label>
      <div className="rango-con-valor">
        <input id={`posicion-${orientacion}`} type="range" min={0} max={ultimoIndice} step={1} value={indicePlano} aria-valuetext={cm(posicionCm)} onChange={e => setIndice(Number(e.target.value))} />
        <output htmlFor={`posicion-${orientacion}`}>{cm(posicionCm)}</output>
      </div>
    </div>
  </section>;
}

export default function Laboratorio() {
  const archivo = useRef(null);
  const importacion = useRef({ version: 0 });
  const [cargando, setCargando] = useState(false);
  const [avisoCarga, setAvisoCarga] = useState('');
  const [modelo, setModelo] = useState(null);
  const [parametros, setParametros] = useState(null);
  const [consigna, setConsigna] = useState(null);
  const [tamanoElegido, setTamanoElegido] = useState(20);
  let limitesTamano = null;
  if (modelo?.medidas && parametros && modelo.medidas.every(medida => medida > 0)) {
    let minimo = 0;
    let maximo = Infinity;
    for (let eje = 0; eje < 3; eje++) {
      minimo = Math.max(minimo, parametros.minimoObjetoCm / modelo.medidas[eje]);
      maximo = Math.min(maximo, parametros.maximosObjetoCm[eje] / modelo.medidas[eje]);
    }
    // Redondear hacia dentro permite introducir los límites mostrados sin excederlos.
    limitesTamano = {
      minimo: Math.ceil(minimo * 100) / 100,
      maximo: Math.floor(maximo * 100) / 100,
    };
  }
  let ayudaTamano = 'Esperando los límites de tamaño.';
  if (limitesTamano) {
    ayudaTamano = `Mínimo: ${numero(limitesTamano.minimo)} cm · Máximo: ${numero(limitesTamano.maximo)} cm`;
    if (limitesTamano.minimo > limitesTamano.maximo) {
      ayudaTamano = 'No hay un tamaño compatible con las proporciones de este objeto.';
    }
  }
  const tamanoValido = Number.isFinite(tamanoElegido) && tamanoElegido > 0 &&
    (!limitesTamano || (tamanoElegido >= limitesTamano.minimo && tamanoElegido <= limitesTamano.maximo));
  const objeto = useMemo(() => {
    if (!modelo || !tamanoValido) return null;
    const ajuste = geometriaAjustada(modelo.positions, tamanoElegido);
    return {
      geometria: ajuste.geometry,
      posiciones: ajuste.geometry.attributes.position.array,
      medidas: ajuste.dimensions,
      nombre: modelo.nombre,
      tamano: tamanoElegido,
    };
  }, [modelo, tamanoElegido, tamanoValido]);
  useEffect(() => () => objeto?.geometria.dispose(), [objeto]);
  const flujo = useFlujo(cargando ? null : objeto, consigna);
  useEffect(() => {
    if (flujo.capacidad.data) setParametros(flujo.capacidad.data.parametros);
  }, [flujo.capacidad.data]);
  let revision;
  if (tamanoValido) {
    revision = evaluarObjeto(objeto, parametros);
  } else {
    revision = { titulo: 'Revisa el tamaño', motivo: 'Introduce un tamaño mayor que cero.' };
    if (limitesTamano) {
      revision.motivo = 'El tamaño debe estar dentro del intervalo indicado.';
      if (limitesTamano.minimo > limitesTamano.maximo) revision.motivo = ayudaTamano;
    }
  }
  const aire = flujo.capacidad.data?.parametros.aire;

  function detenerImportacion() {
    importacion.current.worker?.terminate();
    clearTimeout(importacion.current.temporizador);
  }
  useEffect(() => () => {
    importacion.current.version++;
    detenerImportacion();
  }, []);

  async function cargarArchivo(archivoGlb) {
    if (flujo.activo) return;
    detenerImportacion();
    const version = ++importacion.current.version;
    setCargando(true);
    setAvisoCarga('Leyendo y revisando el objeto…');
    const terminar = (mensaje = '') => {
      if (version !== importacion.current.version) return;
      detenerImportacion();
      setCargando(false);
      setAvisoCarga(mensaje);
    };
    try {
      if (!/\.glb$/i.test(archivoGlb.name)) {
        throw new Error('Selecciona un archivo con extensión .glb.');
      }
      if (!archivoGlb.size || archivoGlb.size > LIMITES_GLB.bytesEntrada) {
        throw new Error(`El archivo debe ocupar entre 1 byte y ${LIMITES_GLB.bytesEntrada / 1048576} MB.`);
      }
      const buffer = await archivoGlb.arrayBuffer();
      if (version !== importacion.current.version) return;

      const worker = new Worker(new URL('./importar.worker.js', import.meta.url), { type: 'module' });
      importacion.current.worker = worker;
      worker.onerror = () => terminar('No se pudo abrir el lector del modelo. Recarga la página e inténtalo otra vez.');
      worker.onmessage = ({ data }) => {
        if (version !== importacion.current.version) return;
        if (data.error) return terminar(data.error);
        setModelo({ ...data, nombre: archivoGlb.name });
        setTamanoElegido(20);
        terminar();
      };
      importacion.current.temporizador = setTimeout(() => {
        terminar('La revisión ha superado 30 segundos. Exporta una malla más sencilla.');
      }, 30000);
      worker.postMessage(buffer, [buffer]);
    } catch (error) {
      terminar(error.message);
    }
  }
  const capacidad = flujo.capacidad;
  let aviso = flujo.aviso;
  if (!aviso) {
    if (!flujo.consignaValida) {
      aviso = 'Introduce una consigna entre 0 y 100 %.';
    } else if (capacidad.isLoading) {
      aviso = 'Actualizando condiciones…';
    } else if (capacidad.isError) {
      aviso = capacidad.error?.detalle || 'No se puede conectar con el servidor.';
    } else if (!capacidad.data?.configurado) {
      aviso = 'El motor de cálculo no está configurado.';
    } else if (aire?.velocidadMs === 0) {
      aviso = 'Túnel en reposo. Aumenta la consigna para calcular el flujo.';
    }
  }
  const calculoBloqueado = cargando || !objeto || Boolean(revision.motivo) || !flujo.puedeCalcular;
  let contenidoResultado;
  if (flujo.campo) {
    contenidoResultado = <div className="planos-flujo">
      {Object.keys(ORIENTACIONES).map(orientacion => <Plano key={orientacion} campo={flujo.campo} orientacion={orientacion} />)}
    </div>;
  } else if (objeto && !cargando) {
    contenidoResultado = <div className="vacio"><div className="vista-objeto"><VistaObjeto geometria={objeto.geometria} /></div></div>;
  } else {
    const mensaje = flujo.activo ? 'El mapa aparecerá aquí al terminar.' : 'Carga un objeto y calcula para ver el flujo.';
    contenidoResultado = <div className="vacio"><p>{mensaje}</p></div>;
  }
  return <div className="laboratorio">
    <section className="configuracion" aria-label="Configuración del cálculo">
      <input ref={archivo} type="file" accept=".glb,model/gltf-binary" hidden disabled={flujo.activo} onChange={e => {
        const seleccionado = e.target.files[0];
        if (seleccionado) cargarArchivo(seleccionado);
        e.target.value = '';
      }} />
      <div className="acciones-laboratorio" role="group" aria-label="Acciones de aerodinámica">
        <button type="button" disabled={cargando || flujo.activo} title={`Archivo GLB, máximo ${LIMITES_GLB.bytesEntrada / 1048576} MB`} onClick={() => archivo.current.click()}>Importar GLB</button>
        <span className="archivo-info" aria-busy={cargando} aria-live="polite">{modelo?.nombre || 'Ningún objeto cargado'}</span>
        <div className="acciones-calculo">
          <button className="primario" type="button" aria-describedby="detalle-bloqueo-flujo estado-flujo" aria-busy={flujo.activo} disabled={calculoBloqueado} onClick={flujo.calcular}>
            {flujo.activo && <span className="indicador-calculo" aria-hidden="true" />}<span>{flujo.activo ? 'Calculando…' : 'Calcular flujo'}</span>
          </button>
          {flujo.activo && <button type="button" disabled={flujo.cancelacionPedida} onClick={flujo.cancelar}>Cancelar</button>}
          {!capacidad.data?.configurado && <button type="button" onClick={() => capacidad.refetch()}>Reintentar conexión</button>}
        </div>
      </div>
      <div className="entrada-flujo">
        <label htmlFor="consigna-flujo">Consigna del variador (%)</label>
        <input id="consigna-flujo" type="number" min="0" max="100" step="any" value={consigna ?? parametros?.consignaPct ?? ''}
          disabled={flujo.activo || !parametros} aria-invalid={!flujo.consignaValida} aria-describedby="velocidad-flujo estado-flujo"
          onChange={e => setConsigna(e.target.value === '' ? '' : Number(e.target.value))} />
        <span id="velocidad-flujo" aria-live="polite">Velocidad estimada: <strong>{aire ? `${numero(aire.velocidadMs)} m/s` : '—'}</strong></span>
      </div>
      {modelo && <div className="entrada-flujo">
        <label htmlFor="tamano-objeto">Tamaño del objeto (cm)</label>
        <input id="tamano-objeto" type="number" min={limitesTamano?.minimo} max={limitesTamano?.maximo} step="any"
          value={tamanoElegido} disabled={cargando || flujo.activo || !parametros}
          aria-invalid={!tamanoValido || revision.titulo === 'Revisa el tamaño'} aria-describedby="ayuda-tamano detalle-bloqueo-flujo detalle-limites-flujo"
          onChange={e => setTamanoElegido(e.target.value === '' ? '' : Number(e.target.value))} />
        <span id="ayuda-tamano" aria-live="polite">{ayudaTamano}</span>
      </div>}
      <p id="estado-carga" role="status" className="ayuda">{avisoCarga}</p>
      {revision.titulo && <div className="bloqueo-flujo" role="status"><strong>{revision.titulo}</strong><p id="detalle-bloqueo-flujo">{revision.motivo}</p>{revision.detalles && <p id="detalle-limites-flujo">{revision.detalles}</p>}</div>}
      <div className="estado-calculo" hidden={!aviso}><p id="estado-flujo" className="ayuda" role="status">{aviso}</p></div>
    </section>
    <section className="resultados" aria-label="Objeto y mapas de flujo">
      {flujo.campo && <div className="escala-flujo" aria-label={`Escala común de velocidad: de 0 a ${numero(flujo.campo.escalaMaxMs)} m/s o más`}>
        <span>Velocidad (m/s)</span><span>0</span>
        <span className="barra-escala" style={{ background: gradienteRapidez }} aria-hidden="true" />
        <span>≥ {numero(flujo.campo.escalaMaxMs)}</span>
      </div>}
      {contenidoResultado}
    </section>
  </div>;
}
