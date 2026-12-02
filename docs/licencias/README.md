# Licencias de terceros

Se conservan los avisos originales de las bibliotecas utilizadas por la integración:

| Biblioteca | Uso | Aviso conservado |
| --- | --- | --- |
| Three.js | Visor, importación GLB y planos | [Three.txt](Three.txt), MIT |
| XLB 0.3.1 | Cálculo de flujo | [XLB.txt](XLB.txt), Apache-2.0 |
| NVIDIA Warp 1.10.0 | Ejecución del motor | [Warp.txt](Warp.txt), Apache-2.0 y avisos de componentes |
| Trimesh 5.1.1 | Revisión y voxelización de la geometría | [Trimesh.txt](Trimesh.txt), MIT |

Las versiones del entorno de cálculo se fijan en [requirements-flujo3d.lock.txt](../../backend/requirements-flujo3d.lock.txt), separadas de la API. Incluye dependencias transitivas requeridas por XLB, aunque la aplicación no las importe directamente. Las licencias del resto de paquetes se conservan en sus distribuciones instaladas; esta carpeta no sustituye los avisos que deban acompañar a esas distribuciones.

El texto completo de [Apache-2.0](Apache-2.0.txt) acompaña al aviso breve de XLB. Esta entrega contiene el código de la aplicación y sus archivos de dependencias; los paquetes se instalan por separado. Esta carpeta conserva los avisos indicados, no un inventario completo de todas las dependencias transitivas.

También se utilizan React, React Three Fiber, Drei, Chart.js y su complemento de anotaciones, fflate, glTF Transform, Zod y TanStack Query en la web; FastAPI, Uvicorn, SQLAlchemy, Alembic y Pydantic en el servidor. Las versiones del frontend figuran en `package-lock.json` y las del backend en `backend/requirements.txt`.

Si se distribuyen paquetes instalados o una aplicación compilada, deben acompañarse de los avisos de los componentes incluidos. No todos tienen la misma licencia: Lucide incluye avisos ISC y MIT, y algunos paquetes de cálculo contienen componentes con condiciones adicionales. Los avisos aquí conservados no sustituyen los de esas distribuciones.

El GLB de ejemplo es propio y se regenera con `node scripts/crear-ejemplo-glb.mjs`.

Las licencias de las bibliotecas no conceden derechos sobre los modelos 3D importados. Los recursos de terceros deben conservar su autor, origen y licencia. No se asigna con este documento una licencia general al código propio de Tunelab; `private: true` en `package.json` tampoco constituye una licencia.

El prototipo 2D basado en Kutta no forma parte de esta entrega. El código y la atribución de aquel experimento se conservan en el archivo local de desarrollo. Las referencias científicas del cálculo actual están en la [guía](../ARRANQUE_LOCAL.md#referencias-del-calculo).
