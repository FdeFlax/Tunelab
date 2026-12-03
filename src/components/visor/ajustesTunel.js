// Ajustes del dibujo GLB: no representan dimensiones físicas del túnel.
export const VISUAL = {
  "visor": {
    "posicionCamaraInicial": [5.8, 1.9, 8.2],
    "objetivoCamaraInicial": [0, 0.2, 0],
    "campoVision": 34,
    "distanciaMinima": 4.5,
    "distanciaMaxima": 11,
    "anguloPolarMinimo": 0.85,
    "anguloPolarMaximo": 1.6,
    "velocidadRotacion": 0.85,
    "factorFrenado": 0.08,
    "rotacionModeloY": -0.35,
    "escalaModelo": 1.15,
    "desplazamientoModelo": [0, -0.55, 0]
  },
  "dashboard": {
    "escalaModelo": 1.28
  },
  "inspeccion": {
    "posicionCamaraInicial": [6, 1.8, 8.75],
    "objetivoCamaraInicial": [0.65, 0.2, 0],
    "campoVision": 42,
    "distanciaMinima": 6.2,
    "distanciaMaxima": 16.5,
    "anguloPolarMinimo": 0.58,
    "anguloPolarMaximo": 1.95,
    "factorFrenado": 0.1,
    "escalaModelo": 1.76,
    "rotacionModeloY": 0.4353981633974483
  },
  "puntosInspeccion": {
    "embocadura": {
      "posicion": [-2.1, 0.7, 0],
      "vista": {
        "camara": [-3.26, 0.73, 14.09],
        "objetivo": [-0.98, 0, 2.14]
      }
    },
    "camara-estabilizacion": {
      "posicion": [-1.42, 0.5, 0],
      "vista": {
        "camara": [2.2, 0.99, 9],
        "objetivo": [-0.6, 0, 1.31]
      }
    },
    "contraccion": {
      "posicion": [-1.25, 0.9, 0.04],
      "vista": {
        "camara": [4.64, 1.04, 8],
        "objetivo": [-0.33, 0, 0.45]
      }
    },
    "seccion-ensayo": {
      "posicion": [-0.08, 0.5, -0.02],
      "vista": {
        "camara": [5.37, 0.99, 7.13],
        "objetivo": [0.57, 0, -0.59]
      }
    },
    "difusor-adaptador": {
      "posicion": [1.08, 0.58, 0],
      "vista": {
        "camara": [5.92, 2.37, 6.38],
        "objetivo": [0.78, -0.15, -1.17]
      }
    },
    "brida-conexion": {
      "posicion": [1.78, 0.62, -0.08],
      "vista": {
        "camara": [6.04, 1.49, 7.19],
        "objetivo": [1.17, 0, -1.34]
      }
    },
    "turbomaquina": {
      "posicion": [2.18, 0.52, 0.02],
      "vista": {
        "camara": [8.51, 0.99, -0.04],
        "objetivo": [2.14, 0, -0.98]
      }
    }
  }
};

export const VISTAS_TUNEL = {
  visor: VISUAL.visor,
  dashboard: { ...VISUAL.visor, ...VISUAL.dashboard },
  inspeccion: { ...VISUAL.visor, ...VISUAL.inspeccion },
};
