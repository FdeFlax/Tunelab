import { Download, Trash2 } from "lucide-react";

export function EstadoVacioRegistro2({ texto }) {
  return (
    <article className="reg2vacio">
      <p>{texto}</p>
    </article>
  );
}

export function BusquedaRegistro({ etiqueta, valor, onBuscar }) {
  return (
    <input
      className="reg2buscar"
      type="search"
      value={valor}
      onChange={(evento) => onBuscar(evento.target.value)}
      placeholder={`${etiqueta}...`}
      aria-label={etiqueta}
    />
  );
}

export function AccionesRegistro({ nombre, etiqueta, mostrarTitulo = false, onDescargar, onBorrar }) {
  return (
    <div className="reg2itemacciones" aria-label={etiqueta} onKeyDown={evento => evento.stopPropagation()}>
      <button
        type="button"
        className="reg2boton reg2botonsecundario botondescargar"
        onClick={evento => {
          evento.stopPropagation();
          onDescargar(evento);
        }}
        aria-label={`Descargar ${nombre}`}
        title={mostrarTitulo ? `Descargar ${nombre}` : undefined}
      >
        <Download size={18} strokeWidth={2.2} aria-hidden="true" />
      </button>
      <button
        type="button"
        className="reg2boton reg2botonpeligro botonborrar"
        onClick={evento => {
          evento.stopPropagation();
          onBorrar(evento);
        }}
        aria-label={`Borrar ${nombre}`}
        title={mostrarTitulo ? `Borrar ${nombre}` : undefined}
      >
        <Trash2 size={18} strokeWidth={2.2} aria-hidden="true" />
      </button>
    </div>
  );
}
