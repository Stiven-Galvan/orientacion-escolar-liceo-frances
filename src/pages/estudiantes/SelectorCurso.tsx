import { useEffect, useState } from "react";
import { supabase } from "../../lib/supabase";
import { GRADOS, mensajeError, etiquetaCurso } from "./modelos";

export type CursoEscolar = { id: string; grado: string; seccion: string };

const ordenGrados = new Map(GRADOS.map(({ valor }, indice) => [valor, indice]));

export default function SelectorCurso({ anio, cursoId, onChange, ocupado }: {
  anio: number;
  cursoId: string;
  onChange: (id: string) => void;
  ocupado: boolean;
}) {
  const [resultado, setResultado] = useState<{ cursos: CursoEscolar[]; error: string } | null>(null);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const cliente = supabase;
    if (!cliente) return;
    const controlador = new AbortController();
    void (async () => {
      const { data, error } = await cliente.from("grupos").select("id,grado,seccion")
        .eq("anio_lectivo", anio).abortSignal(controlador.signal);
      if (controlador.signal.aborted) return;
      if (error) {
        setResultado({ cursos: [], error: mensajeError(error) });
        return;
      }
      const cursos = (data ?? []).filter(({ grado, seccion }) => {
        if (anio !== 2027) return true;
        const unico = ["pre-kinder", "7", "8", "10", "11"].includes(grado);
        return unico ? seccion === "" : seccion === "A" || seccion === "B";
      }).sort((a, b) => (ordenGrados.get(a.grado) ?? 99) - (ordenGrados.get(b.grado) ?? 99)
        || a.seccion.localeCompare(b.seccion, "es-CO"));
      setResultado({ cursos, error: "" });
    })();
    return () => controlador.abort();
  }, [anio, revision]);

  const cursos = resultado?.cursos ?? [];
  const cargando = Boolean(supabase) && resultado === null;
  return <>
    <label>Curso completo
      <select required value={cursoId} disabled={ocupado || cursos.length === 0} onChange={evento => onChange(evento.target.value)}>
        <option value="">{cargando ? "Cargando cursos…" : "Selecciona un curso"}</option>
        {cursos.map(curso => <option key={curso.id} value={curso.id}>{etiquetaCurso(curso.grado, curso.seccion)}</option>)}
      </select>
    </label>
    {!supabase && <p role="alert">La conexión con el catálogo de cursos no está configurada.</p>}
    {resultado?.error && <p role="alert">{resultado.error} <button type="button" className="acceso-secundario" onClick={() => {
      setResultado(null);
      setRevision(valor => valor + 1);
    }}>Reintentar</button></p>}
    {resultado && !resultado.error && !cursos.length && <p role="status">No hay cursos disponibles para {anio}.</p>}
  </>;
}
