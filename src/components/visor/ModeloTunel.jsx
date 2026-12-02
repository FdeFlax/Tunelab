import { memo, useEffect, useMemo } from 'react';
import { Html } from '@react-three/drei';
import { useLoader, useThree } from '@react-three/fiber';
import { CargadorGLB } from '../../servicios/modelos3d.js';
import CONFIGURACION_TUNEL from '../../../shared/tunel.json';
import { VISTAS_TUNEL } from './ajustesTunel.js';

const MODELO_GLB = CONFIGURACION_TUNEL.modeloGlb;
const VISTA = VISTAS_TUNEL.visor;
useLoader.preload(CargadorGLB, MODELO_GLB);

const PuntosInteres = memo(function PuntosInteres({ puntos, puntoActivoId, onSeleccionarPunto }) {
  function detenerEventoEtiqueta(evento) {
    evento.stopPropagation();
    evento.nativeEvent?.stopImmediatePropagation?.();
  }

  function seleccionarEtiqueta(evento, puntoId) {
    evento.preventDefault();
    detenerEventoEtiqueta(evento);
    onSeleccionarPunto?.(puntoId);
  }

  return puntos.map((punto) => (
    <Html key={punto.id} position={punto.posicion} distanceFactor={5} zIndexRange={[1000, 0]}>
      <div className="visorpuntowrapper">
        <button
          type="button"
          className={`visorpuntoboton ${
            puntoActivoId === punto.id ? "visorpuntobotonactivo" : ""
          }`}
          style={{
            "--desplazamiento-etiqueta-x": punto.desplazamientoEtiqueta?.x || "0px",
            "--desplazamiento-etiqueta-y": punto.desplazamientoEtiqueta?.y || "0px",
          }}
          onPointerDown={detenerEventoEtiqueta}
          onClick={(evento) => seleccionarEtiqueta(evento, punto.id)}
        >
          <span>{punto.etiqueta}</span>
        </button>
      </div>
    </Html>
  ));
});

export const ModeloTunel = memo(function ModeloTunel({
  puntosInteres,
  puntoActivoId,
  onSeleccionarPunto,
  rotacionModeloY = VISTA.rotacionModeloY,
  escalaModelo = VISTA.escalaModelo,
  desplazamientoModelo = VISTA.desplazamientoModelo,
  mostrarPuntosInteres = true,
}) {
  const { scene } = useLoader(CargadorGLB, MODELO_GLB);
  const { gl } = useThree();
  const { escenaVisor, materialesVisor, texturasVisor } = useMemo(() => {
    const escenaVisor = scene.clone(true);
    const materialesVisor = new Map();
    const texturasVisor = new Map();
    const anisotropia = Math.min(8, gl.capabilities.getMaxAnisotropy());

    function prepararMaterial(material) {
      if (!materialesVisor.has(material)) {
        const copia = material.clone();
        const esCristal = material.name === "VIDRIO";
        const esPegatina = /pegatina/i.test(material.name);

        if (esCristal) {
          // La transparencia ya está en el GLB. Estos ajustes son de Three.js.
          copia.depthWrite = false;
          copia.forceSinglePass = true;
        } else if (esPegatina) {
          copia.polygonOffset = true;
          copia.polygonOffsetFactor = -1;
          copia.polygonOffsetUnits = -1;
          // El GLB define el recorte; Three.js suaviza sus bordes con MSAA.
          if (copia.alphaTest > 0) {
            copia.alphaToCoverage = true;
          }
        }

        for (const propiedad of ["map", "normalMap", "roughnessMap", "metalnessMap"]) {
          const textura = copia[propiedad];
          if (!textura) continue;
          if (!texturasVisor.has(textura)) {
            const texturaCopia = textura.clone();
            texturaCopia.anisotropy = anisotropia;
            texturaCopia.needsUpdate = true;
            texturasVisor.set(textura, texturaCopia);
          }
          copia[propiedad] = texturasVisor.get(textura);
        }
        materialesVisor.set(material, copia);
      }
      return materialesVisor.get(material);
    }

    escenaVisor.updateMatrixWorld(true);
    escenaVisor.traverse((objeto) => {
      if (!objeto.isMesh) return;
      objeto.material = Array.isArray(objeto.material)
        ? objeto.material.map(prepararMaterial)
        : prepararMaterial(objeto.material);
    });
    return { escenaVisor, materialesVisor, texturasVisor };
  }, [scene, gl]);

  useEffect(() => () => {
    materialesVisor.forEach((material) => material.dispose());
    texturasVisor.forEach((textura) => textura.dispose());
  }, [materialesVisor, texturasVisor]);

  return (
    <group
      position={desplazamientoModelo}
      rotation={[0, rotacionModeloY, 0]}
      scale={escalaModelo}
    >
      <primitive object={escenaVisor} />
      {mostrarPuntosInteres && puntosInteres?.length ? (
        <PuntosInteres
          puntos={puntosInteres}
          puntoActivoId={puntoActivoId}
          onSeleccionarPunto={onSeleccionarPunto}
        />
      ) : null}
    </group>
  );
});

