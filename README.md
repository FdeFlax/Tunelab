# Tunelab

Aplicación web desarrollada como TFG para el túnel de viento de la Universidad de Alicante. Permite preparar ensayos, registrar mediciones simuladas, consultar resultados y explorar un modelo 3D del equipo. Incluye un módulo de Aerodinámica con XLB para calcular mapas de velocidad alrededor de objetos GLB.

Utiliza React y Vite en el frontend, FastAPI en el backend y MySQL para guardar los datos.

## Funciones principales

- Crear y editar ensayos; registrar mediciones con una consigna y una duración.
- Consultar gráficas y muestras; exportar mediciones en JSON o agrupadas en ZIP y abrir un informe JSON cada vez.
- Inspeccionar el modelo 3D del túnel y sus puntos de interés.
- Importar un GLB, ajustar su tamaño y la consigna, y consultar tres cortes del flujo calculado.
- Supervisar ensayos y ocupación del simulador desde la vista docente.

Los informes muestran las muestras y estadísticas de la medición completa. Si las muestras registran varias consignas, el informe lo indica. Los intervalos sin datos siguen apareciendo separados en las gráficas. La importación admite únicamente el formato `tunelab.medicion` versión `1.3`, con el identificador del ensayo y sus muestras originales; no se convierten archivos de versiones anteriores. Se conservan el estado y las fechas de la medición, sin un historial de mensajes de actividad en MySQL ni en los JSON exportados.

En Registro, «Abrir informe» permite consultar un JSON descargado sin necesitar conexión con MySQL. Abrir otro archivo sustituye al anterior y «Cerrar informe» devuelve a los registros del servidor. El informe importado no se guarda en MySQL ni se conserva al salir de Registro o recargar la página. Los ZIP se extraen para abrir sus mediciones JSON individualmente.

## Instalación y arranque

El arranque local está preparado para Windows. Requiere Node.js compatible con Vite (`^20.19.0` o `>=22.12.0`), Python 3.13 y MySQL con una base de datos configurada. Aerodinámica necesita además su entorno Python y una GPU NVIDIA compatible en el equipo que ejecuta el cálculo.

Sigue la [guía de instalación y configuración](docs/ARRANQUE_LOCAL.md), que incluye la preparación opcional de XLB. Una vez instalado:

```powershell
npm start
```

MySQL debe estar iniciado por separado antes de ejecutar el comando. También puedes abrir `iniciar-tunelab.cmd`: el lanzador exige los puertos 8010 y 5173 libres, comprueba la conexión, aplica las migraciones, inicia la API y Vite y abre <http://127.0.0.1:5173/>. Si ya están ejecutándose, abre esa dirección directamente: no se reutilizan servidores desde el lanzador. Si falla el arranque, se cierran solo los procesos creados por ese intento. `npm run diagnostico` consulta los servicios sin arrancarlos. Los registros se guardan en `logs/`.

## Estructura

| Carpeta | Contenido |
| --- | --- |
| `src/` | Pantallas, componentes, estilos y comunicación con la API. |
| `backend/app/` | API, simulador, mediciones y gestión de los cálculos de Aerodinámica. |
| `backend/alembic/` | Migraciones de MySQL; se conserva la cadena completa. |
| `shared/` | Dimensiones, calibraciones y parámetros del túnel. |
| `public/` | Icono, modelo optimizado del túnel y GLB de ejemplo. |
| `scripts/` | Arranque local, comprobación del frontend y cálculo XLB. |
| `docs/` | Guía de instalación, referencias del cálculo y licencias de terceros. |

## Alcance actual

El túnel físico y la autenticación universitaria todavía no están conectados. Los perfiles Alumno Demo y Profesor Demo se utilizan únicamente en desarrollo local; la configuración de producción bloquea el acceso. El lanzador utiliza Vite y no constituye un despliegue universitario.

Las mediciones se ejecutan y guardan desde el backend, por lo que pueden continuar aunque se cierre el navegador. Control y Aerodinámica utilizan calibraciones diferentes, recogidas en `shared/tunel.json`. Los mapas de XLB muestran el último estado calculado y aún requieren validación experimental y estudios de resolución. Los parámetros, referencias y límites se explican en la [guía](docs/ARRANQUE_LOCAL.md#parametros-y-limites-del-calculo).

## Comprobaciones

Desde la raíz, con las dependencias instaladas:

```powershell
npm run lint
npm run build
npm run diagnostico
```

El diagnóstico requiere MySQL, la API y la web disponibles; comprueba su estado sin arrancarlos. La [guía](docs/ARRANQUE_LOCAL.md#comprobacion-de-la-instalacion) incluye las comprobaciones manuales de la aplicación. La batería de pruebas automatizadas se conserva por separado y no forma parte de esta entrega pública.

## Licencias

Los avisos conservados y las atribuciones se encuentran en [docs/licencias](docs/licencias/README.md). Las dependencias se instalan desde `package-lock.json`, `backend/requirements.txt` y `backend/requirements-flujo3d.lock.txt`; no se incluyen los entornos instalados ni archivos con credenciales.
