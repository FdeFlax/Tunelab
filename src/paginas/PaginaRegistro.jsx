import { useRef } from "react";
import { InformeMedicionComun } from "../components/mediciones/InformeMedicion";
import { AccionesRegistro, BusquedaRegistro, EstadoVacioRegistro2 } from "../components/mediciones/ControlesRegistro.jsx";
import useRegistro from "../logicaPantallas/useRegistro.js";
import { numeroInforme } from "../servicios/mediciones/analisisMedicion.js";
import { formatearTiempoFuncionamiento } from "../servicios/tunel/estadoTunel";
import { formatearFecha, formatearHora } from "../servicios/formato";

function PaginaRegistro() {
  const inputArchivoRef = useRef(null);
  const {
    medicionesApi, conteoMedicionesApi, setMedicionApiSeleccionadaId,
    reintentarDetalle, errorDetalle, cargandoDetalle,
    errorMediciones, cargandoEnsayos, cargandoMediciones, reintentarConsultas,
    errorApi, errorOperacion, archivoImportado, errorImportacion, importando,
    busquedaEnsayos, setBusquedaEnsayos, busquedaMediciones,
    setBusquedaMediciones, ensayosApiFiltrados, medicionesApiFiltradas,
    hayEnsayosGuardados, hayEnsayosVisibles,
    ensayoApiSeleccionado, medicionApiSeleccionada,
    medicionApiDetalle, seleccionarEnsayoApi, importarArchivo, cerrarInformeImportado,
    descargarMedicionRegistro, descargarMedicionApiRegistro,
    borrarMedicionApiRegistro, borrarMedicionRegistro,
    descargarEnsayoApiRegistro, borrarEnsayoApiRegistro,
  } = useRegistro();

  let textoSinEnsayos = "Todavia no hay ensayos guardados.";
  if (cargandoEnsayos) textoSinEnsayos = "Cargando ensayos...";
  else if (errorApi) textoSinEnsayos = "El catálogo no está disponible.";
  else if (hayEnsayosGuardados) textoSinEnsayos = "No hay ensayos que coincidan con la busqueda.";

  let textoSinMediciones = "Este ensayo existe, pero aun no tiene mediciones guardadas.";
  if (cargandoMediciones) textoSinMediciones = "Cargando mediciones...";
  else if (errorMediciones) textoSinMediciones = "La lista de mediciones no está disponible.";
  else if (busquedaMediciones.trim()) textoSinMediciones = "No hay mediciones que coincidan con la busqueda.";

  return (
    <div className="page page--registro2">
      <section className="reg2panel" aria-label="Consulta de un informe descargado">
        <input
          ref={inputArchivoRef}
          className="reg2archivooculto"
          type="file"
          accept=".json,.tunelab.json,application/json"
          onChange={evento => {
            const archivo = evento.target.files[0];
            evento.target.value = "";
            importarArchivo(archivo);
          }}
          disabled={importando}
        />
        <div className="analisis-acciones">
          <button type="button" className="reg2boton reg2botonsecundario" disabled={importando} onClick={() => inputArchivoRef.current?.click()}>
            {importando ? "Abriendo informe…" : "Abrir informe"}
          </button>
          {archivoImportado && <button type="button" className="reg2boton reg2botonsecundario" disabled={importando} onClick={cerrarInformeImportado}>
            Cerrar informe
          </button>}
        </div>
        {archivoImportado && <p className="reg2importadorayuda">{archivoImportado.nombreArchivo}</p>}
        {errorImportacion && <p className="reg2errorlinea" role="alert">{errorImportacion}</p>}
      </section>

      {archivoImportado ? (
        <section className="reg2panel reg2paneldetalle">
          <InformeMedicionComun
            key="archivo"
            medicion={archivoImportado.medicion}
            titulo="Informe importado"
            nombreEnsayo={archivoImportado.ensayo.nombre}
          />
        </section>
      ) : <>
        <section className="reg2navegador">
          <div className="reg2panel reg2panelensayos">
            <header className="reg2panelcabecera">
              <h3>Ensayos guardados</h3>
            </header>

            <BusquedaRegistro
              etiqueta="Buscar ensayos"
              valor={busquedaEnsayos}
              onBuscar={setBusquedaEnsayos}
            />

            {errorApi && <div role="alert">
              <p className="reg2errorlinea">{errorApi}</p>
              <button type="button" className="reg2boton reg2botonsecundario" onClick={reintentarConsultas}>Reintentar carga</button>
            </div>}
            {errorOperacion && <p className="reg2errorlinea" role="alert">{errorOperacion}</p>}

            {hayEnsayosVisibles ? (
              <div className="reg2lista reg2listaensayos">
                <div className="lista-scroll-contenido">
                  {ensayosApiFiltrados.map((ensayo) => {
                    const esSeleccionado = ensayo.id === ensayoApiSeleccionado?.id;
                    const totalMediciones = conteoMedicionesApi[ensayo.id] ?? ensayo.total_mediciones ?? 0;

                    return (
                      <article
                        key={ensayo.id}
                        className={"reg2item reg2itemensayo " + (esSeleccionado ? "reg2itemseleccionado" : "")}
                        onClick={() => seleccionarEnsayoApi(ensayo.id)}
                      >
                        <strong>{ensayo.nombre}</strong>
                        <span className="reg2itemfecha">
                          {formatearFecha(ensayo.creado_en)} · {formatearHora(ensayo.creado_en)}
                        </span>
                        <span className="reg2itemcodigo">
                          {totalMediciones} {totalMediciones === 1 ? "medición" : "mediciones"}
                        </span>
                        <AccionesRegistro
                          nombre="ensayo"
                          mostrarTitulo
                          onDescargar={() => descargarEnsayoApiRegistro(ensayo)}
                          onBorrar={() => borrarEnsayoApiRegistro(ensayo)}
                        />
                      </article>
                    );
                  })}
                </div>
              </div>
            ) : (
              <EstadoVacioRegistro2
                texto={textoSinEnsayos}
              />
            )}
          </div>

          <div className="reg2panel reg2panelmediciones">
            <header className="reg2panelcabecera">
              <h3>Mediciones del ensayo</h3>
              {ensayoApiSeleccionado && !cargandoMediciones && !errorMediciones ? (
                <span className="reg2panelcontador">
                  {busquedaMediciones.trim()
                    ? `${medicionesApiFiltradas.length} de ${medicionesApi.length} mediciones`
                    : `${medicionesApi.length} mediciones`}
                </span>
              ) : null}
            </header>

            <BusquedaRegistro
              etiqueta="Buscar mediciones"
              valor={busquedaMediciones}
              onBuscar={setBusquedaMediciones}
            />

            {errorMediciones && <div role="alert">
              <p className="reg2errorlinea">{errorMediciones}</p>
              <button type="button" className="reg2boton reg2botonsecundario" onClick={reintentarConsultas}>Reintentar carga</button>
            </div>}
            {ensayoApiSeleccionado ? (
              medicionesApiFiltradas.length ? (
                <div className="reg2lista reg2listamediciones">
                  <div className="lista-scroll-contenido">
                    {medicionesApiFiltradas.map((medicion) => {
                      const estaSeleccionada = medicion.id === medicionApiSeleccionada?.id;

                      return (
                        <article
                          key={medicion.id}
                          className={`reg2item reg2itemmedicion ${estaSeleccionada ? "reg2itemseleccionado" : ""}`}
                          role="button"
                          tabIndex={0}
                          onClick={() => setMedicionApiSeleccionadaId(medicion.id)}
                          onKeyDown={(evento) => {
                            if (evento.key === "Enter" || evento.key === " ") {
                              setMedicionApiSeleccionadaId(medicion.id);
                            }
                          }}
                        >
                          <strong>{medicion.nombre}</strong>
                          <span>{formatearFecha(medicion.creado_en)} - {formatearHora(medicion.creado_en)}</span>
                          <span>Duracion {formatearTiempoFuncionamiento(medicion.duracion_segundos || 0)}</span>
                          <span>Velocidad media {numeroInforme(medicion.velocidad_media)} m/s</span>
                          <AccionesRegistro
                            nombre={medicion.nombre}
                            etiqueta="Acciones de la medicion"
                            onDescargar={() => descargarMedicionApiRegistro(medicion)}
                            onBorrar={() => borrarMedicionApiRegistro(medicion)}
                          />
                        </article>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <EstadoVacioRegistro2 texto={textoSinMediciones} />
              )
            ) : (
              <EstadoVacioRegistro2 texto="Selecciona un ensayo para ver sus mediciones." />
            )}
          </div>
        </section>

        <section className="reg2panel reg2paneldetalle">
          {errorDetalle && <div role="alert">
            <p>{errorDetalle}</p>
            <button type="button" className="reg2boton reg2botonsecundario" onClick={() => reintentarDetalle()}>Reintentar carga</button>
          </div>}
          <InformeMedicionComun
            key="api"
            cargando={cargandoDetalle}
            medicion={medicionApiDetalle}
            onDescargar={medicionApiDetalle ? descargarMedicionRegistro : null}
            onBorrar={medicionApiDetalle ? borrarMedicionRegistro : null}
            nombreEnsayo={ensayoApiSeleccionado?.nombre || ""}
          />
        </section>
      </>}
    </div>
  );
}

export default PaginaRegistro;
