import { Icono } from './Icono';
import TarjetaProtocolo from './TarjetaProtocolo';
import ProtocoloArchivado from './ProtocoloArchivado';
import { useRef, useState } from 'react';
import DocumentosPdf from '../../components/DocumentosPdf';
import { BUCKET_PROTOCOLOS } from '../../lib/archivosPdf';
import type { Perfil, Rol } from '../../types/perfil';
import { INDICE_PROTOCOLO } from './indiceProtocolo';
import './Protocolos.css';

const base = import.meta.env.BASE_URL;
export const PDF_PROTOCOLO = `${base}protocolos/estrategias-docentes-aula-2026.pdf`;
const titulo = 'Estrategias docentes para el manejo de situaciones recurrentes en el aula';
const normalizar = (texto: string) => texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export default function Protocolos({ perfil, rolVista }: { perfil: Perfil; rolVista: Rol }) {
  const puedeSubir = ['orientador', 'superadministrador', 'desarrollador'].includes(perfil.rol)
    && ['orientador', 'superadministrador', 'desarrollador'].includes(rolVista);
  const [busqueda, setBusqueda] = useState('');
  const [seleccion, setSeleccion] = useState(0);
  const [ver, setVer] = useState(false);
  const lector = useRef<HTMLElement>(null);
  const tema = INDICE_PROTOCOLO[seleccion];
  const consulta = normalizar(busqueda.trim());
  const resultados = INDICE_PROTOCOLO.map((item, index) => ({ ...item, index })).filter(item => normalizar(`${item.criterio ?? ''} ${item.titulo}`).includes(consulta));
  const enlace = `${PDF_PROTOCOLO}#page=${tema.pagina}&view=FitH&toolbar=1&navpanes=0`;

  function abrir(index = seleccion) {
    setSeleccion(index);
    setVer(true);
    window.requestAnimationFrame(() => lector.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  }

  return <div className="pr-root">
    <header className="pr-heading">
      <div><p className="pr-eyebrow">ORIENTACIÓN ESCOLAR · LICEO FRANCÉS</p><h1>Protocolos</h1><p>Herramientas para acompañar las situaciones cotidianas del aula.</p></div>
      <span className="pr-disponible"><span aria-hidden="true"/>Disponible para todo el equipo docente</span>
    </header>

    <DocumentosPdf bucket={BUCKET_PROTOCOLOS} carpeta="biblioteca" titulo="Biblioteca de protocolos"
      descripcion="Consulta los PDF publicados por el equipo de Orientación." puedeSubir={puedeSubir} buscar
      renderArchivo={(archivo, acciones) => <ProtocoloArchivado key={archivo.fecha ?? archivo.objeto} archivo={archivo} acciones={acciones} />} />

    <TarjetaProtocolo titulo={titulo} portada={`${base}protocolos/portada-estrategias-docentes.jpg`}
      etiqueta="GUÍA INSTITUCIONAL" distintivo="2026"
      descripcion="Consulta las estrategias de actuación docente y los criterios para solicitar acompañamiento de Orientación Escolar."
      datos={[
        { etiqueta: 'Extensión', valor: '19 páginas' },
        { etiqueta: 'Contenido', valor: '15 criterios de actuación' },
        { etiqueta: 'Formato', valor: 'PDF · 3,6 MB' },
      ]}
      acciones={<>
          <button type="button" className="pr-boton pr-principal" onClick={() => abrir()} aria-controls="pr-lector"><Icono tipo="ojo"/>{ver ? 'Ir a la lectura' : 'Leer protocolo'}</button>
          <a className="pr-boton pr-descarga" href={PDF_PROTOCOLO} download="Protocolo_Estrategias_Docentes_Aula_2026.pdf"><Icono tipo="descarga"/>Descargar PDF</a>
          <a className="pr-enlace" href={PDF_PROTOCOLO} target="_blank" rel="noopener noreferrer"><Icono tipo="externo"/>Abrir en otra pestaña</a>
      </>} />

    <div className="pr-consulta">
      <aside className="pr-indice" aria-label="Índice del protocolo">
        <div className="pr-indice-cabecera"><h2>Encuentra una situación</h2><p>Selecciona un tema para abrir su página en el PDF.</p><label htmlFor="pr-busqueda">Buscar en el índice</label><input id="pr-busqueda" type="search" maxLength={120} value={busqueda} onChange={e => setBusqueda(e.target.value)} placeholder="Ej. instrucciones, ansiedad, bullying…"/><small role="status">{resultados.length} temas encontrados</small></div>
        <nav className="pr-temas" aria-label="Temas y páginas">
          {resultados.map(item => <button type="button" key={item.index} className={ver && seleccion === item.index ? 'pr-tema pr-elegido' : 'pr-tema'} aria-current={ver && seleccion === item.index ? 'location' : undefined} onClick={() => abrir(item.index)}><span>{item.criterio ? <small>Criterio {item.criterio}</small> : <small>Guía general</small>}<strong>{item.titulo}</strong></span><span className="pr-pagina">P. {item.pagina}</span></button>)}
          {!resultados.length && <p className="pr-sin-resultados">No se encontraron temas. Prueba otra palabra o <button type="button" onClick={() => setBusqueda('')}>limpia la búsqueda</button>.</p>}
        </nav>
      </aside>

      <section id="pr-lector" ref={lector} className="pr-lector" aria-label="Lector del protocolo">
        <header className="pr-lector-cabecera"><div><p className="pr-eyebrow">{ver ? 'SECCIÓN SELECCIONADA' : 'LECTURA DEL DOCUMENTO'}</p><h2>{ver ? tema.titulo : 'Tu guía de consulta en el aula'}</h2>{ver && <p>Inicio de la sección: página {tema.pagina} de 19</p>}</div>{ver && <button type="button" className="pr-boton" onClick={() => setVer(false)}>Cerrar lector</button>}</header>
        {ver ? <><iframe key={seleccion} src={enlace} title={`Protocolo institucional · ${tema.titulo}`} className="pr-pdf"/><p className="pr-ayuda">Si la vista previa no se muestra en tu dispositivo, <a href={enlace} target="_blank" rel="noopener noreferrer">abre el PDF en otra pestaña</a> o <a href={PDF_PROTOCOLO} download="Protocolo_Estrategias_Docentes_Aula_2026.pdf">descarga el documento</a>. El salto de página depende del lector PDF del navegador.</p></> : <div className="pr-inicio-lector"><span className="pr-icono-grande"><Icono tipo="pdf"/></span><h3>El protocolo completo, en un solo lugar</h3><p>Abre la guía desde el principio o elige una situación en el índice para consultar el documento institucional.</p><button type="button" className="pr-boton pr-principal" onClick={() => abrir(0)}><Icono tipo="ojo"/>Comenzar lectura</button><p className="pr-original">Documento original con sus logos y formato institucional.</p></div>}
      </section>
    </div>
  </div>;
}
