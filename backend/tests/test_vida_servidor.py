"""Inicio y cierre del servidor sin conectar a MySQL ni arrancar XLB."""
from contextlib import contextmanager
import os
from threading import get_ident
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch

os.environ["DATABASE_URL"] = "sqlite://"
os.environ["ENTORNO"] = "produccion"
os.environ["AUTENTICACION_MODO"] = "bloqueada"

from app.main import app


class VidaServidorTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.servidor = SimpleNamespace(state=SimpleNamespace())
        self.bloqueado = False
        self.hilo_principal = get_ident()
        self.capturador = Mock()
        self.flujo3d = Mock()

        def bloqueo():
            self.bloqueado = True
            try:
                yield
            finally:
                self.bloqueado = False

        self.enterContext(patch("app.main.propietario_controlador", contextmanager(bloqueo)))
        self.crear_capturador = self.enterContext(
            patch("app.main.CapturadorTunel", return_value=self.capturador)
        )
        self.crear_flujo = self.enterContext(
            patch("app.main.GestorFlujo3D", return_value=self.flujo3d)
        )

        def comprobar_hilo_y_bloqueo():
            self.assertTrue(self.bloqueado)
            self.assertNotEqual(get_ident(), self.hilo_principal)

        self.capturador.arrancar.side_effect = comprobar_hilo_y_bloqueo
        self.capturador.cerrar.side_effect = comprobar_hilo_y_bloqueo
        self.flujo3d.cerrar.side_effect = comprobar_hilo_y_bloqueo

    async def test_prepara_recursos_y_los_cierra_al_salir(self):
        async with app.router.lifespan_context(self.servidor):
            self.assertIs(self.servidor.state.capturador, self.capturador)
            self.assertIs(self.servidor.state.flujo3d, self.flujo3d)
            self.assertTrue(self.bloqueado)
            self.capturador.arrancar.assert_called_once_with()
            self.capturador.cerrar.assert_not_called()
        self.capturador.cerrar.assert_called_once_with()
        self.flujo3d.cerrar.assert_called_once_with()
        self.assertIsNone(self.servidor.state.capturador)
        self.assertIsNone(self.servidor.state.flujo3d)
        self.assertFalse(self.bloqueado)

    async def test_fallo_creando_aerodinamica_cierra_el_capturador_arrancado(self):
        self.crear_flujo.side_effect = RuntimeError("Fallo preparando Aerodinamica")
        with self.assertRaisesRegex(RuntimeError, "Fallo preparando Aerodinamica"):
            async with app.router.lifespan_context(self.servidor):
                self.fail("El servidor no debe aceptar peticiones si falla el inicio")
        self.capturador.arrancar.assert_called_once_with()
        self.capturador.cerrar.assert_called_once_with()
        self.flujo3d.cerrar.assert_not_called()
        self.assertIsNone(self.servidor.state.capturador)
        self.assertFalse(self.bloqueado)

    async def test_fallo_arrancando_capturador_intenta_cerrarlo(self):
        self.capturador.arrancar.side_effect = RuntimeError("Fallo de arranque")
        with self.assertRaisesRegex(RuntimeError, "Fallo de arranque"):
            async with app.router.lifespan_context(self.servidor):
                self.fail("El servidor no debe arrancar")
        self.capturador.cerrar.assert_called_once_with()
        self.crear_flujo.assert_not_called()
        self.assertFalse(self.bloqueado)

    async def test_fallo_construyendo_capturador_no_accede_a_recursos_inexistentes(self):
        self.crear_capturador.side_effect = RuntimeError("Fallo del constructor")
        with self.assertRaisesRegex(RuntimeError, "Fallo del constructor"):
            async with app.router.lifespan_context(self.servidor):
                self.fail("El servidor no debe arrancar")
        self.capturador.cerrar.assert_not_called()
        self.crear_flujo.assert_not_called()
        self.assertFalse(self.bloqueado)

    async def test_fallo_cerrando_aerodinamica_no_impide_cerrar_capturador(self):
        self.flujo3d.cerrar.side_effect = RuntimeError("Fallo cerrando Aerodinamica")
        with self.assertRaisesRegex(RuntimeError, "Fallo cerrando Aerodinamica"):
            async with app.router.lifespan_context(self.servidor):
                pass
        self.capturador.cerrar.assert_called_once_with()
        self.assertIsNone(self.servidor.state.capturador)

    async def test_fallo_cerrando_capturador_se_propaga_y_conserva_referencia(self):
        self.capturador.cerrar.side_effect = RuntimeError("Fallo cerrando capturador")
        with self.assertRaisesRegex(RuntimeError, "Fallo cerrando capturador"):
            async with app.router.lifespan_context(self.servidor):
                pass
        self.flujo3d.cerrar.assert_called_once_with()
        self.assertIs(self.servidor.state.capturador, self.capturador)

    async def test_error_durante_la_vida_del_servidor_cierra_ambos_recursos(self):
        with self.assertRaisesRegex(RuntimeError, "Error durante el servicio"):
            async with app.router.lifespan_context(self.servidor):
                raise RuntimeError("Error durante el servicio")
        self.flujo3d.cerrar.assert_called_once_with()
        self.capturador.cerrar.assert_called_once_with()
        self.assertFalse(self.bloqueado)
