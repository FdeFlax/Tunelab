import { useEffect, useRef } from 'react';
import { useThree } from '@react-three/fiber';
import { useBounds } from '@react-three/drei';
import { Vector3 } from 'three';

export default function ControladorCamara({
  vistaActiva, posicionCamaraInicial, objetivoCamaraInicial, solicitudReinicio = 0,
}) {
  const { camera, controls, invalidate } = useThree();
  const bounds = useBounds();
  const camaraInicializada = useRef(null);
  const posicion = vistaActiva?.camara || posicionCamaraInicial;
  const objetivo = vistaActiva?.objetivo || objetivoCamaraInicial;

  useEffect(() => {
    if (!controls) return;
    const centro = new Vector3(...objetivo);
    const destino = new Vector3(...posicion);
    if (camaraInicializada.current !== camera) {
      // Al abrir la página, cámara y controles parten de la misma vista.
      camera.up.set(0, 1, 0);
      camera.position.copy(destino);
      controls.target.copy(centro);
      controls.update();
      camaraInicializada.current = camera;
    } else {
      bounds.refresh().moveTo(destino).lookAt({ target: objetivo, up: [0, 1, 0] });
    }
    invalidate();
  }, [camera, controls, bounds, posicion, objetivo, solicitudReinicio, invalidate]);
  return null;
}
