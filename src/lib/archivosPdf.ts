import { supabase } from "./supabase";

export const BUCKET_SOPORTES = "admisiones-soportes";
export const BUCKET_PROTOCOLOS = "protocolos-pdf";
const PREFIJO_SOPORTE = "posterior-";
const LIMITE_PDF = 20 * 1024 * 1024;
const TAMANO_PAGINA = 100;

function almacenamiento(bucket: string) {
  if (!supabase) throw new Error("Falta configurar Supabase");
  return supabase.storage.from(bucket);
}

export async function listarPdf(bucket: string, carpeta: string) {
  const cliente = almacenamiento(bucket);
  const documentos: { objeto: string; nombre: string; fecha: string | null }[] = [];
  for (let offset = 0; ; offset += TAMANO_PAGINA) {
    const { data, error } = await cliente.list(carpeta, {
      offset, limit: TAMANO_PAGINA, sortBy: { column: "created_at", order: "desc" },
    });
    if (error) throw error;
    for (const item of data) {
      if (item.id && item.name.includes("--") && item.name.endsWith(".pdf") &&
        (bucket !== BUCKET_SOPORTES || item.name.startsWith(PREFIJO_SOPORTE))) {
        documentos.push({
          objeto: `${carpeta}/${item.name}`,
          nombre: item.name.slice(item.name.indexOf("--") + 2).replaceAll("_", " "),
          fecha: item.created_at,
        });
      }
    }
    if (data.length < TAMANO_PAGINA) return documentos;
  }
}

export async function subirPdf(bucket: string, carpeta: string, archivo: File) {
  if (!/\.pdf$/i.test(archivo.name) || archivo.size === 0 || archivo.size > LIMITE_PDF) {
    throw new Error("Selecciona un PDF de hasta 20 MB.");
  }
  const cabecera = await archivo.slice(0, 1024).text();
  if (!/%PDF-\d\.\d/.test(cabecera)) throw new Error("El archivo seleccionado no es un PDF válido.");
  const nombre = archivo.name.slice(0, -4).normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 120) || "Documento";
  const prefijo = bucket === BUCKET_SOPORTES ? PREFIJO_SOPORTE : "";
  const ruta = `${carpeta}/${prefijo}${crypto.randomUUID()}--${nombre}.pdf`;
  const { error } = await almacenamiento(bucket).upload(ruta, archivo, { contentType: "application/pdf", upsert: false });
  if (error) throw error;
}

export async function descargarPdfGuardado(bucket: string, objeto: string, nombre: string) {
  const { data, error } = await almacenamiento(bucket).download(objeto);
  if (error) throw error;
  const url = URL.createObjectURL(data);
  const enlace = document.createElement("a");
  enlace.href = url;
  enlace.download = nombre;
  document.body.appendChild(enlace);
  enlace.click();
  enlace.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function retirarSoportesPosteriores(entrevistaId: string) {
  const soportes = await listarPdf(BUCKET_SOPORTES, entrevistaId);
  for (let inicio = 0; inicio < soportes.length; inicio += TAMANO_PAGINA) {
    const { error } = await almacenamiento(BUCKET_SOPORTES).remove(
      soportes.slice(inicio, inicio + TAMANO_PAGINA).map(item => item.objeto),
    );
    if (error) throw error;
  }
}
