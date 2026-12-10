import { useEffect, useState, type ChangeEvent } from "react";
import { BUCKET_PROTOCOLOS, descargarPdfGuardado, gruposProtocolos, eliminarPdfPropio, LIMITE_PDF_MB, listarPdf, permisosDocumentosPdf, subirPdf } from "../lib/archivosPdf";
import type { GrupoProtocolo } from "../lib/archivosPdf";
import { mensajeError } from "../pages/estudiantes/modelos";
import EscanearDocumentoPdf from "./EscanearDocumentoPdf";
import "./DocumentosPdf.css";

const fechaColombia = new Intl.DateTimeFormat("es-CO", { dateStyle: "medium", timeZone: "America/Bogota" });
const normalizar = (texto: string) => texto.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export default function DocumentosPdf({ bucket, carpeta, titulo, descripcion, puedeSubir, buscar = false, escanear = false }: {
  bucket: string;
  carpeta: string;
  titulo: string;
  descripcion?: string;
  puedeSubir: boolean;
  buscar?: boolean;
  escanear?: boolean;
}) {
  const [documentos, setDocumentos] = useState<Awaited<ReturnType<typeof listarPdf>>>();
  const [permisos, setPermisos] = useState<Awaited<ReturnType<typeof permisosDocumentosPdf>>>();
  const [borrando, setBorrando] = useState<string>();
  const [revisar, setRevisar] = useState(0);
  const [busqueda, setBusqueda] = useState("");
  const [cargando, setCargando] = useState(false);
  const [progreso, setProgreso] = useState(0);
  const [descarga, setDescarga] = useState<string>();
  const [errorLista, setErrorLista] = useState("");
  const [avisos, setAvisos] = useState<string[]>([]);
  const [mensaje, setMensaje] = useState("");
  const [audiencia, setAudiencia] = useState<GrupoProtocolo[] | "todos">([]);
  const esProtocolo = bucket === BUCKET_PROTOCOLOS;
  const codigoAudiencia = audiencia === "todos" ? "todos" : [...audiencia].sort().join("");
  const cargaBloqueada = cargando || Boolean(borrando);
  const seleccionarGrupo = (grupo: GrupoProtocolo, marcado: boolean) => {
    setAudiencia(prev => {
      const grupos = prev === "todos" ? Object.keys(gruposProtocolos) as GrupoProtocolo[] : prev;
      return marcado ? [...new Set([...grupos, grupo])] : grupos.filter(actual => actual !== grupo);
    });
  };

  useEffect(() => {
    let vigente = true;
    void listarPdf(bucket, carpeta).then(filas => {
      if (vigente) { setDocumentos(filas); setErrorLista(""); }
    }).catch(error => { if (vigente) setErrorLista(mensajeError(error)); });
    return () => { vigente = false; };
  }, [bucket, carpeta, revisar]);

  async function adjuntar(evento: ChangeEvent<HTMLInputElement>) {
    const archivos = Array.from(evento.target.files ?? []);
    evento.target.value = "";
    await guardar(archivos);
  }

  async function guardar(archivos: File[], reemplazo?: string) {
    if (!puedeSubir || !archivos.length || cargando || borrando) return false;
    setCargando(true);
    setAvisos([]);
    setMensaje("");
    let guardados = 0;
    const fallos: string[] = [];
    for (const archivo of archivos) {
      setProgreso(0);
      try { await subirPdf(bucket, carpeta, archivo, reemplazo, setProgreso, codigoAudiencia); guardados += 1; }
      catch (error) { fallos.push(`${archivo.name} · ${mensajeError(error)}`); }
    }
    setAvisos(fallos);
    if (guardados) {
      setMensaje(reemplazo ? "PDF reemplazado." : guardados === 1 ? "Se guardó 1 PDF." : `Se guardaron ${guardados} PDF.`);
      setRevisar(valor => valor + 1);
    }
    setCargando(false);
    return guardados === archivos.length;
  }

  async function descargar(objeto: string, nombre: string) {
    if (descarga) return;
    setDescarga(objeto);
    try { await descargarPdfGuardado(bucket, objeto, nombre); }
    catch (error) { setAvisos([mensajeError(error)]); }
    finally { setDescarga(undefined); }
  }

  useEffect(() => {
    if (!puedeSubir) return;
    let vigente = true;
    void permisosDocumentosPdf(bucket, carpeta).then(resultado => {
      if (vigente) setPermisos(resultado);
    }).catch(error => {
      if (vigente) setAvisos([mensajeError(error)]);
    });
    return () => { vigente = false; };
  }, [bucket, carpeta, revisar, puedeSubir]);

  async function eliminar(objeto: string, nombre: string) {
    if (cargando || borrando || !permisos?.propios.includes(objeto)) return;
    if (!window.confirm(`¿Eliminar definitivamente el PDF «${nombre}»?`)) return;
    setBorrando(objeto);
    setMensaje("");
    setAvisos([]);
    try {
      await eliminarPdfPropio(bucket, objeto);
      setDocumentos(prev => prev?.filter(item => item.objeto !== objeto));
      setMensaje("PDF eliminado.");
    } catch (error) { setAvisos([mensajeError(error)]); }
    finally {
      setBorrando(undefined);
      setRevisar(valor => valor + 1);
    }
  }

  const visibles = documentos?.filter(item => normalizar(item.nombre).includes(normalizar(busqueda.trim())));
  return <section className="documentos-pdf">
    <header className="documentos-pdf-cabecera">
      <div><h3>{titulo}</h3>{descripcion && <p>{descripcion}</p>}</div>
      {puedeSubir && !esProtocolo && <label className="documentos-pdf-carga">
        Seleccionar PDF
        <input type="file" multiple accept="application/pdf,.pdf" disabled={cargando || Boolean(borrando)} onChange={evento => void adjuntar(evento)} />
        <small>Hasta {LIMITE_PDF_MB} MB por archivo</small>
      </label>}
    </header>
    {puedeSubir && esProtocolo && <fieldset className="documentos-pdf-audiencia" disabled={cargaBloqueada}>
      <legend>¿Quién puede ver los PDF que vas a subir?</legend>
      <div className="documentos-pdf-grupos">
        <label><input type="checkbox" checked={audiencia === "todos"} onChange={evento => {
          setAudiencia(evento.target.checked ? "todos" : []);
        }} /> Todos</label>
        {Object.entries(gruposProtocolos).map(([grupo, etiqueta]) => <label key={grupo}>
          <input type="checkbox" checked={audiencia === "todos" || audiencia.includes(grupo as GrupoProtocolo)}
            onChange={evento => seleccionarGrupo(grupo as GrupoProtocolo, evento.target.checked)} /> {etiqueta}
        </label>)}
      </div>
      <p>Superadministración y superdesarrollo tienen acceso a todos los protocolos.</p>
      <label className="documentos-pdf-carga">Seleccionar PDF para publicar
        <input type="file" multiple accept="application/pdf,.pdf" disabled={!codigoAudiencia || cargaBloqueada}
          onChange={evento => void adjuntar(evento)} />
        <small>{codigoAudiencia ? `Hasta ${LIMITE_PDF_MB} MB por archivo` : "Selecciona al menos un grupo para adjuntar PDF."}</small>
      </label>
    </fieldset>}
    {puedeSubir && escanear && <EscanearDocumentoPdf ocupado={cargando || Boolean(borrando)} onPdf={archivo => guardar([archivo])} />}
    {buscar && <label className="documentos-pdf-buscar">Buscar protocolos
      <input type="search" value={busqueda} onChange={evento => setBusqueda(evento.target.value)} placeholder="Nombre del documento" />
    </label>}
    {cargando && <p role="status">Subiendo PDF… {progreso}%</p>}
    {mensaje && <p role="status">{mensaje}</p>}
    {avisos.length > 0 && <ul role="alert">{avisos.map((aviso, indice) => <li key={indice}>{aviso}</li>)}</ul>}
    {errorLista && <p role="alert">{errorLista} <button type="button" className="acceso-secundario"
      onClick={() => { setErrorLista(""); setRevisar(valor => valor + 1); }}>Reintentar</button></p>}
    {!documentos && !errorLista && <p role="status">Consultando archivos…</p>}
    {visibles?.length === 0 && <p>{busqueda.trim() ? "No hay PDF con ese nombre." : "Aún no hay PDF adjuntos."}</p>}
    {visibles && visibles.length > 0 && <ul className="documentos-pdf-lista">
      {visibles.map(item => <li key={item.objeto}>
        <div><strong>{item.nombre}</strong>{item.fecha && <small>{fechaColombia.format(new Date(item.fecha))}</small>}
          {puedeSubir && item.visibilidad && <small>Visibilidad · {item.visibilidad}</small>}</div>
        <div className="documentos-pdf-acciones">
        {puedeSubir && escanear && permisos && (!permisos.solo_propios || permisos.propios.includes(item.objeto)) && <label className="documentos-pdf-carga">Reemplazar PDF
          <input type="file" accept="application/pdf,.pdf" disabled={cargando || Boolean(borrando)} aria-label={`Reemplazar ${item.nombre}`}
            onChange={evento => {
              const archivo = evento.target.files?.[0];
              evento.target.value = "";
              if (archivo && window.confirm(`¿Reemplazar «${item.nombre}»? Se conservará el nombre del adjunto.`)) {
                void guardar([archivo], item.objeto);
              }
            }} />
        </label>}
        <button type="button" className="acceso-secundario" disabled={Boolean(descarga)} onClick={() => void descargar(item.objeto,item.nombre)}
          aria-label={`Descargar ${item.nombre}`}>{descarga === item.objeto ? "Descargando…" : "Descargar PDF"}</button>
        {puedeSubir && permisos?.propios.includes(item.objeto) && <button type="button"
          className="acceso-secundario documentos-pdf-eliminar" disabled={cargando || Boolean(borrando)}
          aria-label={`Eliminar ${item.nombre}`} onClick={() => void eliminar(item.objeto, item.nombre)}>
          {borrando === item.objeto ? "Eliminando…" : "Eliminar PDF"}
        </button>}
        </div>
      </li>)}
    </ul>}
  </section>;
}
