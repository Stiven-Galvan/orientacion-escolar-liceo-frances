import { useEffect, useRef, useState, type ReactNode } from "react";
import { urlProtocolo, type DocumentoPdf } from "../../lib/archivosPdf";
import { Icono } from "./Icono";
import TarjetaProtocolo from "./TarjetaProtocolo";

const fechaColombia = new Intl.DateTimeFormat("es-CO", { dateStyle: "medium", timeZone: "America/Bogota" });
const numero = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 1 });

export default function ProtocoloArchivado({ archivo, acciones }: { archivo: DocumentoPdf; acciones: ReactNode }) {
  const [portada, setPortada] = useState<{ imagen: string; paginas: number }>();
  const [lectura, setLectura] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState("");
  const contenedor = useRef<HTMLDivElement>(null);
  const iframe = useRef<HTMLIFrameElement>(null);
  const titulo = archivo.nombre.slice(0, -4);

  useEffect(() => {
    const nodo = contenedor.current;
    if (!nodo) return;
    let vigente = true;
    let detener: (() => void) | undefined;
    async function prepararPortada() {
      try {
        const [{ GlobalWorkerOptions, getDocument }, { default: workerUrl }, url] = await Promise.all([
          import("pdfjs-dist"),
          import("pdfjs-dist/build/pdf.worker.min.mjs?url"),
          urlProtocolo(archivo.objeto),
        ]);
        if (!vigente) return;
        GlobalWorkerOptions.workerSrc = workerUrl;
        const tarea = getDocument({ url, disableAutoFetch: true, disableStream: true, isEvalSupported: false });
        detener = () => { void tarea.destroy().catch(() => {}); };
        const pdf = await tarea.promise;
        const pagina = await pdf.getPage(1);
        const ventana = pagina.getViewport({ scale: 1 });
        const escala = Math.min(300 / ventana.width, 420 / ventana.height);
        const viewport = pagina.getViewport({ scale: escala });
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.ceil(viewport.width));
        canvas.height = Math.max(1, Math.ceil(viewport.height));
        await pagina.render({ canvas, viewport }).promise;
        if (vigente) setPortada({ imagen: canvas.toDataURL("image/png"), paginas: pdf.numPages });
      } catch {
        // El acceso al documento permanece disponible si el PDF no tiene miniatura.
      } finally { detener?.(); detener = undefined; }
    }
    const observador = new IntersectionObserver(entradas => {
      if (!entradas.some(entrada => entrada.isIntersecting)) return;
      observador.disconnect();
      void prepararPortada();
    }, { rootMargin: "160px" });
    observador.observe(nodo);
    return () => {
      vigente = false;
      observador.disconnect();
      detener?.();
      detener = undefined;
    };
  }, [archivo.objeto]);

  useEffect(() => {
    if (lectura) iframe.current?.scrollIntoView({ block: "start" });
  }, [lectura]);

  async function abrir(otraPestana = false) {
    if (ocupado) return;
    const destino = otraPestana ? window.open("about:blank", "_blank") : null;
    if (otraPestana && !destino) { setError("El navegador bloqueó la nueva pestaña. Puedes leer aquí o descargar el PDF."); return; }
    if (destino) destino.opener = null;
    setOcupado(true);
    setError("");
    try {
      const url = await urlProtocolo(archivo.objeto);
      if (destino) destino.location.replace(url);
      else setLectura(url);
    } catch {
      destino?.close();
      setError("No se pudo abrir el protocolo. Vuelve a intentarlo.");
    } finally { setOcupado(false); }
  }

  const formato = archivo.tamano ? `PDF · ${numero.format(archivo.tamano / (1024 * 1024))} MB` : "PDF";
  return <div ref={contenedor}>
    <TarjetaProtocolo titulo={titulo} portada={portada?.imagen} etiqueta="PROTOCOLO"
      distintivo={archivo.fecha ? fechaColombia.format(new Date(archivo.fecha)) : undefined}
      datos={[
        ...(portada ? [{ etiqueta: "Extensión", valor: `${portada.paginas} ${portada.paginas === 1 ? "página" : "páginas"}` }] : []),
        ...(archivo.visibilidad ? [{ etiqueta: "Visibilidad", valor: archivo.visibilidad }] : []),
        { etiqueta: "Formato", valor: formato },
      ]}
      acciones={<>
        <button type="button" className="pr-boton pr-principal" disabled={ocupado} aria-expanded={Boolean(lectura)}
          onClick={() => lectura ? setLectura("") : void abrir()}><Icono tipo="ojo" />{lectura ? "Cerrar lector" : "Leer protocolo"}</button>
        {acciones}
        <button type="button" className="pr-enlace pr-abrir" disabled={ocupado} onClick={() => void abrir(true)}>
          <Icono tipo="externo" />Abrir en otra pestaña
        </button>
      </>} />
    {error && <p role="alert">{error}</p>}
    {lectura && <iframe ref={iframe} src={lectura} className="pr-pdf pr-lector-subido" title={`Protocolo · ${titulo}`} />}
  </div>;
}
