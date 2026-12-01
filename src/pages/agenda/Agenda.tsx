import { useCallback, useEffect, useState } from 'react';
import type { Perfil, Rol } from '../../types/perfil';
import { mensajeError } from '../estudiantes/modelos';
import { agenda, agendaEquipoDia, ESTADOS, TIPOS, diaColombia, horaColombia, fechaLarga, diasCalendario, moverMes, sumarDias, ocurreEnDia } from './modelosAgenda';
import type { Cita, CitaEquipo, Responsable } from './modelosAgenda';
import FormularioAgenda from './FormularioAgenda';
import DetalleAgenda from './DetalleAgenda';
import './Agenda.css';
function Icono({tipo}:{tipo:'calendario'|'lista'|'mas'|'reloj'}){return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{tipo==='mas'?<path d="M12 5v14M5 12h14"/>:tipo==='lista'?<><path d="M8 6h13M8 12h13M8 18h13"/><path d="M3 6h.01M3 12h.01M3 18h.01"/></>:tipo==='reloj'?<><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></>:<><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 11h18"/></>}</svg>;}
export function TarjetaAgenda({cita,onAbrir}:{cita:Cita;onAbrir:(id:string)=>void}){return <button type="button" className={'ag-event ag-event-'+cita.estado} onClick={()=>onAbrir(cita.id)}><span className="ag-event-time">{horaColombia(cita.inicio)}<small>{horaColombia(cita.fin)}</small></span><span className="ag-event-body"><span className="ag-event-type">{TIPOS[cita.tipo]}</span><strong>{cita.titulo}</strong>{cita.estudiante_nombre&&<span>{cita.estudiante_nombre}</span>}<span className="ag-muted">{cita.responsable_nombre}</span><span className={'ag-badge ag-status-'+cita.estado}>{ESTADOS[cita.estado]}</span></span><span className="ag-event-arrow" aria-hidden="true">↗</span></button>;}
function TarjetaEquipo({ cita }: { cita: CitaEquipo }) {
 return (
  <article className="ag-event ag-event-team">
   <span className="ag-event-time">{horaColombia(cita.inicio)}<small>{horaColombia(cita.fin)}</small></span>
   <span className="ag-event-body">
    <span className="ag-event-type">{TIPOS[cita.tipo]}</span>
    <strong>{cita.responsable_nombre}</strong>
    <span className="ag-muted">Solo consulta</span>
   </span>
  </article>
 );
}

export default function Agenda({perfil,rolVista=perfil.rol,onPendientes,onAbrirEstudiante}:{perfil:Perfil;rolVista?:Rol;onPendientes:(v:boolean)=>void;onAbrirEstudiante:(id:string)=>void}){
 const permitido=['orientador','superadministrador','desarrollador'].includes(perfil.rol)&&['orientador','superadministrador','desarrollador'].includes(rolVista);
 const admin=['superadministrador','desarrollador'].includes(perfil.rol)&&['superadministrador','desarrollador'].includes(rolVista);
 const hoy=diaColombia();const [mes,setMes]=useState(hoy.slice(0,7));const [dia,setDia]=useState(hoy);const [vista,setVista]=useState<'calendario'|'lista'>('calendario');
 const [filtros,setFiltros]=useState({busqueda:'',estado:'',responsable_id:''});const [citas,setCitas]=useState<Cita[]>([]);const [total,setTotal]=useState(0);const [responsables,setResponsables]=useState<Responsable[]>([]);const [cargando,setCargando]=useState(true);const [error,setError]=useState('');const [errorOpciones,setErrorOpciones]=useState('');const [revision,setRevision]=useState(0);const [limite,setLimite]=useState(50);
 const [pantalla,setPantalla]=useState<'agenda'|'formulario'|'detalle'>('agenda');const [edicion,setEdicion]=useState<Cita|null>(null);const [detalleId,setDetalleId]=useState('');const [mensaje,setMensaje]=useState('');
 const [equipo, setEquipo] = useState<{ dia: string; estado: string; citas: CitaEquipo[]; error?: string }>();
 const mostrarEquipo = permitido && perfil.rol === 'orientador' && pantalla === 'agenda' && vista === 'calendario';
 const estadoEquipo = filtros.estado;
 useEffect(() => {
  if (!mostrarEquipo) return;
  const solicitud = new AbortController();
  void agendaEquipoDia(dia, estadoEquipo, solicitud.signal).then(citas => {
   if (!solicitud.signal.aborted) setEquipo({ dia, estado: estadoEquipo, citas });
  }).catch(error => {
   if (!solicitud.signal.aborted) setEquipo({ dia, estado: estadoEquipo, citas: [], error: mensajeError(error) });
  });
  return () => solicitud.abort();
 }, [mostrarEquipo, dia, estadoEquipo, revision]);

 const refrescar=useCallback(()=>setRevision(v=>v+1),[]);
 const responsableFiltro=admin?filtros.responsable_id:perfil.id;
 useEffect(()=>{if(!permitido)return;let vigente=true;void agenda<{responsables:Responsable[]}>('opciones').then(d=>{if(vigente){setResponsables(d.responsables);setErrorOpciones('');}}).catch(e=>{if(vigente)setErrorOpciones(mensajeError(e));});return()=>{vigente=false;};},[permitido,revision]);
 useEffect(()=>{if(!permitido||pantalla!=='agenda')return;let vigente=true;const timer=window.setTimeout(()=>{setCargando(true);const dias=diasCalendario(mes);void agenda<{citas:Cita[];total:number}>('listar',null,{desde:dias[0]+'T00:00:00-05:00',hasta:sumarDias(dias[41],1)+'T00:00:00-05:00',...filtros,responsable_id:responsableFiltro}).then(d=>{if(vigente){setCitas(d.citas);setTotal(d.total);setError('');}}).catch(e=>{if(vigente){setError(mensajeError(e));setCitas([]);}}).finally(()=>{if(vigente)setCargando(false);});},200);return()=>{vigente=false;clearTimeout(timer);};},[permitido,pantalla,mes,filtros,responsableFiltro,revision]);
 useEffect(()=>{if(!permitido||pantalla!=='agenda')return;const timer=window.setInterval(()=>{if(!document.hidden)refrescar();},30000);return()=>clearInterval(timer);},[permitido,pantalla,refrescar]);
 function cambiarMes(nuevo:string){if(nuevo<'2000-01'||nuevo>'2100-12')return;setMes(nuevo);setDia(nuevo===hoy.slice(0,7)?hoy:nuevo+'-01');setLimite(50);}
 function abrir(id:string){setDetalleId(id);setMensaje('');setPantalla('detalle');}
 function nueva(){setEdicion(null);setMensaje('');setPantalla('formulario');}
 if(!permitido)return <section className="ag-root"><p>La agenda está disponible para orientación, superadministradores y desarrollador.</p></section>;
 const propios=responsables.filter(r=>admin||r.id===perfil.id);const opciones=propios.some(r=>r.id===perfil.id)?propios:[...propios,{id:perfil.id,nombre:perfil.nombre}];
 if(pantalla==='formulario')return <div className="ag-root"><FormularioAgenda key={edicion?.id??'nueva'} perfil={perfil} admin={admin} responsables={opciones} dia={dia} cita={edicion} onPendientes={onPendientes} onVolver={()=>setPantalla(edicion?'detalle':'agenda')} onGuardado={c=>{setMensaje(edicion?'Cita actualizada.':'Cita programada.');setDetalleId(c.id);setPantalla('detalle');refrescar();}}/></div>;
 if(pantalla==='detalle')return <div className="ag-root">{mensaje&&<p className="ag-success" role="status">{mensaje}</p>}<DetalleAgenda key={detalleId} id={detalleId} onPendientes={onPendientes} onVolver={()=>{setPantalla('agenda');refrescar();}} onEditar={c=>{setEdicion(c);setPantalla('formulario');}} onCambio={refrescar} onAbrirEstudiante={onAbrirEstudiante}/></div>;
 const dias=diasCalendario(mes);const delMes=citas.filter(c=>Date.parse(c.inicio)<Date.parse(moverMes(mes,1)+'-01T00:00:00-05:00')&&Date.parse(c.fin)>Date.parse(mes+'-01T00:00:00-05:00'));const propiasDelDia=citas.filter(c=>ocurreEnDia(c,dia));
 const equipoDelDia = mostrarEquipo && equipo?.dia === dia && equipo.estado === estadoEquipo ? equipo : undefined;
 const consulta = filtros.busqueda.trim().toLocaleLowerCase('es-CO');
 const delDia = [
  ...propiasDelDia.map(cita => ({ cita, compartida: false as const })),
  ...(equipoDelDia?.citas ?? [])
   .filter(cita => (TIPOS[cita.tipo] + ' ' + cita.responsable_nombre).toLocaleLowerCase('es-CO').includes(consulta))
   .map(cita => ({ cita, compartida: true as const })),
 ].sort((a,b) => Date.parse(a.cita.inicio) - Date.parse(b.cita.inicio) || a.cita.id.localeCompare(b.cita.id));
 const etiquetaMes=new Intl.DateTimeFormat('es-CO',{timeZone:'UTC',month:'long',year:'numeric'}).format(new Date(mes+'-01T12:00:00Z'));
 return <div className="ag-root"><header className="ag-heading"><div><p className="ag-kicker">TIEMPO PARA ACOMPAÑAR</p><h1>Agenda escolar<span className="ag-heading-dot">.</span></h1><p>{admin?'Organiza los encuentros del equipo y consulta su seguimiento.':'Organiza tus encuentros y reserva tiempo para cada proceso.'}</p></div><button type="button" className="ag-button ag-primary" onClick={nueva}><Icono tipo="mas"/> Nueva cita</button></header>
 <div className="ag-summary"><div><span className="ag-stat-icon"><Icono tipo="calendario"/></span><div><span>Encuentros del mes</span><strong>{delMes.length}</strong></div></div><div><span className="ag-stat-icon ag-warm"><Icono tipo="reloj"/></span><div><span>Por atender</span><strong>{delMes.filter(c=>c.estado==='programada').length}</strong></div></div><div><span className="ag-stat-icon ag-cool">✓</span><div><span>Atenciones realizadas</span><strong>{delMes.filter(c=>c.estado==='atendida').length}</strong></div></div></div>
 <section className="ag-workspace"><div className="ag-toolbar"><div className="ag-month-control"><button className="ag-icon-button" aria-label="Mes anterior" disabled={mes==='2000-01'} onClick={()=>cambiarMes(moverMes(mes,-1))}>‹</button><h2>{etiquetaMes}</h2><button className="ag-icon-button" aria-label="Mes siguiente" disabled={mes==='2100-12'} onClick={()=>cambiarMes(moverMes(mes,1))}>›</button><button className="ag-button ag-secondary ag-today" onClick={()=>{cambiarMes(hoy.slice(0,7));setDia(hoy);}}>Hoy</button></div><div className="ag-view-toggle" aria-label="Vista de agenda"><button aria-pressed={vista==='calendario'} onClick={()=>setVista('calendario')}><Icono tipo="calendario"/>Calendario</button><button aria-pressed={vista==='lista'} onClick={()=>setVista('lista')}><Icono tipo="lista"/>Lista</button></div></div>
 <div className="ag-filters"><label className="ag-search">Buscar encuentro<input type="search" maxLength={150} placeholder="Estudiante, título o responsable…" value={filtros.busqueda} onChange={e=>{setFiltros(f=>({...f,busqueda:e.target.value}));setLimite(50);}}/></label><label>Estado<select value={filtros.estado} onChange={e=>{setFiltros(f=>({...f,estado:e.target.value}));setLimite(50);}}><option value="">Todos los estados</option>{Object.entries(ESTADOS).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>{admin&&<label>Responsable<select value={filtros.responsable_id} onChange={e=>{setFiltros(f=>({...f,responsable_id:e.target.value}));setLimite(50);}}><option value="">Todo el equipo</option>{responsables.map(r=><option key={r.id} value={r.id}>{r.nombre}</option>)}</select></label>}<button type="button" className="ag-text-button" onClick={()=>{setFiltros({busqueda:'',estado:'',responsable_id:''});setLimite(50);}}>Limpiar filtros</button></div>
 <div className="ag-live" role="status">{cargando?'Actualizando agenda…':'Horarios de Colombia · Se actualiza cada 30 segundos'}{!admin&&<span>{mostrarEquipo ? 'La programación del día incluye citas del equipo' : 'Solo tus citas'}</span>}</div>{(error||errorOpciones)&&<div className="ag-error" role="alert">{error||errorOpciones}<button className="ag-text-button" onClick={refrescar}>Reintentar</button></div>}{total>2000&&<p className="ag-error">Hay más de 2000 resultados. Filtra por responsable o nombre para consultar el conjunto que necesitas.</p>}
 {vista==='calendario'?<div className="ag-calendar-layout"><div className="ag-calendar"><div className="ag-weekdays">{['Lun','Mar','Mié','Jue','Vie','Sáb','Dom'].map(d=><span key={d}>{d}</span>)}</div><div className="ag-days">{dias.map(d=>{const eventos=citas.filter(c=>ocurreEnDia(c,d));return <button type="button" key={d} aria-pressed={dia===d} aria-current={d===hoy?'date':undefined} aria-label={`${fechaLarga(d)}, ${eventos.length} citas${d===hoy?', hoy':''}`} className={'ag-day'+(d.slice(0,7)!==mes?' ag-outside':'')+(d===hoy?' ag-current':'')+(d===dia?' ag-picked':'')} onClick={()=>setDia(d)}><span className="ag-day-number">{Number(d.slice(-2))}</span><span className="ag-day-events">{eventos.slice(0,2).map(c=><span className={'ag-mini-event ag-mini-'+c.estado} key={c.id}><b>{horaColombia(c.inicio)}</b><span>{c.titulo}</span></span>)}{eventos.length>2&&<span className="ag-more">+{eventos.length-2} más</span>}</span><span className="ag-mobile-count">{eventos.length||''}</span></button>;})}</div><p className="ag-calendar-hint"><span className="ag-dot"/>Selecciona un día para consultar sus encuentros.</p></div><aside className="ag-day-panel"><div className="ag-day-heading"><p className="ag-kicker">PROGRAMACIÓN DEL DÍA</p><h3>{fechaLarga(dia)}</h3><span>{delDia.length} {delDia.length===1?'cita':'citas'}</span></div>{mostrarEquipo && !equipoDelDia && <p role="status">Consultando citas del equipo…</p>}{equipoDelDia?.error && <p role="alert" className="ag-error">{equipoDelDia.error}<button type="button" className="ag-text-button" onClick={refrescar}>Reintentar</button></p>}{delDia.length?delDia.map(({cita,compartida})=>compartida?<TarjetaEquipo key={cita.id} cita={cita}/>:<TarjetaAgenda key={cita.id} cita={cita} onAbrir={abrir}/>):<div className="ag-empty"><span><Icono tipo="calendario"/></span><h3>Un espacio disponible</h3><p>No hay citas para este día con los filtros actuales.</p><button className="ag-button ag-secondary" onClick={nueva}>Programar encuentro</button></div>}</aside></div>:<div className="ag-list"><div className="ag-section-head"><h3>Encuentros de {etiquetaMes}</h3><span>{delMes.length} resultados</span></div>{delMes.slice(0,limite).map((c,i)=><div key={c.id}>{(i===0||diaColombia(c.inicio)!==diaColombia(delMes[i-1].inicio))&&<h4 className="ag-list-date">{fechaLarga(diaColombia(c.inicio))}</h4>}<TarjetaAgenda cita={c} onAbrir={abrir}/></div>)}{!delMes.length&&<div className="ag-empty"><h3>Sin encuentros para mostrar</h3><p>Prueba otros filtros o programa la primera cita del mes.</p><button className="ag-button ag-secondary" onClick={nueva}>Nueva cita</button></div>}{delMes.length>limite&&<button className="ag-button ag-secondary" onClick={()=>setLimite(v=>v+50)}>Mostrar 50 más</button>}</div>}
 </section></div>;
}
