import { supabase } from "./supabase";

export const BUCKET_SOPORTES = "admisiones-soportes";
export const BUCKET_DOCUMENTOS_ESTUDIANTE = "estudiantes-documentos-pdf";
export const BUCKET_PROTOCOLOS = "protocolos-pdf";
const PREFIJO_SOPORTE = "posterior-";
export const LIMITE_PDF_MB = 50;
const BLOQUE_TUS = 6 * 1024 * 1024;
const TAMANO_PAGINA = 100;

export const gruposProtocolos = {
  c: "Coordinación",
  d: "Profesores",
  o: "Orientadores",
} as const;
export type GrupoProtocolo = keyof typeof gruposProtocolos;
const CODIGO_AUDIENCIA = /^(?:todos|c|d|o|cd|co|do|cdo)$/;
const PREFIJO_AUDIENCIA = /^aud\.(todos|c|d|o|cd|co|do|cdo)\./;

function datosProtocolo(nombre: string) {
  const audiencia = PREFIJO_AUDIENCIA.exec(nombre);
  const codigo = audiencia?.[1] ?? "todos";
  const grupos = Object.entries(gruposProtocolos).filter(([grupo]) => codigo.includes(grupo));
  return {
    nombre: audiencia ? nombre.slice(audiencia[0].length) : nombre,
    visibilidad: codigo === "todos" || codigo === "cdo" ? "Todos" : grupos.map(([, etiqueta]) => etiqueta).join(", "),
  };
}

function almacenamiento(bucket: string) {
  if (!supabase) throw new Error("Falta configurar Supabase");
  return supabase.storage.from(bucket);
}

export type DocumentoPdf = {
  objeto: string;
  nombre: string;
  fecha: string | null;
  visibilidad?: string;
  tamano?: number;
};

export async function urlProtocolo(objeto: string) {
  const { data, error } = await almacenamiento(BUCKET_PROTOCOLOS).createSignedUrl(objeto, 900);
  if (error) throw error;
  return data.signedUrl;
}

export async function listarPdf(bucket: string, carpeta: string) {
  const cliente = almacenamiento(bucket);
  const documentos: DocumentoPdf[] = [];
  for (let offset = 0; ; offset += TAMANO_PAGINA) {
    const { data, error } = await cliente.list(carpeta, {
      offset, limit: TAMANO_PAGINA, sortBy: { column: "created_at", order: "desc" },
    });
    if (error) throw error;
    for (const item of data) {
      if (item.id && item.name.includes("--") && item.name.endsWith(".pdf") &&
        (bucket !== BUCKET_SOPORTES || item.name.startsWith(PREFIJO_SOPORTE))) {
        const nombre = item.name.slice(item.name.indexOf("--") + 2);
        const protocolo = bucket === BUCKET_PROTOCOLOS ? datosProtocolo(nombre) : undefined;
        documentos.push({
          objeto: `${carpeta}/${item.name}`,
          nombre: (protocolo?.nombre ?? nombre).replaceAll("_", " "),
          visibilidad: protocolo?.visibilidad,
          fecha: item.updated_at ?? item.created_at,
          tamano: typeof item.metadata?.size === "number" ? item.metadata.size : undefined,
        });
      }
    }
    if (data.length < TAMANO_PAGINA) return documentos;
  }
}

export async function subirPdf(bucket: string, carpeta: string, archivo: File, reemplazo?: string,
  onProgreso?: (porcentaje: number) => void, audiencia?: string) {
  if (!/\.pdf$/i.test(archivo.name) || archivo.size === 0 || archivo.size > LIMITE_PDF_MB * 1024 * 1024) {
    throw new Error(`Selecciona un PDF de hasta ${LIMITE_PDF_MB} MB.`);
  }
  const cabecera = await archivo.slice(0, 1024).text();
  if (!/%PDF-\d\.\d/.test(cabecera)) throw new Error("El archivo seleccionado no es un PDF válido.");
  const nombre = archivo.name.slice(0, -4).normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 120) || "Documento";
  const prefijo = bucket === BUCKET_SOPORTES ? PREFIJO_SOPORTE : "";
  if (bucket === BUCKET_PROTOCOLOS && !reemplazo && (!audiencia || !CODIGO_AUDIENCIA.test(audiencia))) {
    throw new Error("Selecciona quién puede ver el protocolo.");
  }
  const visibilidad = bucket === BUCKET_PROTOCOLOS ? `aud.${audiencia}.` : "";
  const ruta = reemplazo ?? `${carpeta}/${prefijo}${crypto.randomUUID()}--${visibilidad}${nombre}.pdf`;
  if (archivo.size > BLOQUE_TUS) {
    await subirPorPartes(bucket, ruta, archivo, Boolean(reemplazo), onProgreso);
    return;
  }
  const { error } = await almacenamiento(bucket).upload(ruta, archivo, { contentType: "application/pdf", upsert: Boolean(reemplazo) });
  if (error) throw error;
  onProgreso?.(100);
}

export async function subirPorPartes(bucket: string, objeto: string, archivo: File, reemplazar: boolean,
  onProgreso?: (porcentaje: number) => void, tipo = "application/pdf") {
  if (!supabase) throw new Error("Falta configurar Supabase");
  const { data, error } = await supabase.auth.getSession();
  if (error || !data.session) throw new Error("Vuelve a ingresar para subir el archivo.");
  const { Upload } = await import("tus-js-client");
  const url = new URL(import.meta.env.VITE_SUPABASE_URL);
  if (url.hostname.endsWith(".supabase.co")) url.hostname = url.hostname.replace(".supabase.co", ".storage.supabase.co");
  const endpoint = new URL("/storage/v1/upload/resumable", url).href;
  return new Promise<void>((resolve, reject) => {
    const subida = new Upload(archivo, {
      endpoint, chunkSize: BLOQUE_TUS, uploadDataDuringCreation: true, storeFingerprintForResuming: false,
      retryDelays: [0, 1000, 3000, 5000, 10000],
      headers: {
        authorization: `Bearer ${data.session.access_token}`,
        apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
        "x-upsert": String(reemplazar),
      },
      metadata: { bucketName: bucket, objectName: objeto, contentType: tipo, cacheControl: "0" },
      onProgress: (enviados, total) => onProgreso?.(Math.round(enviados * 100 / total)),
      onError: reject,
      onSuccess: () => resolve(),
    });
    subida.start();
  });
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

export async function permisosDocumentosPdf(bucket: string, carpeta: string) {
  if (!supabase) throw new Error("Falta configurar Supabase");
  const { data, error } = await supabase.rpc("permisos_documentos_pdf", { p_bucket: bucket, p_carpeta: carpeta });
  if (error) throw error;
  return data as { solo_propios: boolean; propios: string[] };
}

export async function eliminarPdfPropio(bucket: string, objeto: string) {
  const { data, error } = await almacenamiento(bucket).remove([objeto]);
  if (error) throw error;
  if (!data.some(item => item.name === objeto)) {
    throw new Error("El archivo ya no está disponible o tu cuenta no puede eliminarlo.");
  }
}

export async function retirarSoportesPosteriores(entrevistaId: string) {
  return retirarDocumentos(BUCKET_SOPORTES, entrevistaId);
}

export async function retirarDocumentos(bucket: string, carpeta: string) {
  const soportes = await listarPdf(bucket, carpeta);
  for (let inicio = 0; inicio < soportes.length; inicio += TAMANO_PAGINA) {
    const { error } = await almacenamiento(bucket).remove(
      soportes.slice(inicio, inicio + TAMANO_PAGINA).map(item => item.objeto),
    );
    if (error) throw error;
  }
}
