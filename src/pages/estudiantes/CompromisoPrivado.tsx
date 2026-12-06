import { useEffect, useState } from "react";
import { supabase } from "../../lib/supabase";
import { mensajeError } from "./modelos";
import "./Estudiantes.css";

type Tipo = "" | "academico" | "convivencial" | "ambos";
type Compromiso = { compromiso: Tipo; motivo: string };
const TIPOS = {
  "": "Sin recomendación",
  academico: "Compromiso académico",
  convivencial: "Compromiso convivencial",
  ambos: "Compromiso académico y convivencial",
};

export default function CompromisoPrivado({ entidad, id, puedeEditar }: {
  entidad: "estudiante" | "entrevista";
  id: string;
  puedeEditar: boolean;
}) {
  const tabla = entidad === "estudiante" ? "estudiantes_seguimiento_privado" : "entrevistas_compromiso_privado";
  const llave = entidad === "estudiante" ? "estudiante_id" : "entrevista_id";
  const [guardado, setGuardado] = useState<Compromiso>();
  const [edicion, setEdicion] = useState<Compromiso>();
  const [error, setError] = useState("");
  const [mensaje, setMensaje] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [reintento, setReintento] = useState(0);

  useEffect(() => {
    if (!supabase) return;
    const solicitud = new AbortController();
    void Promise.resolve(supabase.from(tabla).select("compromiso,motivo").eq(llave,id)
      .abortSignal(solicitud.signal).maybeSingle()).then(({ data, error }) => {
      if (solicitud.signal.aborted) return;
      if (error) setError(mensajeError(error));
      else setGuardado({ compromiso: (data?.compromiso ?? "") as Tipo, motivo: data?.motivo ?? "" });
    }).catch(fallo => { if (!solicitud.signal.aborted) setError(mensajeError(fallo)); });
    return () => solicitud.abort();
  }, [tabla, llave, id, reintento]);

  async function guardar() {
    if (!supabase || !edicion || ocupado || !puedeEditar) return;
    const motivo = edicion.compromiso ? edicion.motivo.trim() : "";
    if (edicion.compromiso && !motivo) { setError("Explica el motivo de la recomendación."); return; }
    setOcupado(true);
    setError("");
    try {
      const { error } = await supabase.from(tabla).upsert({
        [llave]: id, compromiso: edicion.compromiso || null, motivo: motivo || null,
      });
      if (error) throw error;
      setGuardado({ compromiso: edicion.compromiso, motivo });
      setEdicion(undefined);
      setMensaje("Recomendación privada guardada.");
    } catch (fallo) { setError(mensajeError(fallo)); }
    finally { setOcupado(false); }
  }

  return <section className="compromiso-privado">
    <h3>Recomendación privada de compromiso</h3>
    {error && <p role="alert">{error} {!guardado && <button type="button" className="acceso-secundario" onClick={() => {
      setError(""); setReintento(valor => valor + 1);
    }}>Reintentar</button>}</p>}
    {!guardado && !error && <p role="status">Consultando recomendación…</p>}
    {mensaje && <p role="status">{mensaje}</p>}
    {guardado && (edicion ? <form onSubmit={event => { event.preventDefault(); void guardar(); }}>
      <label className="compromiso-privado-campo">Tipo de compromiso
        <select value={edicion.compromiso} disabled={ocupado} onChange={event => {
          setEdicion({ ...edicion, compromiso: event.target.value as Tipo });
        }}>{Object.entries(TIPOS).map(([valor, nombre]) => <option key={valor} value={valor}>{nombre}</option>)}</select>
      </label>
      {edicion.compromiso && <label className="compromiso-privado-campo">Motivo de la recomendación
        <textarea required maxLength={2000} rows={4} value={edicion.motivo} disabled={ocupado}
          onChange={event => setEdicion({ ...edicion, motivo: event.target.value })} />
      </label>}
      <div className="estudiantes-acciones">
        <button type="submit" className="primary-button" disabled={ocupado}>Guardar recomendación</button>
        <button type="button" className="acceso-secundario" disabled={ocupado} onClick={() => { setEdicion(undefined); setError(""); }}>Cancelar</button>
      </div>
    </form> : <>
      <p><strong>{TIPOS[guardado.compromiso]}</strong></p>
      {guardado.motivo && <p className="compromiso-privado-motivo">{guardado.motivo}</p>}
      {puedeEditar && <button type="button" className="acceso-secundario" onClick={() => {
        setMensaje(""); setEdicion(guardado);
      }}>{guardado.compromiso ? "Editar recomendación" : "Agregar recomendación"}</button>}
    </>)}
  </section>;
}
