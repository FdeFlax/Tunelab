import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import useBorradorSincronizado from "../logicaPantallas/useBorradorSincronizado";
import { obtenerEnsayoActivo } from "../servicios/tunel/estadoTunel";
import { useTunel } from "../logicaPantallas/useTunel";
import {
  actualizarEnsayoApi,
  claveListaEnsayos,
  crearEnsayoApi,
} from "../servicios/api/registroApi";
import { versionSesionApi } from "../servicios/api/clienteApi";

const LIMITES_CAMPOS_ENSAYO = {
  nombre: 30,
  objetivo: 40,
  descripcion: 200,
};

const FORMULARIO_VACIO = {
  nombre: "",
  objetivo: "",
  descripcion: "",
};

const CAMPOS_ENSAYO = [
  { nombre: "nombre", etiqueta: "Nombre del ensayo", ejemplo: "Ej. Perfil aerodinamico 1", placeholder: "Nombre del ensayo" },
  { nombre: "objetivo", etiqueta: "Objetivo", ejemplo: "Ej. Medir velocidad a 60% de potencia", placeholder: "Objetivo del ensayo" },
  { nombre: "descripcion", etiqueta: "Descripción", ejemplo: "Condiciones iniciales, montaje, material o incidencias previas", placeholder: "Descripcion", area: true },
];

function CamposEnsayo({ formulario, onChange, edicion = false, disabled = false }) {
  return (
    <div className="ens2formulario">
      {CAMPOS_ENSAYO.map((campo) => {
        const Entrada = campo.area ? "textarea" : "input";
        return (
          <label key={campo.nombre} className={`ens2campo${campo.area ? " ens2campoarea" : ""}`}>
            <span className="ens2campocabecera">
              <span>{campo.etiqueta}</span>
              <small className="ens2campocontador">
                {formulario[campo.nombre].length}/{LIMITES_CAMPOS_ENSAYO[campo.nombre]}
              </small>
            </span>
            <Entrada
              type={campo.area ? undefined : "text"}
              name={campo.nombre}
              value={formulario[campo.nombre]}
              placeholder={edicion ? campo.placeholder : campo.ejemplo}
              onChange={onChange}
              maxLength={LIMITES_CAMPOS_ENSAYO[campo.nombre]}
              disabled={disabled}
            />
          </label>
        );
      })}
    </div>
  );
}

function crearFormularioDesdeEnsayo(ensayo) {
  if (!ensayo) {
    return { ...FORMULARIO_VACIO };
  }

  return {
    nombre: ensayo.nombre || "",
    objetivo: ensayo.objetivo || "",
    descripcion: ensayo.descripcion || "",
  };
}

function formularioCompleto(formulario) {
  return formulario.nombre.trim().length > 0 && formulario.objetivo.trim().length > 0;
}

function FormularioCrearEnsayo({ formulario, onChange, onSubmit, guardando, bloqueado, error }) {
  return (
    <form className="ens2panel ens2panelalta" onSubmit={onSubmit}>
      <header className="ens2panelcabecera ens2formulariocabecera">
        <h3>Crear nuevo ensayo</h3>
      </header>
      <CamposEnsayo formulario={formulario} onChange={onChange} />

      <div className="ens2accionescrear">
        <button
          type="submit"
          className="ens2boton ens2botonprimario"
          disabled={bloqueado || guardando || !formularioCompleto(formulario)}
        >
          {guardando ? "Creando ensayo..." : "Crear ensayo"}
        </button>
        {error ? <span className="ens2errorlinea">{error}</span> : null}
      </div>
    </form>
  );
}

function PaginaEnsayos({ onAbrirControl, onCrearEnsayo }) {
  const { estadoTunel, accionesTunel } = useTunel();
  const ensayoActivo = obtenerEnsayoActivo(estadoTunel);
  const ensayos = estadoTunel.ensayos || [];
  const edicionBloqueada = Boolean(estadoTunel.medActiva);

  const [formCrear, setFormCrear] = useState({ ...FORMULARIO_VACIO });
  const [formEditar, setFormEditar] = useBorradorSincronizado(
    ensayoActivo?.id,
    crearFormularioDesdeEnsayo(ensayoActivo)
  );
  const cliente = useQueryClient();
  const clave = claveListaEnsayos('registro');

  async function actualizarCatalogo(ensayo, nuevo, sesion) {
    if (sesion !== versionSesionApi) return;
    const filtro = { queryKey: claveListaEnsayos() };
    await cliente.cancelQueries(filtro);
    if (sesion !== versionSesionApi) return;
    cliente.setQueryData(clave, (actuales = []) => {
      if (nuevo) return [ensayo, ...actuales.filter(e => e.id !== ensayo.id)];
      return actuales.map(e => e.id === ensayo.id ? { ...e, ...ensayo } : e);
    });
    if (nuevo) {
      accionesTunel.activarEnsayo(ensayo.id);
    }
    await cliente.invalidateQueries(filtro);
  }

  const creacion = useMutation({
    mutationFn: ({ datos, sesion }) => {
      if (sesion !== versionSesionApi) throw new Error('La sesión ha cambiado');
      return crearEnsayoApi(datos);
    },
    onSuccess: async (ensayo, { sesion }) => {
      await actualizarCatalogo(ensayo, true, sesion);
      if (sesion !== versionSesionApi) return;
      setFormCrear({ ...FORMULARIO_VACIO });
      onCrearEnsayo?.();
    },
  });
  const edicion = useMutation({
    mutationFn: ({ id, datos, sesion }) => {
      if (sesion !== versionSesionApi) throw new Error('La sesión ha cambiado');
      return actualizarEnsayoApi(id, datos);
    },
    onSuccess: (ensayo, { sesion }) => actualizarCatalogo(ensayo, false, sesion),
  });
  const guardandoCrear = creacion.isPending;
  const guardandoEditar = edicion.isPending;
  const errorCrear = creacion.isError
    ? creacion.error.detalle || "No se ha podido crear el ensayo. Comprueba que el backend y MySQL estan iniciados."
    : "";
  const errorEditar = edicion.isError ? "No se han podido guardar los cambios del ensayo." : "";

  function cambiarFormularioCrear(evento) {
    cambiarCampo(evento, setFormCrear);
  }

  function cambiarFormularioEditar(evento) {
    cambiarCampo(evento, setFormEditar);
  }

  function cambiarCampo(evento, setFormulario) {
    const nombreCampo = evento.target.name;
    const valorCampo = evento.target.value;
    const limite = LIMITES_CAMPOS_ENSAYO[nombreCampo];

    setFormulario((actual) => ({
      ...actual,
      [nombreCampo]: limite ? valorCampo.slice(0, limite) : valorCampo,
    }));
  }

  function abrirControl() {
    onAbrirControl?.();
  }

  function crearNuevoEnsayo(evento) {
    evento.preventDefault();

    if (edicionBloqueada || guardandoCrear || !formularioCompleto(formCrear)) {
      return;
    }

    creacion.mutate({
      sesion: versionSesionApi,
      datos: {
        nombre: formCrear.nombre.trim(),
        objetivo: formCrear.objetivo.trim(),
        descripcion: formCrear.descripcion.trim(),
      },
    });
  }

  function guardarCambiosEnsayo(evento) {
    evento.preventDefault();

    if (!ensayoActivo || edicionBloqueada || guardandoEditar || !formularioCompleto(formEditar)) {
      return;
    }

    edicion.mutate({
      sesion: versionSesionApi,
      id: ensayoActivo.id,
      datos: {
        nombre: formEditar.nombre.trim(),
        objetivo: formEditar.objetivo.trim(),
        descripcion: formEditar.descripcion.trim(),
      },
    });
  }

  function activarEnsayo(ensayo) {
    if (edicionBloqueada) return;
    accionesTunel.activarEnsayo?.(ensayo.id);
  }

  return (
    <div className="page page--ensayo2">
      <section className="ens2gridprincipal">
        <FormularioCrearEnsayo
          formulario={formCrear}
          onChange={cambiarFormularioCrear}
          onSubmit={crearNuevoEnsayo}
          guardando={guardandoCrear}
          bloqueado={edicionBloqueada}
          error={errorCrear}
        />

        <section className="ens2panel ens2panelfichaunica">
          <header className="ens2panelcabecera ens2formulariocabecera">
            <h3>Editar ensayo activo</h3>
          </header>

          {ensayoActivo ? (
            <div className="ens2fichaunica">
              <div className="ens2resumenficha">
                <div>
                  <span>Fecha</span>
                  <strong>{ensayoActivo.fecha} - {ensayoActivo.hora}</strong>
                </div>
                <div>
                  <span>Mediciones</span>
                  <strong>{ensayoActivo.totalMediciones}</strong>
                </div>
              </div>

              <form className="ens2editarform" onSubmit={guardarCambiosEnsayo}>
                {edicionBloqueada ? <p className="ens2error">Finaliza la medición antes de editar o cambiar el ensayo.</p> : null}
                {!edicionBloqueada && errorEditar ? <p className="ens2error">{errorEditar}</p> : null}
                <CamposEnsayo
                  formulario={formEditar}
                  onChange={cambiarFormularioEditar}
                  edicion
                  disabled={edicionBloqueada}
                />

                <div className="ens2accionesficha">
                  <button
                    type="submit"
                    className="ens2boton ens2botonprimario"
                    disabled={edicionBloqueada || guardandoEditar || !formularioCompleto(formEditar)}
                  >
                    {guardandoEditar ? "Guardando..." : "Guardar cambios"}
                  </button>
                  <button type="button" className="ens2boton ens2botonsecundario" onClick={abrirControl}>
                    Ir a control
                  </button>
                </div>
              </form>
            </div>
          ) : (
            <article className="ens2vacio">
              <p>Crea un ensayo o selecciona uno de la lista para editarlo.</p>
            </article>
          )}
        </section>
      </section>

      <section className="ens2panel ens2panelhistorial ens2historialancho">
        <header className="ens2panelcabecera ens2historialcabecera">
          <h3>Ensayos creados</h3>
          <strong className="ens2contadorlista">
            {ensayos.length} total
          </strong>
        </header>

        {ensayos.length ? (
          <div className="ens2tablaenvoltorio">
            <table className="ens2tablaensayos">
              <thead>
                <tr>
                  <th scope="col">Nombre</th>
                  <th scope="col">Objetivo</th>
                  <th scope="col">Fecha de creación</th>
                  <th scope="col">Mediciones</th>
                  <th scope="col">Acciones</th>
                </tr>
              </thead>
              <tbody>
                {ensayos.map((ensayo) => {
                  const activo = ensayoActivo?.id === ensayo.id;
                  return (
                    <tr className={activo ? "ens2filaseleccionada" : ""} key={ensayo.id}>
                      <td className="ens2tablanombre">{ensayo.nombre}</td>
                      <td className="ens2tablaobjetivo">{ensayo.objetivo || "—"}</td>
                      <td>{ensayo.fecha}{ensayo.hora ? ` · ${ensayo.hora}` : ""}</td>
                      <td className="ens2tablamediciones">{ensayo.totalMediciones}</td>
                      <td>
                        <div className="ens2tablaacciones">
                          <button
                            type="button"
                            className="ens2boton ens2botonsecundario"
                            onClick={() => activarEnsayo(ensayo)}
                            disabled={activo || edicionBloqueada}
                          >
                            {activo ? "Seleccionado" : "Seleccionar"}
                          </button>
                          <button
                            type="button"
                            className="ens2boton ens2botonprimario"
                            disabled={edicionBloqueada && !activo}
                            onClick={() => {
                              activarEnsayo(ensayo);
                              abrirControl();
                            }}
                          >
                            Ir a control
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <article className="ens2vacio">
            <p>Todavia no hay ensayos creados.</p>
          </article>
        )}
      </section>
    </div>
  );
}

export default PaginaEnsayos;







