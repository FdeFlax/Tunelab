import { InformeMedicionComun } from "../mediciones/InformeMedicion";


function Dato({ etiqueta, valor }) {
  return (
    <article className="cont2campoestado">
      <span>{etiqueta}</span>
      <strong>{valor}</strong>
    </article>
  );
}

function CabeceraPanel({ titulo }) {
  return (
    <header className="cont2panelcabecera">
      <div className="cont2paneltitulo">
        <div>
          <h3>{titulo}</h3>
        </div>
      </div>
    </header>
  );
}

export function PanelComunicacionControl({ estadoTunel: tunel }) {
  let captura = "Sin captura activa";
  if (!tunel.permiteCtrl) {
    captura = "Sin información actualizada";
  } else if (tunel.errorCaptura) {
    captura = "Error de captura";
  } else if (tunel.medActiva) {
    captura = "En curso";
  }

  return (
    <section className="cont2panel cont2panelcomunicacion">
      <CabeceraPanel
        titulo="Comunicación y captura"
      />

      <div className="cont2comunicacionresumen">
        <Dato etiqueta="Servidor" valor={tunel.permiteCtrl ? "Conectado" : "Sin comunicación"} />
        <Dato etiqueta="Captura" valor={captura} />
      </div>
    </section>
  );
}

export function PanelEstadoSistemaControl({ datosSistema }) {
  const listaDatos = datosSistema.map((dato) => (
    <Dato key={dato.etiqueta} etiqueta={dato.etiqueta} valor={dato.valor} />
  ));

  return (
    <section className="cont2panel cont2panelestado">
      <CabeceraPanel
        titulo="Diagnóstico"
      />

      <div className="cont2tablasistema">{listaDatos}</div>
    </section>
  );
}

export function RecapMedicionControl({ resumenUlt: resumen, onDescargarMed, onBorrarMed, accionesPendientes }) {
  const totalMuestras = Number(resumen?.totalMuestras || resumen?.muestras?.length || 0);

  if (!resumen || totalMuestras <= 0) {
    return null;
  }

  return (
    <section className="cont2panel cont2panelrecap">
      <InformeMedicionComun
        medicion={resumen}
        titulo="Informe de medición"
        onDescargar={onDescargarMed}
        onBorrar={onBorrarMed}
        nombreEnsayo={resumen.ensayoNombre || ""}
        accionesPendientes={accionesPendientes}
      />
    </section>
  );
}
