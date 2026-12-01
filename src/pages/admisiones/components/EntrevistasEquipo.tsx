import { useEffect, useState } from "react";
import { supabase } from "../../../lib/supabase";
import { mensajeError } from "../../estudiantes/modelos";

type EntrevistaEquipo = {
  id: string;
  aspirante: string;
  responsable: string;
  fecha: string;
  estado: string;
};

const TAMANO_PAGINA = 25;

export default function EntrevistasEquipo({ revision }: { revision: number }) {
  const [busqueda, setBusqueda] = useState("");
  const [pagina, setPagina] = useState(0);
  const [reintento, setReintento] = useState(0);
  const [resultado, setResultado] = useState<{ clave: string; filas: EntrevistaEquipo[]; error?: string }>();
  const clave = JSON.stringify([busqueda.trim(), pagina, revision, reintento]);

  useEffect(() => {
    const cliente = supabase;
    if (!cliente) return;
    const solicitud = new AbortController();
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const { data, error } = await cliente.rpc("entrevistas_equipo", {
            p_busqueda: busqueda.trim(),
            p_desde: pagina * TAMANO_PAGINA,
          }).abortSignal(solicitud.signal);
          if (error) throw error;
          if (!solicitud.signal.aborted) setResultado({ clave, filas: data ?? [] });
        } catch (error) {
          if (!solicitud.signal.aborted) setResultado({ clave, filas: [], error: mensajeError(error) });
        }
      })();
    }, 200);
    return () => { clearTimeout(timer); solicitud.abort(); };
  }, [busqueda, clave, pagina]);

  const actual = resultado?.clave === clave ? resultado : undefined;
  const filas = actual?.filas.slice(0, TAMANO_PAGINA) ?? [];

  return (
    <section className="panel en-section" aria-labelledby="equipo-admision-titulo">
      <h2 id="equipo-admision-titulo">Entrevistas del equipo</h2>
      <label className="en-field">
        Buscar entrevistas
        <input type="search" maxLength={150} placeholder="Nombre del aspirante o del orientador"
          value={busqueda} onChange={e => { setBusqueda(e.target.value); setPagina(0); }} />
      </label>
      {!supabase && <p role="alert">No hay conexión con Supabase.</p>}
      {supabase && !actual && <p role="status">Consultando entrevistas…</p>}
      {actual?.error && <p role="alert">{actual.error} <button type="button" className="text-button"
        onClick={() => setReintento(valor => valor + 1)}>Reintentar</button></p>}
      {actual && !actual.error && (filas.length ? (
        <div className="en-table-wrap">
          <table className="en-table">
            <thead><tr><th scope="col">Aspirante</th><th scope="col">Responsable</th><th scope="col">Fecha</th><th scope="col">Estado</th></tr></thead>
            <tbody>{filas.map(fila => (
              <tr key={fila.id}><td>{fila.aspirante}</td><td>{fila.responsable}</td>
                <td>{fila.fecha}</td><td>{fila.estado === "Pendiente" ? "Pendiente de decisión" : fila.estado}</td></tr>
            ))}</tbody>
          </table>
        </div>
      ) : <p>No se encontraron entrevistas para esta búsqueda.</p>)}
      <div className="en-actions">
        {pagina > 0 && <button type="button" className="en-secondary" onClick={() => setPagina(valor => valor - 1)}>Anterior</button>}
        {actual && actual.filas.length > TAMANO_PAGINA && <button type="button" className="en-secondary" onClick={() => setPagina(valor => valor + 1)}>Siguiente</button>}
      </div>
    </section>
  );
}
