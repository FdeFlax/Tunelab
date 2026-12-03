import { memo, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import Visor3D from './Visor3D';
import ControladorCamara from './ControladorCamara';
import { ModeloTunel } from './ModeloTunel';
import { useThree } from '@react-three/fiber';
import { PMREMGenerator } from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { VISTAS_TUNEL } from './ajustesTunel.js';

const VISTA = VISTAS_TUNEL.visor;

function IluminacionLocal() {
  const obtenerEscena = useThree(state => state.get);

  useEffect(() => {
    // Three.js mantiene objetos mutables propios; se accede a ellos desde el efecto.
    const { gl, scene, invalidate } = obtenerEscena();
    const entornoAnterior = scene.environment;

    const entorno = new RoomEnvironment();
    const generadorEntorno = new PMREMGenerator(gl);
    const mapaEntorno = generadorEntorno.fromScene(entorno, 0.04);

    scene.environment = mapaEntorno.texture;
    invalidate();

    return () => {
      if (scene.environment === mapaEntorno.texture) {
        scene.environment = entornoAnterior;
      }

      mapaEntorno.dispose();
      entorno.dispose();
      generadorEntorno.dispose();
    };
  }, [obtenerEscena]);

  return null;
}

function VisorTunel({
  className = "",
  vistaActiva = null,
  puntosInteres = [],
  puntoActivoId = "",
  onSeleccionarPunto = null,
  posicionCamaraInicial = VISTA.posicionCamaraInicial,
  objetivoCamaraInicial = VISTA.objetivoCamaraInicial,
  campoVision = VISTA.campoVision,
  distanciaMinima = VISTA.distanciaMinima,
  distanciaMaxima = VISTA.distanciaMaxima,
  zoomHabilitado = true,
  solicitudReinicio = 0,
  onInteraccionUsuario = null,
  anguloPolarMinimo = VISTA.anguloPolarMinimo,
  anguloPolarMaximo = VISTA.anguloPolarMaximo,
  velocidadRotacion = VISTA.velocidadRotacion,
  factorFrenado = VISTA.factorFrenado,
  dprMaximo = 1.1,
  rotacionModeloY = VISTA.rotacionModeloY,
  escalaModelo = VISTA.escalaModelo,
  desplazamientoModelo = VISTA.desplazamientoModelo,
  ocultarEtiquetasDuranteMovimiento = false,
}) {
  const contenedorRef = useRef(null);
  const temporizadorEtiquetas = useRef(null);
  const [camaraEnMovimiento, setCamaraEnMovimiento] = useState(false);
  const mostrarPuntosInteres = !ocultarEtiquetasDuranteMovimiento || !camaraEnMovimiento;
  const marcarMovimiento = useCallback(() => {
    if (!ocultarEtiquetasDuranteMovimiento) return;
    setCamaraEnMovimiento(true);
    window.clearTimeout(temporizadorEtiquetas.current);
    // Esperar al último cambio de cámara, incluida la inercia tras soltar el ratón.
    temporizadorEtiquetas.current = window.setTimeout(() => {
      setCamaraEnMovimiento(false);
      temporizadorEtiquetas.current = null;
    }, 150);
  }, [ocultarEtiquetasDuranteMovimiento]);

  useEffect(() => () => window.clearTimeout(temporizadorEtiquetas.current), []);
  useEffect(() => {
    const contenedor = contenedorRef.current;

    if (!contenedor) {
      return undefined;
    }

    function permitirMenuContextual(evento) {
      evento.stopImmediatePropagation();
    }

    contenedor.addEventListener("contextmenu", permitirMenuContextual, true);

    return () => {
      contenedor.removeEventListener("contextmenu", permitirMenuContextual, true);
    };
  }, []);

  return (
    <div ref={contenedorRef} className={`tunnel-viewer ${className}`.trim()}>
      <Visor3D
        camera={{ position: posicionCamaraInicial, fov: campoVision, near: 0.1, far: 100 }}
        dprMaximo={dprMaximo}
        descripcion="Modelo 3D del túnel de viento"
        controles={{
          enableZoom: zoomHabilitado,
          enableDamping: true,
          dampingFactor: factorFrenado,
          maxDistance: distanciaMaxima,
          minDistance: distanciaMinima,
          minPolarAngle: anguloPolarMinimo,
          maxPolarAngle: anguloPolarMaximo,
          rotateSpeed: velocidadRotacion,
          onStart: marcarMovimiento,
          onChange: marcarMovimiento,
          onEnd: onInteraccionUsuario,
        }}
      >
        <IluminacionLocal />
        <hemisphereLight args={["#ffffff", "#aebdcc", 1.35]} />
        <ambientLight intensity={0.9} />
        <directionalLight position={[6, 5, 6]} intensity={2.4} />
        <directionalLight position={[-5, 3, -4]} intensity={1.1} />
        <directionalLight position={[0, -3, 5]} intensity={0.45} />
        <ControladorCamara
          vistaActiva={vistaActiva}
          posicionCamaraInicial={posicionCamaraInicial}
          objetivoCamaraInicial={objetivoCamaraInicial}
          solicitudReinicio={solicitudReinicio}
        />

        <Suspense fallback={null}>
          <ModeloTunel
            puntosInteres={puntosInteres}
            puntoActivoId={puntoActivoId}
            onSeleccionarPunto={onSeleccionarPunto}
            rotacionModeloY={rotacionModeloY}
            escalaModelo={escalaModelo}
            desplazamientoModelo={desplazamientoModelo}
            mostrarPuntosInteres={mostrarPuntosInteres}
          />
        </Suspense>
      </Visor3D>
    </div>
  );
}

export default memo(VisorTunel);
