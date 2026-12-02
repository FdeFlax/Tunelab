"""Validación con Trimesh: ejecutar con el entorno de Aerodinámica, sin GPU ni MySQL."""
import importlib.util
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

import numpy as np
import trimesh

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "scripts"), str(ROOT / "backend")]
from flujo3d_geometria import preparar_solido

spec = importlib.util.spec_from_file_location("calculo", ROOT / "scripts/calcular-flujo3d.py")
calculo = importlib.util.module_from_spec(spec)
spec.loader.exec_module(calculo)


class GeometriaTests(unittest.TestCase):
    def setUp(self):
        self.triangulos = trimesh.creation.box(extents=[10, 8, 6]).triangles.copy()

    def datos(self, triangulos):
        return np.asarray(triangulos, dtype="<f4").tobytes()

    def test_solido_cerrado_se_voxeliza_sin_cambiar_el_original(self):
        datos = self.datos(self.triangulos)
        puntos, informe = preparar_solido(datos)
        self.assertGreater(len(puntos), 0)
        self.assertEqual(informe['triangulos'], 12)
        self.assertEqual(informe['piezas'], 1)
        self.assertEqual(datos, self.datos(self.triangulos))

    def test_rechaza_los_defectos_que_antes_revisaba_el_navegador(self):
        invertida = self.triangulos.copy()
        invertida[0] = invertida[0, ::-1]
        casos = {
            'abierta': self.triangulos[1:],
            'duplicada': np.concatenate([self.triangulos, self.triangulos[:1]]),
            'degenerada': np.concatenate([self.triangulos, np.zeros((1, 3, 3))]),
            'orientacion_incoherente': invertida,
            'caras_hacia_dentro': self.triangulos[:, ::-1],
        }
        for nombre, triangulos in casos.items():
            with self.subTest(nombre=nombre), self.assertRaises(ValueError):
                preparar_solido(self.datos(triangulos))

    def test_una_malla_abierta_no_llega_a_iniciar_xlb(self):
        with tempfile.TemporaryDirectory() as carpeta:
            entrada, salida = Path(carpeta) / 'entrada.bin', Path(carpeta) / 'salida.json'
            entrada.write_bytes(self.datos(self.triangulos[1:]))
            with patch.object(calculo, 'preparar_entorno', return_value=Path(carpeta)), \
                    patch.object(calculo, 'preparar_simulacion') as iniciar_xlb, \
                    patch.object(calculo, 'evento'):
                with self.assertRaisesRegex(ValueError, 'bordes abiertos'):
                    calculo.calcular(entrada, salida)
                iniciar_xlb.assert_not_called()
                self.assertFalse(salida.exists())


if __name__ == '__main__':
    unittest.main()
