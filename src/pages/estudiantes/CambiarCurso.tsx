import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { supabase } from "../../lib/supabase";
import { etiquetaCurso, mensajeError, type Matricula } from "./modelos";
import SelectorCurso from "./SelectorCurso";

export default function CambiarCurso({ matricula, nombreEstudiante, onCancelar, onGuardado }: {
  matricula: Matricula;
  nombreEstudiante: string;
  onCancelar: () => void;
  onGuardado: () => void;
}) {
  const dialogo = useRef<HTMLDialogElement>(null);
  const [curso, setCurso] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (dialogo.current && !dialogo.current.open) dialogo.current.showModal();
  }, []);

  async function guardar(evento: FormEvent) {
    evento.preventDefault();
    if (!supabase || ocupado || !curso) return;
    setOcupado(true); setError("");
    try {
      const { error: fallo } = await supabase.rpc("cambiar_curso_matricula", {
        p_matricula: matricula.id, p_curso: curso,
        p_grado_actual: matricula.grado, p_seccion_actual: matricula.seccion,
      });
      if (fallo) throw fallo;
      onGuardado();
    } catch (fallo) {
      setError(mensajeError(fallo));
    } finally {
      setOcupado(false);
    }
  }

  return <dialog ref={dialogo} className="estudiantes-dialogo-curso" aria-labelledby="titulo-cambiar-curso"
    onCancel={evento => { evento.preventDefault(); if (!ocupado) onCancelar(); }}>
    <form className="estudiantes-formulario" onSubmit={guardar}>
      <h2 id="titulo-cambiar-curso">Cambiar curso de {nombreEstudiante}</h2>
      <p>Curso actual · {etiquetaCurso(matricula.grado, matricula.seccion)} · {matricula.anio_lectivo}</p>
      <SelectorCurso anio={matricula.anio_lectivo} cursoId={curso} onChange={setCurso} ocupado={ocupado} />
      {error && <p role="alert" className="estudiantes-error">{error}</p>}
      <div className="estudiantes-acciones">
        <button type="submit" className="primary-button" disabled={ocupado || !curso}>{ocupado ? "Guardando…" : "Guardar curso"}</button>
        <button type="button" className="acceso-secundario" disabled={ocupado} onClick={onCancelar}>Cancelar</button>
      </div>
    </form>
  </dialog>;
}
