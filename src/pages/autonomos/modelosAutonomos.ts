import { subirPorPartes } from "../../lib/archivosPdf";
import { supabase } from '../../lib/supabase';
export const BUCKET_AUTONOMOS='procesos-autonomos';
export const MAX_ARCHIVO=200*1024*1024;
export type RegistroAutonomo={id:string;estudiante_id:string;estudiante_nombre:string;curso:string;observacion:string;version:number;completo:boolean;autor_id:string;autor_nombre:string;creado_en:string;actualizado_en:string;eliminando:boolean;total_archivos?:number;archivos_completos?:number};
export type ArchivoAutonomo={id:string;nombre:string;tipo:string;tamano:number;ruta:string;completo:boolean;retirando:boolean;partes_subidas?:string[]};
export type DetalleAutonomo={registro:RegistroAutonomo;archivos:ArchivoAutonomo[];historial:{id:number;tabla:string;accion:string;actor_nombre:string;fecha:string}[]};
export async function autonomo<T>(accion:string,id:string|null=null,datos:Record<string,unknown>={}):Promise<T>{if(!supabase)throw new Error('Falta conexión con Supabase');const {data,error}=await supabase.rpc('autonomo_flujo',{p_accion:accion,p_id:id,p_datos:datos});if(error)throw error;return data as T;}
const tipos:Record<string,string>={jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',webp:'image/webp',gif:'image/gif',heic:'image/heic',heif:'image/heif',mp4:'video/mp4',webm:'video/webm',mov:'video/quicktime',pdf:'application/pdf'};
export function tipoArchivo(f:File){const punto=f.name.lastIndexOf('.');const tipo=punto>0?tipos[f.name.slice(punto+1).toLowerCase()]:undefined;if(!tipo||f.size<1||f.size>MAX_ARCHIVO||f.name.length>200)throw new Error('Usa fotos JPG, PNG, WEBP, GIF, HEIC/HEIF; videos MP4, WEBM, MOV; o PDF. Máximo 200 MB por archivo y 200 caracteres en el nombre.');if(f.type&&f.type!=='application/octet-stream'&&f.type!==tipo)throw new Error('La extensión y el tipo del archivo no coinciden: '+f.name);return tipo;}
const LIMITE_OBJETO = 20 * 1024 * 1024;
const TAMANO_PARTE = 16 * 1024 * 1024;

function rutasArchivo(archivo: Pick<ArchivoAutonomo, "ruta" | "tamano">) {
  if (archivo.tamano <= LIMITE_OBJETO) return [archivo.ruta];
  return Array.from({ length: Math.ceil(archivo.tamano / TAMANO_PARTE) },
    (_, i) => archivo.ruta + ".parte-" + (i + 1));
}
export async function subirArchivo(id: string, version: number, archivoId: string, file: File) {
  if (!supabase) throw new Error("Falta conexión");
  const tipo = tipoArchivo(file);
  const archivo = await autonomo<ArchivoAutonomo>("reservar_archivo", id, {
    version, id: archivoId, nombre: file.name, tipo, tamano: file.size,
  });
  if (archivo.completo) return;
  const rutas = rutasArchivo(archivo);
  const storage = supabase.storage.from(BUCKET_AUTONOMOS);
  for (const [i, ruta] of rutas.entries()) {
    if (archivo.partes_subidas?.includes(ruta)) continue;
    const parte = rutas.length === 1 ? file : new File(
      [file.slice(i * TAMANO_PARTE, (i + 1) * TAMANO_PARTE, tipo)], file.name, { type: tipo },
    );
    if (parte.size > 6 * 1024 * 1024) {
      await subirPorPartes(BUCKET_AUTONOMOS, ruta, parte, false, undefined, tipo);
    } else {
      const { error } = await storage.upload(ruta, parte, { contentType: tipo, upsert: false });
      if (error) throw error;
    }
  }
  await autonomo("confirmar_archivo", id, { archivo_id: archivo.id });
}
export async function descargarArchivo(archivo: ArchivoAutonomo) {
  if (!supabase) throw new Error("Falta conexión");
  const storage = supabase.storage.from(BUCKET_AUTONOMOS);
  const partes: Blob[] = [];
  for (const ruta of rutasArchivo(archivo)) {
    const { data, error } = await storage.download(ruta);
    if (error || !data) throw error ?? new Error("Archivo no disponible");
    partes.push(data);
  }
  if (partes.reduce((total, parte) => total + parte.size, 0) !== archivo.tamano) {
    throw new Error("El archivo no está completo.");
  }
  return new Blob(partes, { type: archivo.tipo });
}
export async function quitarArchivo(id: string, archivoId: string) {
  if (!supabase) throw new Error("Falta conexión");
  const archivo = await autonomo<ArchivoAutonomo | null>("preparar_borrado_archivo", id, { archivo_id: archivoId });
  if (!archivo) return;
  const { error } = await supabase.storage.from(BUCKET_AUTONOMOS).remove(rutasArchivo(archivo));
  if (error) throw error;
  await autonomo("quitar_archivo", id, { archivo_id: archivoId });
}
export async function eliminarAutonomo(id:string){if(!supabase)throw new Error('Falta conexión');const rutas=await autonomo<string[]>('preparar_eliminacion',id);for(let i=0;i<rutas.length;i+=100){const {error}=await supabase.storage.from(BUCKET_AUTONOMOS).remove(rutas.slice(i,i+100));if(error)throw error;}await autonomo('eliminar',id);}
export const fechaAutonomo=(s:string)=>new Intl.DateTimeFormat('es-CO',{timeZone:'America/Bogota',dateStyle:'medium',timeStyle:'short'}).format(new Date(s));
