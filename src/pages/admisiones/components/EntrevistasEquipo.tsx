import { Fragment, useEffect, useState, type ReactNode } from "react";
import { supabase } from "../../../lib/supabase";
import { convertirEntrevista, type EntrevistaGuardada } from "../../../lib/entrevistas";
import { GRADOS, mensajeError } from "../../estudiantes/modelos";
import { escalaAdmision } from "../escalaAdmision";
import BotonesDocumento from "./BotonesDocumento";

type EntrevistaEquipo = EntrevistaGuardada & { responsable: string };
type Panel = { id: string; tipo: "observaciones" | "vista-previa" };
const TAMANO_PAGINA = 25;

export default function EntrevistasEquipo({ revision, grado, onGrado, puedeDecidir, puedeBorrar, puedeClasificar,
  clasificar, onDecidir, onBorrar, onDescargar, observaciones, vistaPrevia, onAbrirEstudiante,
}: {
  revision: number;
  grado: string;
  onGrado: (grado: string) => void;
  puedeDecidir: boolean;
  puedeBorrar: boolean;
  puedeClasificar: (item: EntrevistaGuardada) => boolean;
  clasificar: (item: EntrevistaGuardada) => ReactNode;
  onDecidir: (item: EntrevistaGuardada, estado: "Admitido" | "No admitido") => void;
  onBorrar: (item: EntrevistaGuardada) => void;
  onDescargar: (item: EntrevistaGuardada) => Promise<void>;
  observaciones: (item: EntrevistaGuardada, id: string) => ReactNode;
  vistaPrevia: (item: EntrevistaGuardada) => ReactNode;
  onAbrirEstudiante: (id: string) => void;
}) {
  const [busqueda, setBusqueda] = useState("");
  const [pagina, setPagina] = useState(0);
  const [reintento, setReintento] = useState(0);
  const [resultado, setResultado] = useState<{ clave: string; filas: EntrevistaEquipo[]; error?: string }>();
  const [panel, setPanel] = useState<Panel>();
  const [detalle, setDetalle] = useState<{ clave: string; item?: EntrevistaGuardada; error?: string }>();
  const [descarga, setDescarga] = useState<string>();
  const [errorDescarga, setErrorDescarga] = useState("");
  const clave = JSON.stringify([busqueda.trim(), grado, pagina, revision, reintento]);
  const claveDetalle = JSON.stringify([panel?.id, revision]);
  const idDetalle = panel?.id;

  useEffect(() => {
    const cliente = supabase;
    if (!cliente) return;
    const solicitud = new AbortController();
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const { data, error } = await cliente.rpc("entrevistas_equipo_fichas", {
            p_busqueda: busqueda.trim(),
            p_salon: grado || null,
            p_desde: pagina * TAMANO_PAGINA,
          }).abortSignal(solicitud.signal);
          if (error) throw error;
          const filas = (data ?? []).map((fila: Record<string, unknown>) => ({
            ...convertirEntrevista(fila), responsable: String(fila.responsable),
          }));
          if (!solicitud.signal.aborted) setResultado({ clave, filas });
        } catch (error) {
          if (!solicitud.signal.aborted) setResultado({ clave, filas: [], error: mensajeError(error) });
        }
      })();
    }, 200);
    return () => { clearTimeout(timer); solicitud.abort(); };
  }, [busqueda, clave, pagina, grado]);

  useEffect(() => {
    if (!idDetalle) return;
    const solicitud = new AbortController();
    void cargarDetalle(idDetalle, solicitud.signal).then(item => {
      if (!solicitud.signal.aborted) setDetalle({ clave: claveDetalle, item });
    }).catch(error => {
      if (!solicitud.signal.aborted) setDetalle({ clave: claveDetalle, error: mensajeError(error) });
    });
    return () => solicitud.abort();
  }, [idDetalle, claveDetalle, reintento]);

  function abrir(id: string, tipo: Panel["tipo"]) {
    setPanel(actual => actual?.id === id && actual.tipo === tipo ? undefined : { id, tipo });
  }

  async function descargar(id: string) {
    setDescarga(id);
    setErrorDescarga("");
    try { await onDescargar(await cargarDetalle(id)); }
    catch (error) { setErrorDescarga(mensajeError(error)); }
    finally { setDescarga(undefined); }
  }

  const actual = resultado?.clave === clave ? resultado : undefined;
  const filas = actual?.filas.slice(0, TAMANO_PAGINA) ?? [];
  const detalleActual = detalle?.clave === claveDetalle ? detalle : undefined;

  return (
    <section className="panel en-section" aria-labelledby="equipo-admision-titulo">
      <h2 id="equipo-admision-titulo">Entrevistas del equipo</h2>
      <label className="en-field">
        Buscar entrevistas
        <input type="search" maxLength={150} placeholder="Nombre del aspirante o del orientador"
          value={busqueda} onChange={e => { setBusqueda(e.target.value); setPagina(0); setPanel(undefined); }} />
      </label>
      <label className="en-field">
        Grado
        <select value={grado} onChange={evento => {
          onGrado(evento.target.value); setPagina(0); setPanel(undefined);
        }}>
          <option value="">Todos los grados</option>
          {GRADOS.map(({ valor, nombre }) => <option key={valor} value={valor}>{nombre}</option>)}
        </select>
      </label>
      {!supabase && <p role="alert">No hay conexión con Supabase.</p>}
      {supabase && !actual && <p role="status">Consultando entrevistas…</p>}
      {errorDescarga && <p role="alert">{errorDescarga}</p>}
      {actual?.error && <p role="alert">{actual.error} <button type="button" className="text-button"
        onClick={() => setReintento(valor => valor + 1)}>Reintentar</button></p>}
      {actual && !actual.error && (filas.length ? (
        <div className="en-table-wrap">
          <table className="en-table">
            <thead><tr><th scope="col">Aspirante</th><th scope="col">Observaciones</th><th scope="col">Condiciones registradas</th>
              <th scope="col">Clasificación interna</th><th scope="col">Estado</th></tr></thead>
            <tbody>{filas.map(item => {
              const abierto = panel?.id === item.id ? panel.tipo : undefined;
              const observacionesId = `equipo-observaciones-${item.id}`;
              const vistaId = `equipo-vista-previa-${item.id}`;
              return <Fragment key={item.id}>
                <tr>
                  <td>
                    <strong className={item.clasificacion ? `en-class-label en-class-name en-class-${item.clasificacion}` : undefined}>{item.datos.nombre}</strong>
                    <small>Grado {item.datos.grado}{item.datos.grupo ? ` ${item.datos.grupo}` : ""} · {item.datos.ingreso}</small>
                    <small>{item.datos.fecha} · {item.responsable}</small>
                    {puedeBorrar && <button type="button" className="en-secondary en-danger" onClick={() => onBorrar(item)}>Eliminar entrevista</button>}
                    <BotonesDocumento onVistaPrevia={() => abrir(item.id, "vista-previa")} vistaPreviaId={vistaId}
                      vistaPreviaAbierta={abierto === "vista-previa"} onDescargar={() => { if (!descarga) void descargar(item.id); }} />
                    {descarga === item.id && <small role="status">Preparando PDF…</small>}
                  </td>
                  <td><button type="button" className="en-secondary" aria-expanded={abierto === "observaciones"}
                    aria-controls={abierto === "observaciones" ? observacionesId : undefined}
                    onClick={() => abrir(item.id, "observaciones")}>{abierto === "observaciones" ? "Ocultar observaciones" : "Ver observaciones"}</button></td>
                  <td>{item.condiciones.join(" · ") || "Sin condición especificada"}</td>
                  <td className="en-class-cell">
                    <span className={item.clasificacion ? `en-class-label en-class-${item.clasificacion}` : undefined}>
                      {item.clasificacion ? escalaAdmision[item.clasificacion][0] : "Pendiente de clasificación"}
                    </span>
                    {puedeClasificar(item) && clasificar(item)}
                  </td>
                  <td>
                    {item.archivado ? "En archivo reservado" : item.estado === "Pendiente" ? "Pendiente de decisión" : item.estado}
                    {puedeDecidir && item.estado === "Pendiente" && !item.archivado && <div className="en-actions">
                      <button type="button" className="en-secondary" onClick={() => onDecidir(item, "Admitido")}>Admitir</button>
                      <button type="button" className="en-secondary en-danger" onClick={() => onDecidir(item, "No admitido")}>No admitir</button>
                    </div>}
                    {item.estudianteId && <button type="button" className="en-secondary" onClick={() => onAbrirEstudiante(item.estudianteId!)}>Ver ficha</button>}
                  </td>
                </tr>
                {abierto && <tr className="en-observaciones-row"><td colSpan={5}>
                  <div id={abierto === "observaciones" ? observacionesId : vistaId}>
                    {!detalleActual && <p role="status">Consultando entrevista…</p>}
                    {detalleActual?.error && <p role="alert">{detalleActual.error} <button type="button" className="text-button" onClick={() => {
                      setDetalle(undefined); setReintento(valor => valor + 1);
                    }}>Reintentar</button></p>}
                    {detalleActual?.item && (abierto === "observaciones" ?
                      observaciones(detalleActual.item, `${observacionesId}-contenido`) : vistaPrevia(detalleActual.item))}
                  </div>
                </td></tr>}
              </Fragment>;
            })}</tbody>
          </table>
        </div>
      ) : <p>No se encontraron entrevistas para esta búsqueda.</p>)}
      <div className="en-actions">
        {pagina > 0 && <button type="button" className="en-secondary" onClick={() => { setPanel(undefined); setPagina(valor => valor - 1); }}>Anterior</button>}
        {actual && actual.filas.length > TAMANO_PAGINA && <button type="button" className="en-secondary" onClick={() => { setPanel(undefined); setPagina(valor => valor + 1); }}>Siguiente</button>}
      </div>
    </section>
  );
}

async function cargarDetalle(id: string, signal?: AbortSignal) {
  if (!supabase) throw new Error("No hay conexión con Supabase.");
  const consulta = supabase.rpc("entrevista_equipo_detalle", { p_id: id });
  const { data, error } = await (signal ? consulta.abortSignal(signal) : consulta);
  if (error) throw error;
  if (!data) throw new Error("La entrevista ya no está disponible.");
  return convertirEntrevista(data);
}
