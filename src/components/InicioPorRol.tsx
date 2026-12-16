import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import {modulosPorRol,nombresRol} from '../types/perfil';
import type {Rol} from '../types/perfil';
import './InicioPorRol.css';
type Acceso={modulo:string;titulo:string;detalle:string};
const docente:Acceso[]=[{modulo:'estudiantes',titulo:'Mis estudiantes',detalle:'Consulta tus estudiantes con procesos habilitados y tus formatos.'},{modulo:'observaciones',titulo:'Observación docente',detalle:'Diligencia las observaciones que tienes asignadas.'},{modulo:'piar',titulo:'PIAR',detalle:'Completa tus aportes cuando el período esté habilitado.'},{modulo:'remisiones',titulo:'Mis remisiones',detalle:'Solicita acompañamiento y consulta la respuesta de coordinación.'},{modulo:'buzon',titulo:'Buzón y mensajes',detalle:'Revisa las novedades y respuestas de tus solicitudes.'},{modulo:'protocolos',titulo:'Protocolos',detalle:'Consulta la guía institucional de actuación docente.'}];
const coordinacion:Acceso[]=[{modulo:'buzon',titulo:'Buzón y mensajes',detalle:'Revisa las notificaciones de las solicitudes recibidas.'},{modulo:'remisiones',titulo:'Solicitudes de remisión',detalle:'Crea remisiones, revisa las recibidas y acepta o rechaza con su motivo.'},{modulo:'protocolos',titulo:'Protocolos',detalle:'Consulta los procedimientos y criterios institucionales.'},{modulo:'seguimiento',titulo:'Seguimiento',detalle:'Consulta remisiones pendientes, responsables y fechas límite.'}];
const orientacion:Acceso[]=[{modulo:'agenda',titulo:'Agenda',detalle:'Organiza las citas y atenciones de orientación.'},{modulo:'seguimiento',titulo:'Seguimiento',detalle:'Consulta tus casos asignados y gestiona sus próximas acciones.'},{modulo:'estudiantes',titulo:'Estudiantes',detalle:'Consulta fichas y registra el acompañamiento de los estudiantes.'},{modulo:'admisiones',titulo:'Estudiantes nuevos',detalle:'Diligencia entrevistas y registra la clasificación interna.'},{modulo:'remisiones',titulo:'Remisiones',detalle:'Recibe solicitudes y diligencia remisiones para EPS o Comisaría.'},{modulo:'observaciones',titulo:'Observación docente',detalle:'Consulta los formatos pendientes y diligenciados por los docentes.'},{modulo:'piar',titulo:'PIAR',detalle:'Gestiona los procesos y completa la información de orientación.'},{modulo:'intervenciones',titulo:'Intervenciones',detalle:'Registra las atenciones individuales, familiares, grupales y en aula.'},{modulo:'pap',titulo:'PAP',detalle:'Diligencia los registros de primeros auxilios psicológicos.'},{modulo:'actividades',titulo:'Actividades',detalle:'Registra Escuela de padres y capacitaciones docentes.'},{modulo:'analisis',titulo:'Análisis',detalle:'Revisa los indicadores y pendientes del programa.'}];
const administracion:Acceso[]=[{modulo:'administracion',titulo:'Administración',detalle:'Supervisa el personal, la actividad y los documentos pendientes.'},{modulo:'personal',titulo:'Personal',detalle:'Gestiona cuentas, roles y accesos del equipo.'},{modulo:'cursos-docentes',titulo:'Cursos y docentes',detalle:'Administra cursos y asignaciones docentes, rangos y excepciones.'},{modulo:'estudiantes',titulo:'Expedientes estudiantiles',detalle:'Consulta y administra las fichas y sus registros.'},{modulo:'analisis',titulo:'Análisis',detalle:'Consulta los indicadores de orientación escolar.'},{modulo:'remisiones',titulo:'Remisiones',detalle:'Supervisa las solicitudes y consulta los documentos externos.'},{modulo:'seguimiento',titulo:'Seguimiento',detalle:'Supervisa los casos de Orientación y reasigna responsables.'}];
const iconos: Record<string, string> = {
  estudiantes: "◎", admisiones: "⊕", agenda: "▦", seguimiento: "◷",
  remisiones: "↗", observaciones: "▤", piar: "▥", intervenciones: "◇",
  pap: "♡", buzon: "✉", protocolos: "▧", actividades: "◉", analisis: "▥",
  personal: "♙", "cursos-docentes": "▦", administracion: "⚙",
};
const titulos = {
  docente: "Continúa con tus formatos",
  coordinacion_academica: "Coordina el acompañamiento académico",
  coordinacion_convivencial: "Gestiona las solicitudes de convivencia",
  orientador: "Organiza tu jornada de orientación",
  superadministrador: "Administra el programa de orientación",
  desarrollador: "Supervisa la plataforma",
};
const fechaLocal = new Intl.DateTimeFormat("es-CO", {
  weekday: "long", day: "numeric", month: "long", timeZone: "America/Bogota",
});
const horaLocal = new Intl.DateTimeFormat("es-CO", {
  dateStyle: "short", timeStyle: "short", timeZone: "America/Bogota",
});
type Cambio = { id: number; actor_nombre: string; modulo: string; accion: string; fecha: string };
const verbos: Record<string, string> = { INSERT: "creó un registro", UPDATE: "editó un registro", DELETE: "eliminó un registro" };

export default function InicioPorRol({ rol, nombre, onNavegar }: {
  rol: Rol; nombre: string; onNavegar: (destino: string) => void;
}) {
  const [cambios, setCambios] = useState<Cambio[] | null>(null);
  const [errorActividad, setErrorActividad] = useState(false);
  const esCoordinacion = rol.startsWith("coordinacion_");
  const esAdmin = rol === "superadministrador" || rol === "desarrollador";
  const perfil = rol === "docente" ? docente : esCoordinacion ? coordinacion : esAdmin ? administracion : orientacion;
  const accesos = perfil.filter(a => modulosPorRol[rol].includes(a.modulo));
  const foco = accesos.find(a => a.modulo === (esCoordinacion ? "remisiones" : accesos[0].modulo)) ?? accesos[0];
  const accesosRapidos = accesos.filter(a => a.modulo !== foco.modulo && a.modulo !== "buzon").slice(0, 3);
  useEffect(() => {
    if (!supabase) return;
    const db = supabase;
    let vigente = true;
    async function actualizar() {
      const { data, error } = await db.from("actividad_equipo")
        .select("id,actor_nombre,modulo,accion,fecha").order("id", { ascending: false }).limit(4);
      if (!vigente) return;
      setErrorActividad(Boolean(error));
      if (!error) setCambios(data as Cambio[]);
    }
    void actualizar();
    const intervalo = window.setInterval(() => { if (!document.hidden) void actualizar(); }, 15000);
    return () => { vigente = false; window.clearInterval(intervalo); };
  }, []);

  function tarjeta(acceso: Acceso) {
    return <button key={acceso.modulo} type="button" onClick={() => onNavegar(acceso.modulo)}>
      <span className="ir-icono" aria-hidden="true">{iconos[acceso.modulo]}</span>
      <strong>{acceso.titulo}<span aria-hidden="true">↗</span></strong>
      <p>{acceso.detalle}</p>
    </button>;
  }

  return <section className={"ir-root ir-" + rol}>
    <header className="ir-heading"><div><p className="ir-ceja">{nombresRol[rol]}</p><h1>Hola, {nombre}</h1></div>
      <time className="ir-fecha">{fechaLocal.format(new Date())}</time>
    </header>
    <div className="ir-resumen">
      <section className="ir-destacado">
        <div className="ir-destacado-contenido"><h2>{titulos[rol]}</h2><p>{foco.detalle}</p>
          <button type="button" onClick={() => onNavegar(foco.modulo)}>{foco.titulo} <span aria-hidden="true">→</span></button>
        </div>
        <span className="ir-ilustracion" aria-hidden="true">{iconos[foco.modulo]}</span>
      </section>
      <section className="ir-actividad" aria-labelledby="inicio-actividad">
        <header><h2 id="inicio-actividad">Actividad reciente</h2><button type="button" onClick={() => onNavegar("buzon")}>Ir al buzón <span aria-hidden="true">→</span></button></header>
        {errorActividad ? <p>No pudimos consultar los cambios recientes.</p>
          : cambios === null ? <p role="status">Consultando actividad…</p>
          : cambios.length ? <ol>{cambios.map(c => <li key={c.id}><strong>{c.actor_nombre}</strong> {verbos[c.accion]} en {c.modulo}.<time dateTime={c.fecha}>{horaLocal.format(new Date(c.fecha))}</time></li>)}</ol>
          : <p>Los cambios del equipo aparecerán aquí.</p>}
      </section>
    </div>
    <div className="ir-cabecera"><h2>Accesos rápidos</h2></div>
    <div className="ir-accesos">{accesosRapidos.map(tarjeta)}</div>
    <div className="ir-cabecera"><h2>Otras herramientas</h2></div>
    <div className="ir-accesos">{accesos.filter(a => a !== foco && !accesosRapidos.includes(a)).map(tarjeta)}</div>
  </section>;
}
