import { Box3, BufferAttribute, BufferGeometry, Euler, LoadingManager, Matrix4, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export const LIMITES_GLB = {
  bytes: 20 * 1024 * 1024,
  bytesEntrada: 100 * 1024 * 1024,
  triangulos: 200000,
  vertices: 600000,
  nodos: 512
};

const entero = (v, min, max) => Number.isSafeInteger(v) && v >= min && v <= max;
const exigir = (condicion, texto) => {
  if (!condicion) throw new Error(texto);
};

export function comprobarGLB(buffer, limiteEntrada = LIMITES_GLB.bytesEntrada) {
  exigir(buffer instanceof ArrayBuffer && buffer.byteLength >= 28, 'El archivo está vacío o incompleto: no contiene una cabecera GLB válida.');
  exigir(buffer.byteLength <= limiteEntrada, `El GLB supera el límite de ${limiteEntrada / 1048576} MB.`);
  const vistaBinaria = new DataView(buffer);
  exigir(vistaBinaria.getUint32(0, true) === 0x46546c67 && vistaBinaria.getUint32(4, true) === 2, 'Selecciona un archivo GLB versión 2. No se admiten GLTF ni archivos renombrados.');
  exigir(vistaBinaria.getUint32(8, true) === buffer.byteLength, 'El GLB está incompleto o tiene una longitud incorrecta.');
}

// El visor del túnel conserva sus materiales. El filtro de Aerodinámica se registra aparte.
export class CargadorGLB extends GLTFLoader {
  parse(data, path, onLoad, onError) {
    try {
      comprobarGLB(data);
    } catch (error) {
      if (onError) return onError(error);
      throw error;
    }
    return super.parse(data, path, onLoad, onError);
  }
}

// Solo acota los bloques antes de leerlos; GLTFLoader interpreta el GLB y sus vértices.
function comprobarBloques(buffer) {
  comprobarGLB(buffer);
  const vistaBinaria = new DataView(buffer);
  const bytesJson = vistaBinaria.getUint32(12, true);
  exigir(vistaBinaria.getUint32(16, true) === 0x4e4f534a && bytesJson <= 2 * 1024 * 1024 && bytesJson % 4 === 0,
    'La descripción del GLB es demasiado grande o inválida.');
  const cabeceraBin = 20 + bytesJson;
  exigir(cabeceraBin + 8 <= buffer.byteLength, 'Falta la geometría binaria del GLB.');
  const bytesBin = vistaBinaria.getUint32(cabeceraBin, true);
  exigir(vistaBinaria.getUint32(cabeceraBin + 4, true) === 0x004e4942 && bytesBin % 4 === 0 && cabeceraBin + 8 + bytesBin === buffer.byteLength,
    'Bloque GLB inválido. Exporta un archivo con una descripción y un bloque binario.');
  return bytesBin;
}

// Política de importación: geometría estática y acotada, sin cargar apariencia ni URLs.
// Se ejecuta al registrar el plugin, antes de que GLTFLoader cargue las dependencias.
function filtrarGeometria(json, bytesBin, rellenos) {
  exigir(json.asset?.version === '2.0', 'Selecciona un archivo GLB versión 2.');
  exigir(json.buffers?.length === 1 && json.buffers[0].uri === undefined,
    'Usa un GLB autónomo, con la geometría incluida en el archivo.');
  const bytesBuffer = json.buffers[0].byteLength;
  exigir(entero(bytesBuffer, 1, bytesBin), 'Tamaño del buffer GLB inválido.');
  const extensiones = new Set([...(json.extensionsUsed || []), ...(json.extensionsRequired || [])]);
  exigir(![...extensiones].some(e => /draco|meshopt|instancing/i.test(e)), 'Exporta el GLB sin compresión Draco/Meshopt ni instancias GPU.');
  const textura = ['KHR_texture_transform', 'EXT_texture_webp', 'EXT_texture_avif', 'KHR_texture_basisu'];
  exigir((json.extensionsRequired || []).every(e => e === 'KHR_mesh_quantization' || e.startsWith('KHR_materials_') || textura.includes(e)),
    'El GLB requiere una extensión no admitida. Exporta una malla GLB estándar.');
  exigir(!json.skins?.length, 'Exporta el objeto como una malla estática, sin esqueleto.');
  const nodos = json.nodes || [];
  const mallas = json.meshes || [];
  exigir(nodos.length > 0 && nodos.length <= LIMITES_GLB.nodos && mallas.length <= 128,
    'El archivo tiene demasiadas piezas. Exporta solo el objeto que quieras estudiar.');
  const escena = json.scenes?.[json.scene ?? 0];
  exigir(escena && Array.isArray(escena.nodes) && escena.nodes.length > 0, 'El GLB no tiene una escena visible.');
  const usados = new Set();
  let bytesGeometria = 0;
  function comprobarAccesor(indice, posicion) {
    const accesor = json.accessors?.[indice];
    const vista = json.bufferViews?.[accesor?.bufferView];
    exigir(entero(indice, 0, (json.accessors?.length || 0) - 1) && accesor && vista && !accesor.sparse,
      'La geometría tiene datos incompletos o dispersos. Exporta una malla estándar.');
    const bytes = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 }[accesor.componentType];
    exigir(bytes && accesor.type === (posicion ? 'VEC3' : 'SCALAR') && entero(accesor.count, 1, LIMITES_GLB.vertices),
      'La geometría tiene un tamaño o formato no admitido.');
    exigir(posicion || [5121, 5123, 5125].includes(accesor.componentType) && !accesor.normalized, 'Índices de triángulos inválidos.');
    // GLTFLoader decodifica los datos; estos límites evitan rangos falsos y reservas excesivas.
    const inicio = vista.byteOffset ?? 0;
    const desplazamientoLocal = accesor.byteOffset ?? 0;
    const bytesElemento = bytes * (posicion ? 3 : 1);
    const salto = vista.byteStride ?? bytesElemento;
    exigir(vista.buffer === 0 && !vista.extensions && entero(inicio, 0, bytesBuffer) && entero(vista.byteLength, 1, bytesBuffer - inicio),
      'Los datos de la malla exceden el archivo.');
    const offsetsValidos = entero(desplazamientoLocal, 0, vista.byteLength) && entero(salto, bytesElemento, 252);
    const alineacionValida = salto % bytes === 0 && (inicio + desplazamientoLocal) % bytes === 0;
    const finAccesor = desplazamientoLocal + (accesor.count - 1) * salto + bytesElemento;
    exigir(offsetsValidos && alineacionValida && finAccesor <= vista.byteLength, 'Los datos de la malla exceden el archivo.');
    // Three necesita el último intervalo completo aunque glTF omita su relleno final.
    const longitud = Math.floor(desplazamientoLocal / salto) * salto + accesor.count * salto;
    if (salto !== bytesElemento && longitud > vista.byteLength) {
      rellenos.set(accesor.bufferView, Math.max(rellenos.get(accesor.bufferView) || 0, longitud));
    }
    for (const propiedad of ['min', 'max']) {
      if (!posicion || !Array.isArray(accesor[propiedad]) || accesor[propiedad].length !== 3 || !accesor[propiedad].every(Number.isFinite)) delete accesor[propiedad];
    }
    if (!usados.has(indice)) bytesGeometria += accesor.count * (posicion ? 12 : 4);
    usados.add(indice);
    exigir(bytesGeometria <= LIMITES_GLB.bytes, 'La geometría preparada supera 20 MB. Simplifica la malla antes de importarla.');
    return accesor.count;
  }
  const triangulosPorMalla = mallas.map(malla => {
    exigir(Array.isArray(malla.primitives) && malla.primitives.length <= 128, 'La malla no tiene superficies válidas.');
    let cantidad = 0;
    malla.primitives = malla.primitives.map(p => {
      exigir((p.mode ?? 4) === 4 && !p.targets && !p.extensions, 'Exporta superficies trianguladas, estáticas y sin compresión.');
      const vertices = comprobarAccesor(p.attributes?.POSITION, true);
      const total = p.indices === undefined ? vertices : comprobarAccesor(p.indices, false);
      exigir(total % 3 === 0, 'Hay un triángulo incompleto en la malla.');
      cantidad += total / 3;
      return { attributes: { POSITION: p.attributes.POSITION }, indices: p.indices, mode: 4 };
    });
    return cantidad;
  });
  const nodosLimpios = nodos.map(nodo => {
    exigir(nodo.skin === undefined && !nodo.extensions, 'Exporta los nodos como mallas estáticas sin extensiones.');
    exigir(!nodo.matrix || nodo.translation === undefined && nodo.rotation === undefined && nodo.scale === undefined,
      'El nodo mezcla dos formatos de transformación.');
    if (nodo.mesh !== undefined) exigir(entero(nodo.mesh, 0, mallas.length - 1), 'Referencia a una pieza inexistente.');
    if (nodo.children !== undefined) exigir(Array.isArray(nodo.children), 'Jerarquía de piezas inválida.');
    for (const [propiedad, tamanoCandidato] of [['matrix', 16], ['translation', 3], ['rotation', 4], ['scale', 3]]) {
      if (nodo[propiedad] !== undefined) exigir(Array.isArray(nodo[propiedad]) && nodo[propiedad].length === tamanoCandidato && nodo[propiedad].every(v => Number.isFinite(v) && Math.abs(v) <= 1e12),
        'Transformación del objeto inválida.');
    }
    if (nodo.rotation) exigir(Math.abs(Math.hypot(...nodo.rotation) - 1) < 0.001, 'La rotación de una pieza no es válida.');
    if (nodo.matrix) exigir(nodo.matrix[3] === 0 && nodo.matrix[7] === 0 && nodo.matrix[11] === 0 && nodo.matrix[15] === 1,
      'La matriz de una pieza no es una transformación afín.');
    return Object.fromEntries(['mesh', 'children', 'matrix', 'translation', 'rotation', 'scale'].filter(k => nodo[k] !== undefined).map(k => [k, nodo[k]]));
  });
  let triangulos = 0;
  let piezas = 0;
  const visitados = new Set();
  function visitar(id, profundidad) {
    exigir(entero(id, 0, nodos.length - 1) && !visitados.has(id) && profundidad < 64, 'La jerarquía contiene ciclos o piezas repetidas.');
    visitados.add(id);
    if (nodos[id].mesh !== undefined) {
      triangulos += triangulosPorMalla[nodos[id].mesh];
      piezas++;
    }
    exigir(triangulos <= LIMITES_GLB.triangulos, 'El modelo supera 200.000 triángulos. Simplifica la malla antes de importarla.');
    for (const hijo of nodos[id].children || []) visitar(hijo, profundidad + 1);
  }
  escena.nodes.forEach(id => visitar(id, 0));
  exigir(triangulos > 0, 'La escena no contiene superficies trianguladas.');
  const datos = { pieces: piezas, triangles: triangulos, animationsIgnored: Boolean(json.animations?.length) };
  const geometria = { asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: escena.nodes }],
    nodes: nodosLimpios, meshes: mallas.map(malla => ({ primitives: malla.primitives })),
    buffers: [{ byteLength: bytesBuffer }], bufferViews: json.bufferViews, accessors: json.accessors,
    extensionsUsed: extensiones.has('KHR_mesh_quantization') ? ['KHR_mesh_quantization'] : [] };
  for (const propiedad of Object.keys(json)) delete json[propiedad];
  Object.assign(json, geometria);
  return datos;
}

export async function importarGLB(buffer) {
  const bytesBin = comprobarBloques(buffer);
  const gestorCarga = new LoadingManager();
  gestorCarga.setURLModifier(() => { throw new Error('El modelo intenta cargar un recurso externo.'); });
  let datos;
  let resultado;
  const cargador = new CargadorGLB(gestorCarga);
  cargador.register(lector => {
    const rellenos = new Map();
    datos = filtrarGeometria(lector.json, bytesBin, rellenos);
    return {
      name: 'TunelabGeometria',
      loadBufferView(indice) {
        if (!rellenos.has(indice)) return null; // Los bloques normales los carga Three.
        const vista = lector.json.bufferViews[indice];
        return lector.getDependency('buffer', 0).then(buffer => {
          const bytes = new Uint8Array(rellenos.get(indice));
          bytes.set(new Uint8Array(buffer, vista.byteOffset || 0, vista.byteLength));
          return bytes.buffer; // Solo añade ceros de relleno; no cambia ningún vértice.
        });
      }
    };
  });
  try {
    resultado = await cargador.parseAsync(buffer, '');
    resultado.scene.updateMatrixWorld(true);
    const posiciones = new Float32Array(datos.triangles * 9);
    const vertice = new Vector3();
    let desplazamiento = 0;
    resultado.scene.traverse(nodo => {
      if (!nodo.isMesh) return;
      const atributoPosicion = nodo.geometry.getAttribute('position');
      const indices = nodo.geometry.index;
      const total = indices ? indices.count : atributoPosicion.count;
      const determinante = nodo.matrixWorld.determinant();
      exigir(Math.abs(determinante) >= 1e-20, 'Una pieza tiene escala cero o una transformación singular.');
      for (let i = 0; i < total; i++) {
        // Una reflexión cambia el orden de las caras: intercambiamos sus dos últimos vértices.
        const esquina = i % 3;
        let posicionIndice = i;
        if (determinante < 0 && esquina === 1) posicionIndice = i + 1;
        if (determinante < 0 && esquina === 2) posicionIndice = i - 1;
        const indice = indices ? indices.getX(posicionIndice) : posicionIndice;
        exigir(Number.isInteger(indice) && indice >= 0 && indice < atributoPosicion.count, 'El modelo contiene un índice de vértice inválido.');
        vertice.fromBufferAttribute(atributoPosicion, indice);
        vertice.applyMatrix4(nodo.matrixWorld);
        vertice.toArray(posiciones, desplazamiento);
        desplazamiento += 3;
      }
    });
    exigir(posiciones.every(Number.isFinite), 'El modelo tiene coordenadas no válidas.');
    const limites = new Box3().setFromBufferAttribute(new BufferAttribute(posiciones, 3));
    const dimensiones = limites.getSize(new Vector3()).toArray();
    const centro = limites.getCenter(new Vector3());
    const ladoMayor = Math.max(...dimensiones);
    exigir(ladoMayor > 1e-12 && ladoMayor <= 1e12, 'El objeto no tiene un tamaño utilizable.');
    for (let i = 0; i < posiciones.length; i += 3) {
      posiciones[i] = (posiciones[i] - centro.x) / ladoMayor;
      posiciones[i + 1] = (posiciones[i + 1] - centro.y) / ladoMayor;
      posiciones[i + 2] = (posiciones[i + 2] - centro.z) / ladoMayor;
    }
    // Trimesh revisará cierre, orientación y caras en el servidor antes del cálculo.
    return { positions: posiciones, dimensions: dimensiones, ...datos };
  } finally {
    resultado?.scene.traverse(nodo => {
      nodo.geometry?.dispose();
      if (Array.isArray(nodo.material)) nodo.material.forEach(m => m.dispose());
      else nodo.material?.dispose();
    });
  }
}

export function geometriaAjustada(posiciones, tamanoCm, angulos) {
  if (!Number.isFinite(tamanoCm) || tamanoCm <= 0 || angulos.length !== 3 || angulos.some(v => !Number.isFinite(v) || Math.abs(v) > 180)) throw new Error('Tamaño u orientación fuera del intervalo permitido.');
  const geometria = new BufferGeometry();
  geometria.setAttribute('position', new BufferAttribute(posiciones.slice(), 3));
  const radianes = angulos.map(grados => grados * Math.PI / 180);
  const rotacion = new Matrix4().makeRotationFromEuler(new Euler(...radianes, 'XYZ'));
  geometria.applyMatrix4(rotacion).scale(tamanoCm, tamanoCm, tamanoCm);
  geometria.computeBoundingBox();
  const centro = geometria.boundingBox.getCenter(new Vector3());
  geometria.translate(-centro.x, -centro.y, -centro.z);
  geometria.computeBoundingBox();
  geometria.computeVertexNormals();
  const dimensiones = geometria.boundingBox.getSize(new Vector3()).toArray();
  return {
    geometry: geometria,
    dimensions: dimensiones
  };
}

const numero = new Intl.NumberFormat('es-ES', {
  maximumFractionDigits: 2
});
const EJES = ['longitud', 'altura', 'ancho'];
export function maximoTamano(medidas, tamano, config) {
  const medidasValidas = Array.isArray(medidas) && medidas.length === 3 &&
    medidas.every(dimension => Number.isFinite(dimension) && dimension >= 0) &&
    medidas.some(dimension => dimension > 0);
  if (!Number.isFinite(tamano) || tamano <= 0 || !medidasValidas) return null;

  const paso = Math.min(0.5, config.pasoCm / 2);
  const margen = Math.min(0.01, config.pasoCm / 100);
  let limite = Infinity;
  medidas.forEach((dimension, eje) => {
    if (dimension === 0) return;
    const maximoEje = tamano * (config.maximosObjetoCm[eje] - margen) / dimension;
    limite = Math.min(limite, maximoEje);
  });
  return Number((Math.floor(limite / paso) * paso).toFixed(8));
}
export function evaluarObjeto(objeto, config) {
  if (!objeto) return {
    motivo: 'Importa un objeto para calcular el flujo.'
  };
  if (!config) return { motivo: 'Esperando la configuración del servidor.' };
  const minimoCm = config.minimoObjetoCm;
  const maximos = config.maximosObjetoCm;
  const margenCm = Math.min(0.01, config.pasoCm / 100);
  const paso = Math.min(0.5, config.pasoCm / 2);
  const medidas = objeto.medidas;
  if (!Array.isArray(medidas) || medidas.length !== 3 || medidas.some(d => !Number.isFinite(d) || d <= 0)) {
    return {
      titulo: 'El objeto no tiene volumen utilizable',
      motivo: 'Las tres dimensiones deben ser mayores que cero. Importa una malla con volumen.'
    };
  }
  const fuera = [];
  medidas.forEach((dimension, eje) => {
    let limite;
    if (dimension < minimoCm) {
      limite = `mínimo ${numero.format(minimoCm)}`;
    } else if (dimension > maximos[eje]) {
      limite = `máximo ${numero.format(maximos[eje])}`;
    } else {
      return;
    }
    fuera.push(`${EJES[eje]}: ${numero.format(dimension)} cm (${limite} cm)`);
  });
  if (!fuera.length) return {
    motivo: ''
  };

  // Proponer una escala explícita, sin modificar el archivo ni deformar el objeto.
  // Un pequeño margen evita recomendar valores que float32 redondee fuera del límite.
  let ajuste = null;
  if (Number.isFinite(objeto.tamano) && objeto.tamano > 0) {
    const maximo = maximoTamano(medidas, objeto.tamano, config);
    for (let tamanoCandidato = paso; tamanoCandidato <= maximo; tamanoCandidato += paso) {
      const cabeEnSeccion = medidas.every((dimension, eje) => {
        const nuevaDimension = dimension * tamanoCandidato / objeto.tamano;
        return nuevaDimension >= minimoCm + margenCm && nuevaDimension <= maximos[eje] - margenCm;
      });
      const esMasCercano = ajuste === null ||
        Math.abs(tamanoCandidato - objeto.tamano) < Math.abs(ajuste - objeto.tamano);
      if (cabeEnSeccion && esMasCercano) ajuste = Number(tamanoCandidato.toFixed(8));
    }
  }
  const ampliar = ajuste !== null && ajuste > objeto.tamano;
  return {
    titulo: 'Revisa el tamaño',
    motivo: ajuste === null ? 'Con estas proporciones, no hay un tamaño compatible con el cálculo actual.' : `El objeto es demasiado ${ampliar ? 'pequeño' : 'grande'} para este cálculo.`,
    detalles: `${fuera.join('; ')}. Separación entre puntos: ${numero.format(config.pasoCm)} cm. Son límites de esta configuración; cumplirlos no garantiza la precisión del resultado.`,
    notaAjuste: ajuste === null ? '' : 'Cambiará el tamaño del objeto completo, manteniendo sus proporciones.',
    accionAjuste: ajuste === null ? '' : `${ampliar ? 'Ampliar' : 'Reducir'} a ${numero.format(ajuste)} cm`,
    ajuste
  };
}
