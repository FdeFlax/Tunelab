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
  const view = new DataView(buffer);
  exigir(view.getUint32(0, true) === 0x46546c67 && view.getUint32(4, true) === 2, 'Selecciona un archivo GLB versión 2. No se admiten GLTF ni archivos renombrados.');
  exigir(view.getUint32(8, true) === buffer.byteLength, 'El GLB está incompleto o tiene una longitud incorrecta.');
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
  const view = new DataView(buffer), jsonBytes = view.getUint32(12, true);
  exigir(view.getUint32(16, true) === 0x4e4f534a && jsonBytes <= 2 * 1024 * 1024 && jsonBytes % 4 === 0,
    'La descripción del GLB es demasiado grande o inválida.');
  const cabeceraBin = 20 + jsonBytes;
  exigir(cabeceraBin + 8 <= buffer.byteLength, 'Falta la geometría binaria del GLB.');
  const bytesBin = view.getUint32(cabeceraBin, true);
  exigir(view.getUint32(cabeceraBin + 4, true) === 0x004e4942 && bytesBin % 4 === 0 && cabeceraBin + 8 + bytesBin === buffer.byteLength,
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
  const nodes = json.nodes || [], meshes = json.meshes || [];
  exigir(nodes.length > 0 && nodes.length <= LIMITES_GLB.nodos && meshes.length <= 128,
    'El archivo tiene demasiadas piezas. Exporta solo el objeto que quieras estudiar.');
  const scene = json.scenes?.[json.scene ?? 0];
  exigir(scene && Array.isArray(scene.nodes) && scene.nodes.length > 0, 'El GLB no tiene una escena visible.');
  const usados = new Set();
  let bytesGeometria = 0;
  function comprobarAccesor(index, posicion) {
    const a = json.accessors?.[index], vista = json.bufferViews?.[a?.bufferView];
    exigir(entero(index, 0, (json.accessors?.length || 0) - 1) && a && vista && !a.sparse,
      'La geometría tiene datos incompletos o dispersos. Exporta una malla estándar.');
    const bytes = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 }[a.componentType];
    exigir(bytes && a.type === (posicion ? 'VEC3' : 'SCALAR') && entero(a.count, 1, LIMITES_GLB.vertices),
      'La geometría tiene un tamaño o formato no admitido.');
    exigir(posicion || [5121, 5123, 5125].includes(a.componentType) && !a.normalized, 'Índices de triángulos inválidos.');
    // GLTFLoader decodifica los datos; estos límites evitan rangos falsos y reservas excesivas.
    const inicio = vista.byteOffset ?? 0, local = a.byteOffset ?? 0;
    const elemento = bytes * (posicion ? 3 : 1), salto = vista.byteStride ?? elemento;
    exigir(vista.buffer === 0 && !vista.extensions && entero(inicio, 0, bytesBuffer) && entero(vista.byteLength, 1, bytesBuffer - inicio),
      'Los datos de la malla exceden el archivo.');
    exigir(entero(local, 0, vista.byteLength) && entero(salto, elemento, 252) && salto % bytes === 0 && (inicio + local) % bytes === 0
      && local + (a.count - 1) * salto + elemento <= vista.byteLength, 'Los datos de la malla exceden el archivo.');
    // Three necesita el último intervalo completo aunque glTF omita su relleno final.
    const longitud = Math.floor(local / salto) * salto + a.count * salto;
    if (salto !== elemento && longitud > vista.byteLength) {
      rellenos.set(a.bufferView, Math.max(rellenos.get(a.bufferView) || 0, longitud));
    }
    for (const key of ['min', 'max']) {
      if (!posicion || !Array.isArray(a[key]) || a[key].length !== 3 || !a[key].every(Number.isFinite)) delete a[key];
    }
    if (!usados.has(index)) bytesGeometria += a.count * (posicion ? 12 : 4);
    usados.add(index);
    exigir(bytesGeometria <= LIMITES_GLB.bytes, 'La geometría preparada supera 20 MB. Simplifica la malla antes de importarla.');
    return a.count;
  }
  const counts = meshes.map(mesh => {
    exigir(Array.isArray(mesh.primitives) && mesh.primitives.length <= 128, 'La malla no tiene superficies válidas.');
    let cantidad = 0;
    mesh.primitives = mesh.primitives.map(p => {
      exigir((p.mode ?? 4) === 4 && !p.targets && !p.extensions, 'Exporta superficies trianguladas, estáticas y sin compresión.');
      const vertices = comprobarAccesor(p.attributes?.POSITION, true);
      const total = p.indices === undefined ? vertices : comprobarAccesor(p.indices, false);
      exigir(total % 3 === 0, 'Hay un triángulo incompleto en la malla.');
      cantidad += total / 3;
      return { attributes: { POSITION: p.attributes.POSITION }, indices: p.indices, mode: 4 };
    });
    return cantidad;
  });
  const cleanNodes = nodes.map(node => {
    exigir(node.skin === undefined && !node.extensions, 'Exporta los nodos como mallas estáticas sin extensiones.');
    exigir(!node.matrix || node.translation === undefined && node.rotation === undefined && node.scale === undefined,
      'El nodo mezcla dos formatos de transformación.');
    if (node.mesh !== undefined) exigir(entero(node.mesh, 0, meshes.length - 1), 'Referencia a una pieza inexistente.');
    if (node.children !== undefined) exigir(Array.isArray(node.children), 'Jerarquía de piezas inválida.');
    for (const [key, size] of [['matrix', 16], ['translation', 3], ['rotation', 4], ['scale', 3]]) {
      if (node[key] !== undefined) exigir(Array.isArray(node[key]) && node[key].length === size && node[key].every(v => Number.isFinite(v) && Math.abs(v) <= 1e12),
        'Transformación del objeto inválida.');
    }
    if (node.rotation) exigir(Math.abs(Math.hypot(...node.rotation) - 1) < 0.001, 'La rotación de una pieza no es válida.');
    if (node.matrix) exigir(node.matrix[3] === 0 && node.matrix[7] === 0 && node.matrix[11] === 0 && node.matrix[15] === 1,
      'La matriz de una pieza no es una transformación afín.');
    return Object.fromEntries(['mesh', 'children', 'matrix', 'translation', 'rotation', 'scale'].filter(k => node[k] !== undefined).map(k => [k, node[k]]));
  });
  let triangles = 0, pieces = 0;
  const seen = new Set();
  function visitar(id, depth) {
    exigir(entero(id, 0, nodes.length - 1) && !seen.has(id) && depth < 64, 'La jerarquía contiene ciclos o piezas repetidas.');
    seen.add(id);
    if (nodes[id].mesh !== undefined) { triangles += counts[nodes[id].mesh]; pieces++; }
    exigir(triangles <= LIMITES_GLB.triangulos, 'El modelo supera 200.000 triángulos. Simplifica la malla antes de importarla.');
    for (const child of nodes[id].children || []) visitar(child, depth + 1);
  }
  scene.nodes.forEach(id => visitar(id, 0));
  exigir(triangles > 0, 'La escena no contiene superficies trianguladas.');
  const datos = { pieces, triangles, animationsIgnored: Boolean(json.animations?.length) };
  const geometria = { asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: scene.nodes }],
    nodes: cleanNodes, meshes: meshes.map(mesh => ({ primitives: mesh.primitives })),
    buffers: [{ byteLength: bytesBuffer }], bufferViews: json.bufferViews, accessors: json.accessors,
    extensionsUsed: extensiones.has('KHR_mesh_quantization') ? ['KHR_mesh_quantization'] : [] };
  for (const key of Object.keys(json)) delete json[key];
  Object.assign(json, geometria);
  return datos;
}

export async function importarGLB(buffer) {
  const bytesBin = comprobarBloques(buffer);
  const manager = new LoadingManager();
  manager.setURLModifier(() => { throw new Error('El modelo intenta cargar un recurso externo.'); });
  let datos, result;
  const loader = new CargadorGLB(manager);
  loader.register(parser => {
    const rellenos = new Map();
    datos = filtrarGeometria(parser.json, bytesBin, rellenos);
    return {
      name: 'TunelabGeometria',
      loadBufferView(index) {
        if (!rellenos.has(index)) return null; // Los bloques normales los carga Three.
        const vista = parser.json.bufferViews[index];
        return parser.getDependency('buffer', 0).then(buffer => {
          const bytes = new Uint8Array(rellenos.get(index));
          bytes.set(new Uint8Array(buffer, vista.byteOffset || 0, vista.byteLength));
          return bytes.buffer; // Solo añade ceros de relleno; no cambia ningún vértice.
        });
      }
    };
  });
  try {
    result = await loader.parseAsync(buffer, '');
    result.scene.updateMatrixWorld(true);
    const positions = new Float32Array(datos.triangles * 9), v = new Vector3();
    let offset = 0;
    result.scene.traverse(node => {
      if (!node.isMesh) return;
      const pos = node.geometry.getAttribute('position'), indices = node.geometry.index;
      const total = indices ? indices.count : pos.count, determinante = node.matrixWorld.determinant();
      exigir(Math.abs(determinante) >= 1e-20, 'Una pieza tiene escala cero o una transformación singular.');
      for (let i = 0; i < total; i++) {
        // Una reflexión cambia el orden de las caras: intercambiamos sus dos últimos vértices.
        const esquina = i % 3, slot = determinante < 0 && esquina ? i + (esquina === 1 ? 1 : -1) : i;
        const index = indices ? indices.getX(slot) : slot;
        exigir(Number.isInteger(index) && index >= 0 && index < pos.count, 'El modelo contiene un índice de vértice inválido.');
        v.fromBufferAttribute(pos, index).applyMatrix4(node.matrixWorld).toArray(positions, offset);
        offset += 3;
      }
    });
    exigir(positions.every(Number.isFinite), 'El modelo tiene coordenadas no válidas.');
    const box = new Box3().setFromBufferAttribute(new BufferAttribute(positions, 3));
    const dimensions = box.getSize(new Vector3()).toArray(), center = box.getCenter(new Vector3());
    const longest = Math.max(...dimensions);
    exigir(longest > 1e-12 && longest <= 1e12, 'El objeto no tiene un tamaño utilizable.');
    for (let i = 0; i < positions.length; i += 3) {
      positions[i] = (positions[i] - center.x) / longest;
      positions[i + 1] = (positions[i + 1] - center.y) / longest;
      positions[i + 2] = (positions[i + 2] - center.z) / longest;
    }
    // Trimesh revisará cierre, orientación y caras en el servidor antes del cálculo.
    return { positions, dimensions, ...datos };
  } finally {
    result?.scene.traverse(node => {
      node.geometry?.dispose();
      if (Array.isArray(node.material)) node.material.forEach(m => m.dispose());
      else node.material?.dispose();
    });
  }
}

export function geometriaAjustada(positions, sizeCm, angles) {
  if (!Number.isFinite(sizeCm) || sizeCm <= 0 || angles.length !== 3 || angles.some(v => !Number.isFinite(v) || Math.abs(v) > 180)) throw new Error('Tamaño u orientación fuera del intervalo permitido.');
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions.slice(), 3));
  const rotation = new Matrix4().makeRotationFromEuler(new Euler(...angles.map(v => v * Math.PI / 180), 'XYZ'));
  geometry.applyMatrix4(rotation).scale(sizeCm, sizeCm, sizeCm);
  geometry.computeBoundingBox();
  const center = geometry.boundingBox.getCenter(new Vector3());
  geometry.translate(-center.x, -center.y, -center.z);
  geometry.computeBoundingBox();
  geometry.computeVertexNormals();
  const dimensions = geometry.boundingBox.getSize(new Vector3()).toArray();
  return {
    geometry,
    dimensions
  };
}

const numero = new Intl.NumberFormat('es-ES', {
  maximumFractionDigits: 2
});
const EJES = ['longitud', 'altura', 'ancho'];
export function maximoTamano(medidas, tamano, config) {
  if (!Number.isFinite(tamano) || tamano <= 0 || !Array.isArray(medidas) || medidas.length !== 3 || medidas.some(d => !Number.isFinite(d) || d < 0) || !medidas.some(d => d > 0)) return null;
  const paso = Math.min(0.5, config.pasoCm / 2), margen = Math.min(0.01, config.pasoCm / 100);
  const limite = Math.min(...medidas.map((d, i) => d === 0 ? Infinity : tamano * (config.maximosObjetoCm[i] - margen) / d));
  return Number((Math.floor(limite / paso) * paso).toFixed(8));
}
export function evaluarObjeto(objeto, config) {
  if (!objeto) return {
    motivo: 'Importa un objeto para calcular el flujo.'
  };
  if (!config) return { motivo: 'Esperando la configuración del servidor.' };
  const MINIMO_CM = config.minimoObjetoCm, maximos = config.maximosObjetoCm;
  const MARGEN_CM = Math.min(0.01, config.pasoCm / 100), paso = Math.min(0.5, config.pasoCm / 2);
  const medidas = objeto.medidas;
  if (!Array.isArray(medidas) || medidas.length !== 3 || medidas.some(d => !Number.isFinite(d) || d <= 0)) {
    return {
      titulo: 'El objeto no tiene volumen utilizable',
      motivo: 'Las tres dimensiones deben ser mayores que cero. Importa una malla con volumen.'
    };
  }
  const fuera = medidas.flatMap((d, i) => d < MINIMO_CM || d > maximos[i] ? [`${EJES[i]}: ${numero.format(d)} cm (${d < MINIMO_CM ? `mínimo ${numero.format(MINIMO_CM)}` : `máximo ${numero.format(maximos[i])}`} cm)`] : []);
  if (!fuera.length) return {
    motivo: ''
  };

  // Proponer una escala explícita, sin modificar el archivo ni deformar el objeto.
  // Un pequeño margen evita recomendar valores que float32 redondee fuera del límite.
  let ajuste = null;
  if (Number.isFinite(objeto.tamano) && objeto.tamano > 0) {
    const maximo = maximoTamano(medidas, objeto.tamano, config);
    for (let size = paso; size <= maximo; size += paso) {
      if (medidas.every((d, i) => d * size / objeto.tamano >= MINIMO_CM + MARGEN_CM && d * size / objeto.tamano <= maximos[i] - MARGEN_CM) && (ajuste === null || Math.abs(size - objeto.tamano) < Math.abs(ajuste - objeto.tamano))) ajuste = Number(size.toFixed(8));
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
