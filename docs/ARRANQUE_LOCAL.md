# Arranque local de Tunelab en Windows

## Uso diario

Primero inicia MySQL desde Servicios de Windows o mediante el procedimiento de tu instalación. Después haz doble clic en **`iniciar-tunelab.cmd`**: comprueba la conexión con la base de datos, arranca la API y la web, y abre <http://127.0.0.1:5173/> cuando están preparadas.

**`npm start` y `npm run dev` hacen lo mismo**, desde la raíz del proyecto. El comando `npm run dev:web` queda reservado para trabajar solo en el frontend con la API ya disponible. Abrir un marcador del navegador no inicia los servidores. La pantalla de acceso comprueba su disponibilidad, deshabilita los perfiles mientras faltan servicios y se recupera automáticamente sin recargar.

El lanzador se encuentra en `scripts/iniciar-tunelab.ps1` e incluye las funciones de comprobación y el arranque:

1. Comprueba Python, las dependencias y la configuración de la web y de la API.
2. Exige que los puertos **8010 y 5173 estén libres**, antes de aplicar migraciones o iniciar procesos.
3. Comprueba MySQL y aplica las migraciones pendientes. Si la conexión o la actualización fallan, muestra el problema y se detiene.
4. Inicia la API y comprueba el esquema, el capturador y la configuración del acceso demo local.
5. Inicia Vite y espera a que responda la web.
6. Abre el navegador. El acceso del perfil elegido se comprueba desde Login; el lanzador no crea usuarios.

El lanzador no reutiliza servidores ni identifica otras instalaciones. Si Tunelab ya está funcionando, abre directamente <http://127.0.0.1:5173/>. Volver a ejecutar el lanzador muestra el puerto ocupado y no aplica migraciones ni inicia procesos. Un segundo lanzamiento simultáneo queda bloqueado mientras termina el primero. Vite no cambia al puerto 5174 si el 5173 está ocupado.

Cerrar el navegador no detiene los servidores ni una medición en curso. Para reiniciar, termina las mediciones y cálculos y cierra la API y Vite que habías iniciado. El lanzador nunca cierra procesos existentes para resolver conflictos de puertos. Si un arranque falla a medias, cierra únicamente los servidores creados durante ese intento.

## Diagnóstico y registros

Ejecuta **`npm run diagnostico`** desde la raíz del proyecto para comprobar el estado sin iniciar servicios, aplicar migraciones, crear usuarios ni abrir el navegador. Este modo consulta los servidores ya abiertos y no exige puertos libres. Comprueba la respuesta de `/api/listo` y de la web, pero no identifica desde qué carpeta se ejecutan. Un fallo devuelve código de salida 1; todas las comprobaciones correctas devuelven 0.

Los registros están en la carpeta **`logs` del proyecto**, excluida de Git:

| Archivo | Contenido |
| --- | --- |
| `arranque.log` | Resultado del último arranque o diagnóstico |
| `backend.log`, `backend-error.log` | Salida de la API iniciada por el lanzador |
| `frontend.log`, `frontend-error.log` | Salida de Vite iniciado por el lanzador |
| `migraciones.log`, `migraciones-error.log` | Actualización del esquema |
| `diagnostico-error.log` | Fallos al ejecutar las comprobaciones de configuración |

Se reutilizan los mismos archivos en cada arranque de esos procesos, sin acumular copias. Los servidores iniciados anteriormente de otra forma pueden seguir escribiendo en sus registros originales.

La dirección <http://127.0.0.1:8010/api/listo> devuelve 200 cuando están disponibles la base de datos, el esquema y el capturador; devuelve 503 si falla alguna comprobación. `/api/salud` sigue siendo una comprobación básica del proceso, insuficiente para confirmar que se puede trabajar. Ninguna de estas rutas inicia el túnel.

## Si algo falla

| Mensaje o situación | Acción |
| --- | --- |
| Faltan dependencias | Sigue la preparación inicial de abajo. |
| MySQL está detenido | Inícialo desde Servicios de Windows o mediante el procedimiento de tu instalación y vuelve a abrir Tunelab. |
| MySQL se cierra al arrancar | Consulta el registro de errores de tu instalación de MySQL. |
| MySQL rechaza credenciales o permisos | Revisa `DATABASE_URL` en `backend/.env`. |
| La base de datos no existe | Crea la base de datos indicada y concede permisos a su usuario; las migraciones crearán las tablas. |
| Puerto 8010 o 5173 ocupado | Si Tunelab ya funciona, abre su dirección en el navegador. Para reiniciarlo, termina las mediciones y cálculos y cierra ambos servidores. Si el puerto pertenece a otra aplicación, resuelve el conflicto antes de arrancar. |
| Migraciones pendientes con API abierta | Termina los ensayos, cierra la API y usa el lanzador para actualizarla antes del siguiente arranque. |
| Un servidor falla al arrancar | Revisa su registro. El lanzador cierra los procesos creados por ese intento; si aparece un aviso de cierre fallido, comprueba esos procesos antes de repetir. |
| Acceso demo bloqueado | Comprueba la configuración local indicada abajo y reinicia la API si la has modificado. |

## Preparación inicial en otro equipo

Esta preparación se hace una vez; el lanzador no instala programas ni modifica contraseñas automáticamente.

- Windows con MySQL instalado, una base de datos y un usuario con permisos para las tablas y migraciones de esa base.
- Node.js compatible con Vite (`^20.19.0` o `>=22.12.0`; esta revisión se ha comprobado con Node 24.14).
- Python; esta revisión se ha comprobado con Python 3.13.

En PowerShell, desde la carpeta del proyecto:

```powershell
npm ci
py -3.13 -m venv backend/.venv
backend/.venv/Scripts/python.exe -m pip install -r backend/requirements.txt
```

Los requisitos incluyen el soporte RSA de PyMySQL para conectarse con los métodos de autenticación de MySQL 8.

Copia `backend/.env.example` a `backend/.env` **solo si todavía no existe**, y completa la conexión real de MySQL. No compartas el archivo con contraseñas ni lo subas al repositorio. El `.env` de la raíz es opcional: la web y el lanzador ya usan la dirección local de la API por defecto.

La plantilla `.env.example` permite indicar otra dirección cuando haga falta. Para el arranque local, la dirección es:

```dotenv
VITE_API_URL=http://127.0.0.1:8010/api
```

El control utiliza siempre la API; el servidor sigue simulando el equipo. Para habilitar deliberadamente los perfiles de pruebas en este equipo, configura en `backend/.env`:

```dotenv
ENTORNO=desarrollo
AUTENTICACION_MODO=demo
CORS_ORIGINS=http://localhost:5173,http://127.0.0.1:5173
```

La configuración de ejemplo bloquea el acceso por defecto. El lanzador avisa de ello, pero no debilita la autenticación ni cambia el archivo por su cuenta. Los archivos `.env.local`, `.env.development` y las variables de entorno pueden sobrescribir la configuración de Vite; compruébalos si persiste un aviso.

Los perfiles admitidos son `alu_demo` y `prof_demo`; sus roles se definen en el servidor. Cualquier persona que utilice la demo local puede elegir uno de ellos: no son cuentas autenticadas de la universidad. La demo exige acceso directo desde este equipo, rechaza peticiones remotas y cabeceras de proxy, y no debe publicarse como autenticación de producción. UACloud sigue pendiente de integración. El WebSocket utiliza estos mismos perfiles.

Los límites predeterminados son 20 ensayos por usuario y 15 mediciones por ensayo. Pueden configurarse con `LIMITE_ENSAYOS_POR_USUARIO` y `LIMITE_MEDICIONES_POR_ENSAYO`. Después de editar `backend/.env`, reinicia la API cuando no haya mediciones ni cálculos en curso.

## MySQL en Windows

La instalación y el arranque de MySQL se gestionan por separado. Si ya está instalado como servicio, abre **Servicios** (`services.msc`), localiza el servicio de tu instalación e inícialo. Si está configurado con inicio automático y ya está en ejecución, puedes abrir Tunelab directamente. Para instalaciones sin servicio, utiliza su procedimiento habitual de arranque.

El lanzador utiliza `DATABASE_URL` de `backend/.env` para conectarse. No busca servicios de MySQL, no los instala y no solicita permisos de administrador. Quitar el antiguo script de instalación del proyecto no desinstala ni modifica los servicios que ya tenga el equipo.

Los parámetros `-NoAbrirNavegador` y `-Diagnostico` siguen disponibles. Se han retirado `-ServicioMySql`, `-EjecutableMySql` y `-ConfiguracionMySql`, ya que el lanzador no inicia MySQL.

## Instalación opcional de Aerodinámica

El cálculo necesita una GPU NVIDIA compatible con CUDA y su controlador en el equipo que ejecuta el backend. El navegador no necesita esa GPU. Sin el motor se pueden utilizar las otras pantallas y previsualizar objetos, pero no calcular el flujo.

Se utiliza un entorno Python separado del de la API. Desde la raíz del proyecto, en una instalación nueva:

```powershell
py -3.13 -m venv tmp/evaluacion-xlb/.venv
tmp/evaluacion-xlb/.venv/Scripts/python.exe -m pip install -r backend/requirements-flujo3d.lock.txt
tmp/evaluacion-xlb/.venv/Scripts/python.exe -m pip check
tmp/evaluacion-xlb/.venv/Scripts/python.exe -c "import warp as wp; wp.init(); print(wp.get_cuda_devices())"
```

La última orden debe mostrar al menos un dispositivo CUDA. El archivo de versiones conserva XLB 0.3.1, Warp 1.10.0 y sus dependencias; el motor comprueba esas dos versiones al ejecutar el cálculo. Este entorno se ha utilizado con Python 3.13 en Windows. No se debe mezclar con `backend/.venv` ni sustituir versiones para eludir un error de instalación sin revisar la compatibilidad.

En `backend/.env`, habilita:

```dotenv
FLUJO3D_HABILITADO=true
FLUJO3D_PYTHON=
```

Dejar `FLUJO3D_PYTHON` vacío selecciona el entorno anterior. Para otro entorno, indica la ruta absoluta a su `python.exe`, preferiblemente con barras `/`. Reinicia el backend cuando no haya mediciones ni cálculos en curso. El lanzador habitual prepara la API; el proceso XLB solo se crea cuando se pulsa **Calcular flujo**.

Para comprobar la integración, importa `public/models/aerodinamica/ejemplo.glb`, selecciona una consigna mayor que cero y solicita el cálculo. Deben aparecer los cortes vertical, horizontal y transversal; mover sus deslizadores consulta el mismo resultado. Esta comprobación de funcionamiento no valida la precisión física.

Si aparece «El motor 3D no está configurado», revisa la variable de habilitación y la ruta al intérprete. Si no se encuentra CUDA, comprueba el controlador y el dispositivo en el equipo de cálculo. Los errores numéricos o de geometría se muestran en la interfaz; no se publica un mapa cuando el cálculo falla. La ejecución tiene un límite de 120 segundos, por lo que un equipo más lento puede necesitar revisar ese límite en `GestorFlujo3D`.

`tmp/` está excluida de Git, pero contiene el entorno de cálculo instalado: no debe borrarse entera para limpiar el proyecto. `node_modules/`, `backend/.venv/`, `dist/`, `logs/`, `output/` y `outputs/` tampoco se incluyen en la entrega del código.

## Alcance

Este arranque sigue siendo para desarrollo y demostración local: utiliza Vite. MySQL puede instalarse como servicio; API y web siguen siendo procesos locales sin supervisor que los reinicie tras una caída. La autenticación de prueba sigue limitada al propio equipo. El despliegue universitario y UACloud quedan para una fase posterior.

<a id="parametros-y-limites-del-calculo"></a>

## Parámetros y límites del cálculo

`shared/tunel.json` contiene las dimensiones, las calibraciones y la configuración física. Control y Aerodinámica utilizan curvas distintas e interpolan linealmente entre sus puntos:

| Módulo | Ubicación | Consigna → velocidad (m/s) |
| --- | --- | --- |
| Control | `calibracion.velocidad.puntos` | 0 → 0; 50 → 5,121; 75 → 8,18; 100 → 11,119. El punto de reposo es supuesto. |
| Aerodinámica | `aerodinamica.mediciones` | 0 → 0; 25 → 4; 50 → 9,2; 75 → 14,5; 100 → 19,8, con las lecturas GUST registradas. |

`aerodinamica.medicionActiva` selecciona la temperatura, presión absoluta y humedad de referencia. Al cambiar la consigna se estima otra velocidad y se recalcula su conversión a unidades de red; esas condiciones ambientales permanecen constantes. Reinicia el backend y recarga la web después de modificar el JSON. No se modifican automáticamente el archivo GLB del túnel ni las mediciones guardadas.

Control no simula la temperatura: el estado y las nuevas muestras devuelven `temperatura_c: null`. Las temperaturas históricas se conservan en la base de datos y en los informes JSON. Las temperaturas de referencia de `ambiente` y `aerodinamica` siguen utilizándose para calcular las propiedades del aire.

El dominio configurado es de 100 × 70 × 70 cm, con celdas de 1 cm y 101 × 71 × 71 nodos. Las dimensiones son provisionales: el informe preliminar y el manual difieren (70 × 70 frente a 60 × 60 cm) y falta contrastarlas físicamente. Se representa la sección de ensayo, sin la contracción, el difusor, el ventilador ni soportes.

El GLB se lee con `GLTFLoader` de Three.js en un Web Worker. Aerodinámica admite archivos GLB 2.0 de hasta 20 MB, con una escena, un único objeto de malla y un grupo de triángulos. Se utiliza la geometría estática, sin esqueletos, jerarquías ni extensiones que modifiquen la geometría. Los materiales, texturas, animaciones y atributos ajenos al cálculo se descartan antes de cargar; no se exige que el archivo carezca de esos datos. No se admite geometría comprimida. Las posiciones deben utilizar Float32 sin datos intercalados. Antes de cargar se limita la descripción a 2 MB y cada accesor a 600.000 elementos. También se comprueban las referencias y que los bloques y desplazamientos estén dentro del buffer. Three.js interpreta los datos binarios; después se comprueban las transformaciones, las coordenadas, los índices y el máximo de 200.000 triángulos, antes de generar la geometría de visualización. El cargador conserva únicamente la geometría, sin cargar materiales ni solicitar recursos externos. Trimesh revisa la geometría en el servidor antes del cálculo.

Antes de exportar desde Blender, prepara una única malla, aplica los modificadores necesarios y utiliza **Objeto → Aplicar → Todas las transformaciones** en modo Objeto. Exporta únicamente la malla como GLB, sin materiales, animaciones ni compresión. Su orientación debe quedar preparada en Blender; en Aerodinámica se puede modificar el tamaño. Unir piezas no garantiza un sólido cerrado: revisa también los bordes abiertos y la orientación de las caras.

Estas restricciones afectan a los archivos importados en Aerodinámica. El modelo fijo del túnel se carga mediante `useGLTF` de Drei y conserva sus piezas, materiales y texturas.

La geometría estática se centra y escala antes de enviar sus triángulos al servidor. El lado mayor inicial es de 20 cm, ajustado si no cabe; puede cambiarse desde la interfaz. El navegador comprueba las dimensiones, pero permite previsualizar una malla abierta. Al solicitar el cálculo, Trimesh comprueba el cierre, las caras y su orientación antes de voxelizar o iniciar XLB. Si el sólido no es válido, el servidor devuelve un aviso y no genera mapas. No hay reparación automática ni comprobación completa de autointersecciones. Los detalles de tamaño próximo a una celda no quedan bien resueltos.

XLB ejecuta D3Q27 con `SmagorinskyLESBGK`, coeficiente 0,17 y precisión FP32. El aire entra por la derecha y sale por la izquierda, en la dirección negativa del eje X. La entrada es uniforme, la salida extrapolada, y las paredes y el objeto son inmóviles. El coeficiente no está calibrado para el túnel. Se realizan 6000 pasos con controles de fallo numérico cada 200 pasos; terminar no demuestra convergencia ni independencia de malla.

Los mapas muestran la rapidez del último estado calculado, sin promediar en el tiempo. Su escala es de 0 a 18 m/s; valores superiores comparten el rojo del extremo, pero se conservan en los datos. No son mapas de presión ni una medida del arrastre. Las fotografías GUST configuran velocidades de entrada constantes, no una serie temporal de rachas. Falta validar los resultados con experimentos y estudios de resolución.

<a id="referencias-del-calculo"></a>

## Referencias del cálculo

Las fórmulas se implementan en `backend/app/configuracion_tunel.py`. Con temperatura `t` en °C, presión absoluta `p` en Pa y humedad relativa `HR` en porcentaje:

```text
T = t + 273,15                                     [K]
p_hPa = p / 100                                    [hPa]
f = 1,0016 + 3,15·10⁻⁶ p_hPa − 0,074/p_hPa
e = (HR/100) · f · 611,2 · exp(17,62 t/(243,12+t))  [Pa]
ρ = ((p−e)/287,05 + e/461,5) / T                    [kg/m³]
μ = 1,458·10⁻⁶ · T^(3/2)/(T+110,4)                 [Pa·s]
ν = μ/ρ                                            [m²/s]
Δt = u_red · Δx / U                                [s]
ν_red = ν · Δt / Δx²
τ = 0,5 + 3ν_red;  ω = 1/τ
```

`e` es la presión parcial del vapor y `f` su factor de mejora. La densidad `ρ` supone una mezcla ideal de aire seco y vapor; 287,05 y 461,5 J/(kg·K) son sus constantes específicas. La viscosidad dinámica `μ` usa Sutherland para aire seco: la humedad solo interviene en la densidad. `ν` es la viscosidad cinemática. `Δx` es el paso físico de malla (0,01 m), `U` la velocidad física y `u_red` la de red (0,04). Con 0 % no se realiza la conversión ni el cálculo. `τ` y `ω` expresan la relajación molecular de LBM utilizada como base del modelo de colisión.

- Presión de vapor: [guía WMO, capítulo 4, anexo 4.B](https://www.weather.gov/media/epz/mesonet/CWOP-WMO8.pdf). La implementación admite temperaturas de 0 a 60 °C.
- Coeficientes de Sutherland: [Cambridge, propiedades de fluidos](https://www-mdp.eng.cam.ac.uk/web/library/enginfo/aerothermal_dvd_only/aero/fprops/propsoffluids/node5.html).
- Conversión entre unidades físicas y de red: [Musubi](https://geb.inf.tu-dresden.de/doxy/musubi/page/examples/tutorials/tut_06_initial.html) y [lbmpy](https://pycodegen.walberla.net/docs/lbmpy/1.4/notebooks/05_tutorial_nondimensionalization_and_scaling.html). Son referencias del escalado, no dependencias de Tunelab.
- Motor: Ataei y Salehipour (2024), *XLB: A differentiable massively parallel lattice Boltzmann library in Python*, Computer Physics Communications, 300, 109187; [proyecto XLB](https://github.com/Autodesk/XLB).
- Preparación geométrica: [especificación glTF 2.0](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html), [GLTFLoader de Three.js](https://threejs.org/docs/pages/GLTFLoader.html) y [voxelización de Trimesh](https://trimesh.org/trimesh.voxel.creation.html).

Estas referencias respaldan los métodos empleados; no validan por sí solas la configuración concreta del túnel. Los avisos de software se conservan en [licencias](licencias/README.md).

<a id="comprobacion-de-la-instalacion"></a>

## Comprobación de la instalación

Desde la raíz, con las dependencias instaladas:

```powershell
npm run lint
npm run build
```

Con MySQL iniciado y configurado, ejecuta `npm start`. Cuando estén disponibles la API y la web, `npm run diagnostico` permite comprobar sus dependencias, la conexión con MySQL, las migraciones, el capturador y la configuración del acceso local. El diagnóstico no inicia servicios ni crea ensayos.

Para revisar el funcionamiento desde el navegador:

1. Accede con Alumno Demo y comprueba la carga del Dashboard y del modelo en Inspección.
2. Crea un ensayo de demostración y registra una medición corta desde Control.
3. Consulta sus muestras y gráficas en Registro, descarga la medición e importa el JSON para comprobar que se muestra el mismo contenido.
4. Accede con Profesor Demo y comprueba que puedes consultar los ensayos del alumno.
5. Si has instalado el entorno opcional de Aerodinámica, importa `public/models/aerodinamica/ejemplo.glb` y solicita un cálculo con una consigna mayor que cero.

Estas acciones crean datos de demostración: utiliza una base destinada a esta revisión. La comprobación de funcionamiento del cálculo no equivale a una validación de su precisión física.

Las pruebas automatizadas se conservan en una copia privada, fuera de esta entrega. No se necesitan para instalar ni ejecutar la aplicación.
