import { BufferAttribute, BufferGeometry, LoadingManager, Matrix4, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export const LIMITES_GLB = {
  bytesEntrada: 20 * 1024 * 1024,
  triangulos: 200000,
  vertices: 600000,
};

function entero(valor, minimo, maximo) {
  return Number.isSafeInteger(valor) && valor >= minimo && valor <= maximo;
}

function comprobarGLB(buffer) {
  const archivoValido = buffer instanceof ArrayBuffer && buffer.byteLength >= 28 && buffer.byteLength <= LIMITES_GLB.bytesEntrada;
  if (!archivoValido) {
    throw new Error('Selecciona un GLB completo de hasta 20 MB.');
  }
  const vista = new DataView(buffer);
  const cabeceraValida = vista.getUint32(0, true) === 0x46546c67 && vista.getUint32(4, true) === 2 &&
    vista.getUint32(8, true) === buffer.byteLength;
  if (!cabeceraValida) {
    throw new Error('El archivo no es un GLB 2.0 completo.');
  }
  const bytesJson = vista.getUint32(12, true);
  const inicioBin = 20 + bytesJson;
  const descripcionValida = vista.getUint32(16, true) === 0x4e4f534a && bytesJson <= 2 * 1024 * 1024 &&
    bytesJson % 4 === 0 && inicioBin + 8 <= buffer.byteLength;
  if (!descripcionValida) {
    throw new Error('La descripción del GLB es inválida o demasiado grande.');
  }
  const bytesBin = vista.getUint32(inicioBin, true);
  const bloqueValido = vista.getUint32(inicioBin + 4, true) === 0x004e4942 && bytesBin % 4 === 0 &&
    inicioBin + 8 + bytesBin === buffer.byteLength;
  if (!bloqueValido) {
    throw new Error('Exporta un GLB con un único bloque binario.');
  }
  return bytesBin;
}

function prepararDescripcion(json, bytesBin) {
  const estructuraSimple = ['scenes', 'nodes', 'meshes', 'buffers'].every(propiedad =>
    Array.isArray(json[propiedad]) && json[propiedad].length === 1);
  const datosPresentes = Array.isArray(json.accessors) && Array.isArray(json.bufferViews);
  if (!estructuraSimple || !datosPresentes) {
    throw new Error('Exporta una sola escena y un único objeto de malla con su geometría incluida.');
  }
  const escena = json.scenes[0];
  const nodo = json.nodes[0];
  const malla = json.meshes[0];
  const escenaSimple = (json.scene ?? 0) === 0 && Array.isArray(escena?.nodes) &&
    escena.nodes.length === 1 && escena.nodes[0] === 0;
  const nodoSimple = nodo?.mesh === 0 && nodo.children === undefined && nodo.skin === undefined && !nodo.extensions;
  const mallaSimple = Array.isArray(malla?.primitives) && malla.primitives.length === 1;
  if (!escenaSimple || !nodoSimple || !mallaSimple) {
    throw new Error('Se necesita una malla sin jerarquías ni esqueletos, con un único grupo de triángulos.');
  }
  const matrizAplicada = nodo.matrix === undefined || new Matrix4().fromArray(nodo.matrix).equals(new Matrix4());
  if (!matrizAplicada) {
    throw new Error('Aplica las transformaciones en Blender antes de exportar.');
  }
  const buffer = json.buffers[0];
  const bufferIncluido = buffer?.uri === undefined && entero(buffer?.byteLength, 1, bytesBin);
  const superficie = malla.primitives[0];
  const triangulosSimples = superficie && (superficie.mode ?? 4) === 4 && !superficie.targets && !superficie.extensions;
  if (!bufferIncluido || !triangulosSimples) {
    throw new Error('Exporta triángulos estáticos sin compresión y con los datos incluidos en el GLB.');
  }

  // Solo se revisan las posiciones y los índices que realmente se cargarán.
  for (const [indice, tipo] of [[superficie.attributes?.POSITION, 'VEC3'], [superficie.indices, 'SCALAR']]) {
    if (indice === undefined && tipo === 'SCALAR') continue;
    const accesor = json.accessors[indice];
    const vista = json.bufferViews[accesor?.bufferView];
    const referenciasValidas = entero(indice, 0, json.accessors.length - 1) &&
      entero(accesor?.bufferView, 0, json.bufferViews.length - 1) && Boolean(vista);
    if (!referenciasValidas) {
      throw new Error('La malla hace referencia a datos que no existen.');
    }
    const cantidadValida = entero(accesor.count, 1, LIMITES_GLB.vertices);
    const formatoSimple = accesor.type === tipo && vista.buffer === 0 && vista.byteStride === undefined &&
      !vista.extensions && !accesor.sparse && !accesor.normalized && !accesor.extensions;
    if (!cantidadValida || !formatoSimple) {
      throw new Error('La geometría supera los límites o utiliza un formato no admitido.');
    }
    const inicioVista = vista.byteOffset ?? 0;
    const vistaDentroDelBuffer = entero(inicioVista, 0, buffer.byteLength) &&
      entero(vista.byteLength, 1, buffer.byteLength - inicioVista);
    const desplazamientoValido = entero(accesor.byteOffset ?? 0, 0, vista.byteLength);
    if (!vistaDentroDelBuffer || !desplazamientoValido) {
      throw new Error('Los datos geométricos están fuera de su bloque binario.');
    }
  }
  // Materiales, texturas, animaciones y atributos no usados se descartan antes de cargar.
  const descripcion = {
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, translation: nodo.translation, rotation: nodo.rotation, scale: nodo.scale }],
    meshes: [{ primitives: [{ attributes: { POSITION: superficie.attributes.POSITION }, indices: superficie.indices, mode: 4 }] }],
    buffers: [{ byteLength: buffer.byteLength }], bufferViews: json.bufferViews, accessors: json.accessors,
  };
  for (const propiedad of Object.keys(json)) delete json[propiedad];
  Object.assign(json, descripcion);
}

export async function importarGLB(buffer) {
  const bytesBin = comprobarGLB(buffer);
  const gestor = new LoadingManager();
  gestor.setURLModifier(() => { throw new Error('No se permiten recursos externos.'); });
  const cargador = new GLTFLoader(gestor);
  let resultado;
  let geometria;
  cargador.register(lector => {
    prepararDescripcion(lector.json, bytesBin);
    return { name: 'TunelabGeometria' };
  });
  try {
    resultado = await cargador.parseAsync(buffer, '');
    const malla = resultado.scene.children[0];
    if (!malla?.isMesh) {
      throw new Error('El archivo no contiene una malla válida.');
    }
    malla.updateMatrix();
    const transformacionesAplicadas = malla.matrix.equals(new Matrix4());
    if (!transformacionesAplicadas) {
      throw new Error('Aplica la posición, rotación y escala en Blender antes de exportar el GLB.');
    }
    const posiciones = malla.geometry.getAttribute('position');
    const indices = malla.geometry.index;
    const coordenadasValidas = posiciones?.array instanceof Float32Array && posiciones.array.every(Number.isFinite);
    const total = indices ? indices.count : posiciones?.count;
    const triangulosValidos = total % 3 === 0 && total / 3 <= LIMITES_GLB.triangulos;
    if (!coordenadasValidas || !triangulosValidos) {
      throw new Error('La malla debe tener coordenadas Float32 válidas y hasta 200.000 triángulos completos.');
    }
    if (indices) {
      const indicesEnteros = indices.array instanceof Uint8Array || indices.array instanceof Uint16Array || indices.array instanceof Uint32Array;
      const indicesValidos = indicesEnteros && indices.array.every(indice => indice < posiciones.count);
      if (!indicesValidos) {
        throw new Error('La malla contiene índices inválidos.');
      }
      geometria = malla.geometry.toNonIndexed();
    } else {
      geometria = malla.geometry.clone();
    }
    geometria.computeBoundingBox();
    const dimensiones = geometria.boundingBox.getSize(new Vector3()).toArray();
    const ladoMayor = Math.max(...dimensiones);
    const tamanoUtilizable = ladoMayor > 1e-12 && ladoMayor <= 1e12;
    if (!tamanoUtilizable) {
      throw new Error('El objeto no tiene un tamaño utilizable.');
    }
    geometria.center();
    geometria.scale(1 / ladoMayor, 1 / ladoMayor, 1 / ladoMayor);
    return { positions: geometria.getAttribute('position').array };
  } finally {
    geometria?.dispose();
    resultado?.scene.traverse(nodo => {
      nodo.geometry?.dispose();
      if (Array.isArray(nodo.material)) nodo.material.forEach(material => material.dispose());
      else nodo.material?.dispose();
    });
  }
}

export function geometriaAjustada(posiciones, tamanoCm) {
  const tamanoValido = Number.isFinite(tamanoCm) && tamanoCm > 0;
  if (!tamanoValido) {
    throw new Error('El tamaño debe ser mayor que cero.');
  }
  const geometria = new BufferGeometry();
  geometria.setAttribute('position', new BufferAttribute(posiciones.slice(), 3));
  geometria.scale(tamanoCm, tamanoCm, tamanoCm);
  geometria.center();
  geometria.computeBoundingBox();
  geometria.computeVertexNormals();
  return { geometry: geometria, dimensions: geometria.boundingBox.getSize(new Vector3()).toArray() };
}

export function maximoTamano(medidas, tamano, config) {
  const medidasValidas = Array.isArray(medidas) && medidas.length === 3 &&
    medidas.every(dimension => Number.isFinite(dimension) && dimension >= 0) &&
    medidas.some(dimension => dimension > 0);
  if (!Number.isFinite(tamano) || tamano <= 0 || !medidasValidas) return null;
  const paso = Math.min(0.5, config.pasoCm / 2);
  const margen = Math.min(0.01, config.pasoCm / 100);
  let limite = Infinity;
  for (let eje = 0; eje < 3; eje++) {
    if (medidas[eje] === 0) continue;
    const maximoEje = tamano * (config.maximosObjetoCm[eje] - margen) / medidas[eje];
    limite = Math.min(limite, maximoEje);
  }
  return Number((Math.floor(limite / paso) * paso).toFixed(8));
}

const numero = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 2 });
const EJES = ['longitud', 'altura', 'ancho'];

export function evaluarObjeto(objeto, config) {
  if (!objeto) return { motivo: 'Importa un objeto para calcular el flujo.' };
  if (!config) return { motivo: 'Esperando la configuración del servidor.' };
  const medidas = objeto.medidas;
  if (!Array.isArray(medidas) || medidas.length !== 3 || medidas.some(d => !Number.isFinite(d) || d <= 0)) {
    return { titulo: 'El objeto no tiene volumen utilizable', motivo: 'Las tres dimensiones deben ser mayores que cero.' };
  }
  const detalles = [];
  for (let eje = 0; eje < 3; eje++) {
    const minimo = config.minimoObjetoCm;
    const maximo = config.maximosObjetoCm[eje];
    if (medidas[eje] < minimo || medidas[eje] > maximo) {
      detalles.push(`${EJES[eje]}: ${numero.format(medidas[eje])} cm; permitido: ${numero.format(minimo)}–${numero.format(maximo)} cm`);
    }
  }
  if (!detalles.length) return { motivo: '' };
  return {
    titulo: 'Revisa el tamaño',
    motivo: 'Ajusta el tamaño del objeto para que sus tres dimensiones estén dentro de los límites.',
    detalles: detalles.join('; '),
  };
}
