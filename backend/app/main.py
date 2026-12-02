from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi import Request
from fastapi.responses import JSONResponse
from contextlib import asynccontextmanager
from starlette.concurrency import run_in_threadpool

from app.rutas import router
from app.configuracion import configuracion
from app.base_datos import SesionLocal
from app.control_tunel import controlador_tunel
from app.capturas import CapturadorTunel
from app.bloqueo_proceso import propietario_controlador
from app.diagnostico import comprobar_servidor
from pathlib import Path
from app.flujo3d_trabajos import GestorFlujo3D
from app.rutas_flujo3d import router as router_flujo3d


def iniciar_backend(app):
    app.state.capturador = None
    app.state.flujo3d = None

    # Guardamos el capturador antes de arrancarlo para poder cerrarlo si falla el inicio.
    app.state.capturador = CapturadorTunel(controlador_tunel, SesionLocal)
    app.state.capturador.arrancar()
    app.state.flujo3d = GestorFlujo3D(Path(__file__).resolve().parents[2])


def cerrar_backend(app):
    flujo3d = getattr(app.state, "flujo3d", None)
    capturador = getattr(app.state, "capturador", None)

    try:
        if flujo3d is not None:
            flujo3d.cerrar()
            app.state.flujo3d = None
    finally:
        # El capturador debe cerrarse aunque falle el cierre de Aerodinamica.
        if capturador is not None:
            capturador.cerrar()
            app.state.capturador = None


async def vida_servidor(app):
    with propietario_controlador():
        try:
            await run_in_threadpool(iniciar_backend, app)
            yield
        finally:
            await run_in_threadpool(cerrar_backend, app)


app = FastAPI(
    title=configuracion.app_nombre,
    lifespan=asynccontextmanager(vida_servidor),
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=configuracion.cors_origins_lista,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(router, prefix="/api")
app.include_router(router_flujo3d, prefix="/api")


def listo(request: Request):
    resultado = comprobar_servidor(configuracion, getattr(request.app.state, "capturador", None))
    return JSONResponse(resultado, status_code=200 if resultado["estado"] == "listo" else 503,
                        headers={"Cache-Control": "no-store"})


app.add_api_route("/api/listo", listo, methods=["GET"], include_in_schema=False)


def raiz():
    return {"estado": "ok", "servicio": configuracion.app_nombre}


app.add_api_route("/", raiz, methods=["GET"])
