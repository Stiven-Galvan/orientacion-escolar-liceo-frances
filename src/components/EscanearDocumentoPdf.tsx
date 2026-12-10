import { useState } from "react";
import { escanearPdf } from "../lib/escanearPdf";

export default function EscanearDocumentoPdf({ ocupado, onPdf }: {
  ocupado: boolean;
  onPdf: (archivo: File) => Promise<boolean>;
}) {
  const [paginas, setPaginas] = useState<File[]>([]);
  const [titulo, setTitulo] = useState("");
  const [preparando, setPreparando] = useState(false);
  const [error, setError] = useState("");
  const bloqueado = preparando || ocupado;

  function agregar(archivos: FileList | null) {
    const nuevas = Array.from(archivos ?? []);
    if (paginas.length + nuevas.length > 30) { setError("Puedes incluir hasta 30 páginas por escaneo."); return; }
    setPaginas(prev => [...prev, ...nuevas]);
    setError("");
  }

  async function guardar() {
    setPreparando(true);
    setError("");
    try {
      const pdf = await escanearPdf(paginas, titulo);
      if (await onPdf(pdf)) { setPaginas([]); setTitulo(""); }
    } catch (fallo) { setError(fallo instanceof Error ? fallo.message : "No se pudo preparar el escaneo."); }
    finally { setPreparando(false); }
  }

  return <details className="documentos-pdf-escaner">
    <summary>Escanear documento</summary>
    <p>Agrega las páginas en el orden en que deben aparecer en el PDF.</p>
    <div className="documentos-pdf-cabecera">
      <label className="documentos-pdf-carga">Tomar foto de una página
        <input type="file" accept="image/*" capture="environment" disabled={bloqueado}
          onChange={evento => { agregar(evento.target.files); evento.target.value = ""; }} />
      </label>
      <label className="documentos-pdf-carga">Elegir imágenes
        <input type="file" accept="image/*" multiple disabled={bloqueado}
          onChange={evento => { agregar(evento.target.files); evento.target.value = ""; }} />
      </label>
    </div>
    {paginas.length > 0 && <>
      <ol>{paginas.map((archivo, indice) => <li key={indice}>{archivo.name}{" "}
        <button type="button" className="acceso-secundario" disabled={bloqueado}
          onClick={() => setPaginas(prev => prev.filter((_, posicion) => posicion !== indice))}>Quitar página {indice + 1}</button>
      </li>)}</ol>
      <label className="documentos-pdf-buscar">Nombre del PDF
        <input value={titulo} maxLength={120} placeholder="Soporte escaneado" disabled={bloqueado}
          onChange={evento => setTitulo(evento.target.value)} />
      </label>
      <button type="button" className="acceso-secundario" disabled={bloqueado}
        onClick={() => void guardar()}>{preparando ? "Preparando PDF…" : "Guardar escaneo como PDF"}</button>
    </>}
    {error && <p role="alert">{error}</p>}
  </details>;
}
