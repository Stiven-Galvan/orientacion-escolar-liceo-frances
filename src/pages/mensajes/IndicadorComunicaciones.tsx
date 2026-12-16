import { useEffect, useState } from "react";
import { supabase } from "../../lib/supabase";

export default function IndicadorComunicaciones({ usuario, onAbrir }: { usuario: string; onAbrir: () => void }) {
  const [pendientes, setPendientes] = useState({ mensajes: 0, cambios: 0 });
  useEffect(() => {
    if (!supabase) return;
    const db = supabase;
    let vigente = true;
    async function consultar() {
      const visto = Number(localStorage.getItem("actividad-equipo-leida:" + usuario) || 0);
      const [mensajes, cambios] = await Promise.all([
        db.from("mensajes_equipo").select("id", { count: "exact", head: true })
          .eq("destinatario", usuario).is("leido_en", null),
        db.from("actividad_equipo").select("id", { count: "exact", head: true })
          .neq("actor_id", usuario).gt("id", visto),
      ]);
      if (vigente && !mensajes.error && !cambios.error) {
        setPendientes({ mensajes: mensajes.count ?? 0, cambios: cambios.count ?? 0 });
      }
    }
    const refrescar = () => { if (!document.hidden) void consultar(); };
    refrescar();
    const id = window.setInterval(refrescar, 10000);
    window.addEventListener("comunicaciones-vistas", refrescar);
    return () => {
      vigente = false;
      window.clearInterval(id);
      window.removeEventListener("comunicaciones-vistas", refrescar);
    };
  }, [usuario]);
  const total = pendientes.mensajes + pendientes.cambios;
  return <button type="button" className="acceso-secundario com-indicador"
    aria-label={`Buzón y mensajes: ${pendientes.mensajes} mensajes sin leer y ${pendientes.cambios} cambios nuevos`}
    title="Buzón y mensajes" onClick={onAbrir}>
    <span aria-hidden="true">✉</span>{total > 0 && <b aria-hidden="true">{total > 99 ? "99+" : total}</b>}
  </button>;
}
