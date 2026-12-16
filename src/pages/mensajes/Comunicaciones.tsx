import { useEffect, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { supabase } from "../../lib/supabase";
import { mensajeError } from "../estudiantes/modelos";
import { nombresRol } from "../../types/perfil";
import type { Perfil, Rol } from "../../types/perfil";
import "./Comunicaciones.css";

type Contacto = { id: string; nombre: string; rol: Rol };
type Mensaje = { id: number; remitente: string; destinatario: string; texto: string; fecha: string; leido_en: string | null };
type Actividad = { id: number; actor_nombre: string; modulo: string; accion: "INSERT" | "UPDATE" | "DELETE"; fecha: string };
const acciones = { INSERT: "creó un registro", UPDATE: "editó un registro", DELETE: "eliminó un registro" };
const fecha = new Intl.DateTimeFormat("es-CO", { dateStyle: "short", timeStyle: "short", timeZone: "America/Bogota" });

export default function Comunicaciones({ perfil, remisiones }: { perfil: Perfil; remisiones: ReactNode }) {
  const [vista, setVista] = useState("chat");
  const [contactos, setContactos] = useState<Contacto[]>([]);
  const [seleccion, setSeleccion] = useState("");
  const [buscar, setBuscar] = useState("");
  const [mensajes, setMensajes] = useState<Mensaje[]>([]);
  const [anteriores, setAnteriores] = useState<Mensaje[]>([]);
  const [noLeidos, setNoLeidos] = useState<string[]>([]);
  const [actividad, setActividad] = useState<Actividad[]>([]);
  const [texto, setTexto] = useState("");
  const [error, setError] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [revision, setRevision] = useState(0);
  const usuario = perfil.auth_user_id;
  const clave = "actividad-equipo-leida:" + usuario;
  const [visto, setVisto] = useState(() => Number(localStorage.getItem(clave) || 0));

  useEffect(() => {
    if (!supabase) return;
    const db = supabase;
    let vigente = true;
    async function consultar() {
      const [directorio, pendientes, cambios] = await Promise.all([
        db.rpc("contactos_mensajes"),
        db.from("mensajes_equipo").select("remitente").eq("destinatario", usuario).is("leido_en", null),
        db.from("actividad_equipo").select("id,actor_nombre,modulo,accion,fecha").neq("actor_id", usuario).order("id", { ascending: false }).limit(50),
      ]);
      if (!vigente) return;
      if (directorio.error || pendientes.error || cambios.error) {
        setError(mensajeError(directorio.error ?? pendientes.error ?? cambios.error));
        return;
      }
      setContactos(directorio.data as Contacto[]);
      setNoLeidos(pendientes.data.map(item => item.remitente));
      setActividad(cambios.data as Actividad[]);
    }
    void consultar();
    const id = window.setInterval(() => { if (!document.hidden) void consultar(); }, 8000);
    return () => { vigente = false; window.clearInterval(id); };
  }, [usuario, revision]);

  useEffect(() => {
    if (!supabase || !seleccion || vista !== "chat") return;
    const db = supabase;
    let vigente = true;
    async function consultar() {
      const { data, error: fallo } = await db.from("mensajes_equipo")
        .select("id,remitente,destinatario,texto,fecha,leido_en")
        .or(`and(remitente.eq.${usuario},destinatario.eq.${seleccion}),and(remitente.eq.${seleccion},destinatario.eq.${usuario})`)
        .order("id", { ascending: false }).limit(100);
      if (!vigente) return;
      if (fallo) { setError(mensajeError(fallo)); return; }
      setMensajes((data as Mensaje[]).reverse());
      if (document.hidden) return;
      const ids = data.filter(m => m.destinatario === usuario && !m.leido_en).map(m => m.id);
      if (!ids.length) return;
      const { error: alLeer } = await db.from("mensajes_equipo").update({ leido_en: new Date().toISOString() }).in("id", ids);
      if (!vigente) return;
      if (alLeer) { setError(mensajeError(alLeer)); return; }
      setNoLeidos(lista => lista.filter(id => id !== seleccion));
      window.dispatchEvent(new Event("comunicaciones-vistas"));
    }
    void consultar();
    const id = window.setInterval(() => { if (!document.hidden) void consultar(); }, 4000);
    return () => { vigente = false; window.clearInterval(id); };
  }, [seleccion, usuario, vista, revision]);

  async function enviar(event: FormEvent) {
    event.preventDefault();
    if (!supabase || !seleccion || !texto.trim() || enviando) return;
    setEnviando(true);
    setError("");
    const { error: fallo } = await supabase.from("mensajes_equipo").insert({ destinatario: seleccion, texto: texto.trim() });
    setEnviando(false);
    if (fallo) { setError(mensajeError(fallo)); return; }
    setTexto("");
    setRevision(valor => valor + 1);
  }
  async function verAnteriores() {
    if (!supabase || !seleccion) return;
    const seleccionActual = seleccion;
    const primero = anteriores[0] ?? mensajes[0];
    if (!primero) return;
    const { data, error: fallo } = await supabase.from("mensajes_equipo")
      .select("id,remitente,destinatario,texto,fecha,leido_en")
      .or(`and(remitente.eq.${usuario},destinatario.eq.${seleccionActual}),and(remitente.eq.${seleccionActual},destinatario.eq.${usuario})`)
      .lt("id", primero.id).order("id", { ascending: false }).limit(100);
    if (fallo) { setError(mensajeError(fallo)); return; }
    const pagina = (data as Mensaje[]).reverse();
    if (pagina.length) setAnteriores(previos => [...new Map([...pagina, ...previos].map(item => [item.id, item])).values()]);
  }

  const contacto = contactos.find(c => c.id === seleccion);
  const visibles = contactos.filter(c => c.nombre.toLocaleLowerCase("es-CO").includes(buscar.trim().toLocaleLowerCase("es-CO")));
  const novedades = actividad.filter(a => a.id > visto).length;
  return <section className="comunicaciones">
    <header className="page-heading"><div><h1>Buzón y mensajes</h1><p>Comunícate con el equipo y consulta las novedades de la plataforma.</p></div></header>
    <nav className="com-tabs" aria-label="Comunicaciones">
      <button type="button" aria-pressed={vista === "chat"} onClick={() => setVista("chat")}>Chat {noLeidos.length > 0 && <b>{noLeidos.length}</b>}</button>
      <button type="button" aria-pressed={vista === "actividad"} onClick={() => setVista("actividad")}>Actividad {novedades > 0 && <b>{novedades}</b>}</button>
      <button type="button" aria-pressed={vista === "remisiones"} onClick={() => setVista("remisiones")}>Avisos de remisiones</button>
    </nav>
    {error && <p role="alert" className="estudiantes-error">{error}</p>}
    {vista === "remisiones" && remisiones}
    {vista === "actividad" && <section className="panel com-actividad">
      <header><h2>Cambios recientes</h2><button type="button" className="acceso-secundario" disabled={!novedades} onClick={() => {
        const ultimo = actividad[0]?.id ?? visto;
        localStorage.setItem(clave, String(ultimo));
        setVisto(ultimo);
        window.dispatchEvent(new Event("comunicaciones-vistas"));
      }}>Marcar novedades como vistas</button></header>
      {actividad.length ? <ol>{actividad.map(a => <li key={a.id}><strong>{a.actor_nombre}</strong> {acciones[a.accion]} en {a.modulo}. <time dateTime={a.fecha}>{fecha.format(new Date(a.fecha))}</time></li>)}</ol> : <p>Las novedades del equipo aparecerán aquí.</p>}
    </section>}
    {vista === "chat" && <div className="panel com-chat">
      <aside className="com-contactos">
        <label>Buscar persona<input type="search" value={buscar} onChange={e => setBuscar(e.target.value)} /></label>
        {visibles.map(c => <button type="button" key={c.id} aria-pressed={c.id === seleccion} disabled={enviando} onClick={() => {
          if (c.id === seleccion) return;
          if (texto.trim() && !window.confirm("¿Descartar el mensaje sin enviar?")) return;
          setTexto(""); setMensajes([]); setAnteriores([]); setError(""); setSeleccion(c.id);
        }}><span><strong>{c.nombre}</strong><small>{nombresRol[c.rol]}</small></span>{noLeidos.includes(c.id) && <span aria-label="Mensaje sin leer" className="com-punto" />}</button>)}
        {!visibles.length && <p>No hay contactos para esta búsqueda.</p>}
      </aside>
      <section className="com-conversacion" aria-label="Conversación">
        {contacto ? <>
          <header><h2>{contacto.nombre}</h2><p>{nombresRol[contacto.rol]}</p></header>
          <ol className="com-mensajes" aria-label="Mensajes">
            {mensajes.length >= 100 && <li><button type="button" className="acceso-secundario" onClick={() => void verAnteriores()}>Ver mensajes anteriores</button></li>}
            {[...new Map([...anteriores, ...mensajes].filter(m => [m.remitente, m.destinatario].includes(seleccion)).map(m => [m.id, m])).values()].map(m => <li key={m.id} className={m.remitente === usuario ? "com-propio" : ""}><p>{m.texto}</p><time dateTime={m.fecha}>{fecha.format(new Date(m.fecha))}{m.remitente === usuario && m.leido_en ? " · Leído" : ""}</time></li>)}
            {!mensajes.length && <li>Aún no hay mensajes en esta conversación.</li>}
          </ol>
          <form onSubmit={enviar}><label className="sr-only" htmlFor="mensaje-equipo">Tu mensaje</label><textarea id="mensaje-equipo" rows={2} maxLength={3000} value={texto} onChange={e => setTexto(e.target.value)} placeholder="Escribe un mensaje…" disabled={enviando} /><button className="primary-button" type="submit" disabled={enviando || !texto.trim()}>{enviando ? "Enviando…" : "Enviar"}</button></form>
        </> : <p className="com-vacio">Selecciona a alguien del equipo para conversar.</p>}
      </section>
    </div>}
  </section>;
}
