import { useEffect, useState } from "react";
import { supabase } from "./supabase";
import { GRADOS, mensajeError, nombreGrado } from "../pages/estudiantes/modelos";

export type Salon = { clave: string; grado: string; seccion: string };

export function claveSalon(grado?: string, grupo?: string) {
  const texto = grado?.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "") ?? "";
  const codigo = ["pre-kinder", "kinder", "transicion"].includes(texto) ? texto : texto.replace(/[^0-9]/g, "");
  const seccion = grupo?.trim().toUpperCase();
  return codigo && seccion ? `${codigo}/${seccion}` : "";
}

export function etiquetaSalon(clave: string) {
  const separador = clave.indexOf("/");
  return `${nombreGrado(clave.slice(0, separador))} ${clave.slice(separador + 1)}`;
}

export function useSalonesAdmision(activo: boolean, revision: number) {
  const [salones, setSalones] = useState<Salon[]>([]);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!supabase || !activo) return;
    const cliente = supabase;
    const solicitud = new AbortController();
    async function consultar() {
      try {
        const { data, error } = await cliente.rpc("salones_admision")
          .abortSignal(solicitud.signal);
        if (solicitud.signal.aborted) return;
        if (error) throw error;
        const orden = GRADOS.map(grado => grado.valor);
        setSalones((data as Salon[]).sort((a,b) => orden.indexOf(a.grado) - orden.indexOf(b.grado)
          || a.seccion.localeCompare(b.seccion,"es",{ numeric: true })));
        setError("");
      } catch (error) { if (!solicitud.signal.aborted) setError(mensajeError(error)); }
    }
    void consultar();
    return () => solicitud.abort();
  }, [activo, revision]);
  return { salones, error };
}
