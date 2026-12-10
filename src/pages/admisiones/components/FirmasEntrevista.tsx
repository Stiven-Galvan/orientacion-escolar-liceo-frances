import { useEffect, useRef, useState } from "react";
import type { FormEvent, PointerEvent } from "react";

export type Firma = {
  nombre: string;
  documento: string;
  imagen: string;
  aceptacion: boolean;
  fecha: string;
};

export type Firmas = {
  orientador: Firma;
  acudiente: Firma;
  segundoAcudiente?: Firma;
  formato?: "admision_v2";
  adjunto?: "tarjeta_profesional" | "soporte_anterior";
};

type Props = {
  nombreOrientador: string;
  inicial: Firmas | null;
  aspirantes?: string[];
  tarjetaProfesional: string;
  onTarjetaProfesional: (valor: string) => void;
  onContinuar: (firmas: Firmas) => void;
  onVolver: () => void;
};

function firmaVacia(nombre = ""): Firma {
  return { nombre, documento: "", imagen: "", aceptacion: false, fecha: "" };
}

function LienzoFirma({ persona, imagenInicial, onChange }: {
  persona: string;
  imagenInicial: string;
  onChange: (imagen: string) => void;
}) {
  const lienzo = useRef<HTMLCanvasElement>(null);
  const puntero = useRef<number | null>(null);

  const [imagenGuardada] = useState(imagenInicial);
  useEffect(() => {
    if (!imagenGuardada) return;
    const imagen = new Image();
    imagen.onload = () => {
      const canvas = lienzo.current;
      if (canvas) canvas.getContext("2d")?.drawImage(imagen, 0, 0, canvas.width, canvas.height);
    };
    imagen.src = imagenGuardada;
    return () => { imagen.onload = null; };
  }, [imagenGuardada]);

  function punto(evento: globalThis.PointerEvent, canvas: HTMLCanvasElement) {
    const rect = canvas.getBoundingClientRect();
    return [
      ((evento.clientX - rect.left) / rect.width) * canvas.width,
      ((evento.clientY - rect.top) / rect.height) * canvas.height,
    ] as const;
  }

  function iniciar(evento: PointerEvent<HTMLCanvasElement>) {
    if (puntero.current !== null || (evento.pointerType === "mouse" && evento.button !== 0)) return;
    const canvas = evento.currentTarget;
    const contexto = canvas.getContext("2d");
    if (!contexto) return;

    evento.preventDefault();
    canvas.setPointerCapture(evento.pointerId);
    puntero.current = evento.pointerId;
    const [x, y] = punto(evento.nativeEvent, canvas);
    contexto.strokeStyle = "#173c3a";
    contexto.lineWidth = 2.5;
    contexto.lineCap = "round";
    contexto.lineJoin = "round";
    contexto.beginPath();
    contexto.moveTo(x, y);
    contexto.lineTo(x + 0.1, y);
    contexto.stroke();
  }

  function mover(evento: PointerEvent<HTMLCanvasElement>) {
    if (puntero.current !== evento.pointerId) return;
    const canvas = evento.currentTarget;
    const contexto = canvas.getContext("2d");
    if (!contexto) return;

    const muestras = evento.nativeEvent.getCoalescedEvents?.();
    for (const muestra of muestras?.length ? muestras : [evento.nativeEvent]) {
      contexto.lineTo(...punto(muestra, canvas));
    }
    contexto.stroke();
    contexto.beginPath();
    contexto.moveTo(...punto(evento.nativeEvent, canvas));
  }

  function finalizar(evento: PointerEvent<HTMLCanvasElement>) {
    if (puntero.current !== evento.pointerId) return;
    puntero.current = null;
    onChange(evento.currentTarget.toDataURL("image/png"));
  }

  function limpiar() {
    const canvas = lienzo.current;
    if (!canvas) return;
    puntero.current = null;
    canvas.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height);
    onChange("");
  }

  return (
    <details className="en-section" open={imagenInicial ? true : undefined}>
      <summary>Firmar en pantalla (opcional)</summary>
      <canvas
        ref={lienzo}
        className="en-signature-canvas"
        width={600}
        height={200}
        aria-label={`Área de firma de ${persona}`}
        onPointerDown={iniciar}
        onPointerMove={mover}
        onPointerUp={finalizar}
        onPointerCancel={finalizar}
        onLostPointerCapture={finalizar}
      />
      <button type="button" className="text-button" onClick={limpiar}>Borrar trazo</button>
    </details>
  );
}

function CamposAcudiente({ titulo, acudiente, setAcudiente, aspirantes, imagenInicial }: {
  titulo: string;
  acudiente: Firma;
  setAcudiente: (firma: Firma) => void;
  aspirantes?: string[];
  imagenInicial: string;
}) {
  return (
    <fieldset className="en-signature-card">
          <legend>{titulo}</legend>
          <label className="en-field">
            Nombre completo *
            <input required minLength={2} maxLength={180} value={acudiente.nombre}
              onChange={e => setAcudiente({ ...acudiente, nombre: e.target.value, aceptacion: false, fecha: "" })} />
          </label>
          <label className="en-field en-section">
            Documento de identidad *
            <input required minLength={3} maxLength={40} value={acudiente.documento}
              onChange={e => setAcudiente({ ...acudiente, documento: e.target.value, aceptacion: false, fecha: "" })} />
          </label>
          <label className="en-signature-consent">
            <input required type="checkbox" checked={acudiente.aceptacion} onChange={e => setAcudiente({
              ...acudiente,
              aceptacion: e.target.checked,
              fecha: e.target.checked ? new Date().toISOString() : "",
            })} />
            {aspirantes ? `Acepto el contenido de la entrevista de admisión de ${aspirantes.join(" y ")}.` :
              "Acepto el contenido de la entrevista de admisión."}
          </label>
          <LienzoFirma persona={titulo} imagenInicial={imagenInicial}
            onChange={imagen => setAcudiente({ ...acudiente, imagen })} />
    </fieldset>
  );
}

export default function FirmasEntrevista({ nombreOrientador, inicial, aspirantes, tarjetaProfesional, onTarjetaProfesional, onContinuar, onVolver }: Props) {
  const [orientador, setOrientador] = useState(() => ({
    ...firmaVacia(nombreOrientador),
    imagen: inicial?.orientador.nombre === nombreOrientador ? inicial.orientador.imagen : "",
  }));
  const [acudiente, setAcudiente] = useState(() => inicial?.acudiente ?? firmaVacia());
  const [segundo, setSegundo] = useState(() => inicial?.segundoAcudiente ?? firmaVacia());
  const [segundoHabilitado, setSegundoHabilitado] = useState(Boolean(inicial?.segundoAcudiente));
  const [error, setError] = useState("");

  function continuar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    const nombre = acudiente.nombre.trim();
    const documento = acudiente.documento.trim();
    if (nombre.length < 2 || documento.length < 3 || !acudiente.aceptacion) {
      setError("Completa el nombre y documento del acudiente y marca «Acepto».");
      return;
    }
    const nombreSegundo = segundo.nombre.trim();
    const documentoSegundo = segundo.documento.trim();
    if (segundoHabilitado && (nombreSegundo.length < 2 || documentoSegundo.length < 3 || !segundo.aceptacion)) {
      setError("Completa los datos del segundo acudiente y marca su aceptación.");
      return;
    }
    if (segundoHabilitado && documentoSegundo.toUpperCase() === documento.toUpperCase()) {
      setError("El segundo acudiente debe tener un documento de identidad distinto.");
      return;
    }
    onContinuar({ formato: "admision_v2", orientador, acudiente: { ...acudiente, nombre, documento },
      segundoAcudiente: segundoHabilitado ? { ...segundo, nombre: nombreSegundo, documento: documentoSegundo } : undefined });
  }

  return (
    <form className="panel en-section" onSubmit={continuar}>
      <h2>Orientador y aceptación del acudiente</h2>
      <p>El PDF deja espacio para firmar a mano.</p>
      <label className="en-signature-consent">
        <input type="checkbox" checked={segundoHabilitado} onChange={evento => setSegundoHabilitado(evento.target.checked)} />
        Agregar segundo acudiente (opcional)
      </label>
      <div className="en-signatures-grid">
        <fieldset className="en-signature-card">
          <legend>Información del orientador</legend>
          <p><strong>{nombreOrientador}</strong></p>
          <LienzoFirma persona="orientación" imagenInicial={inicial?.orientador.nombre === nombreOrientador ? inicial.orientador.imagen : ""}
            onChange={imagen => setOrientador(actual => ({ ...actual, imagen }))} />
          <label className="en-field en-section">
            Número de tarjeta profesional
            <input type="text" maxLength={40} value={tarjetaProfesional}
              onChange={evento => onTarjetaProfesional(evento.target.value)} />
          </label>
        </fieldset>
        <CamposAcudiente titulo="Padre, madre o acudiente" acudiente={acudiente} setAcudiente={setAcudiente}
          aspirantes={aspirantes} imagenInicial={inicial?.acudiente?.imagen ?? ""} />
        {segundoHabilitado && <CamposAcudiente titulo="Segundo acudiente" acudiente={segundo} setAcudiente={setSegundo}
          aspirantes={aspirantes} imagenInicial={segundo.imagen} />}
      </div>
      {error && <p className="en-warning en-section" role="alert">{error}</p>}
      <div className="en-actions en-section">
        <button type="submit" className="primary-button">Continuar</button>
        <button type="button" className="en-secondary" onClick={onVolver}>Volver y editar entrevista</button>
      </div>
    </form>
  );
}
