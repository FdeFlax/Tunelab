import { importarGLB } from '../servicios/modelos3d.js';
self.onmessage = async ({
  data
}) => {
  try {
    const result = await importarGLB(data);
    self.postMessage(result, [result.positions.buffer]);
  } catch (error) {
    let mensaje = error.message || 'No se ha podido leer el GLB.';
    if (error instanceof TypeError || error instanceof RangeError) {
      mensaje = 'El GLB contiene datos incompletos o con un formato incorrecto. Vuelve a exportar la malla.';
    }
    self.postMessage({ error: mensaje });
  }
};
