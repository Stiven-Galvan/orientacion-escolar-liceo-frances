import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, rgb } from 'pdf-lib';
import type { PDFPage } from 'pdf-lib';
import type { DetalleRemision } from './modelosRemision';
import type { FirmaPiar } from '../piar/modelosPiar';
import { DESTINOS,ESTADOS_REMISION,fechaRemision } from './modelosRemision';
import { nombreGrado } from '../estudiantes/modelos';
export async function pdfRemision(d:DetalleRemision):Promise<Blob>{
 const response=await fetch(`${import.meta.env.BASE_URL??'/'}plantillas/FORMATO_REMISION.pdf`);if(!response.ok)throw new Error('No se encontró la plantilla PDF. Copia también la carpeta public del ZIP.');
 const pdf=await PDFDocument.load(await response.arrayBuffer());pdf.registerFontkit(fontkit);const base=import.meta.env.BASE_URL??'/';const fuentes=await Promise.all(['DejaVuSans.ttf','DejaVuSans-Bold.ttf'].map(async nombre=>{const f=await fetch(`${base}plantillas/fonts/${nombre}`);if(!f.ok)throw new Error('Faltan las fuentes PDF. Copia la carpeta public completa.');return f.arrayBuffer();}));const font=await pdf.embedFont(fuentes[0],{subset:true});const bold=await pdf.embedFont(fuentes[1],{subset:true});const r=d.remision;const anexos:{titulo:string;lineas:string[]}[]=[];
 function limpiar(texto:string){return texto.replace(/\t/g,'    ').replace(/\r/g,'').split('').map(c=>{if(c==='\n')return c;try{font.encodeText(c);return c;}catch{return '?';}}).join('');}
 function lineas(texto:string,ancho:number,size:number){const salida:string[]=[];for(const parrafo of limpiar(texto).split('\n')){let actual='';for(const palabra of parrafo.split(/\s+/)){if(!palabra)continue;const candidata=actual?actual+' '+palabra:palabra;if(font.widthOfTextAtSize(candidata,size)<=ancho){actual=candidata;continue;}if(actual)salida.push(actual);let trozo='';for(const letra of palabra){if(font.widthOfTextAtSize(trozo+letra,size)>ancho&&trozo){salida.push(trozo);trozo='';}trozo+=letra;}actual=trozo;}salida.push(actual);}return salida;}
 function caja(p:PDFPage,texto:string,x:number,top:number,w:number,h:number,titulo:string,size=9){const filas=lineas(texto||'No registrado',w,size);const paso=size*1.3;const capacidad=Math.max(1,Math.floor(h/paso));let visibles=filas;if(filas.length>capacidad){visibles=filas.slice(0,Math.max(0,capacidad-1));visibles.push('Ver continuación en anexo');anexos.push({titulo,lineas:lineas(texto,500,10)});}visibles.forEach((l,i)=>p.drawText(l,{x,y:792-top-size-i*paso,size,font,color:rgb(.08,.15,.12)}));}
 const p1=pdf.getPages()[0],p2=pdf.getPages()[1];
 if(r.origen==='coordinacion'){
  p1.drawRectangle({x:329,y:792-173,width:229,height:12,color:rgb(1,1,1)});
  p1.drawText('Coordinación que remite:',{x:330,y:792-171,size:8,font:bold});
 }
 if(r.origen==='desarrollador'){
  p1.drawRectangle({x:329,y:792-173,width:229,height:12,color:rgb(1,1,1)});
  p1.drawText('Desarrollador que remite:',{x:330,y:792-171,size:8,font:bold});
 }
 if(r.origen !== 'docente'){
  p2.drawRectangle({x:89,y:792-670,width:137,height:14,color:rgb(1,1,1)});
  caja(p2,r.origen === 'coordinacion' ? 'Firma de Coordinación' : 'Firma del desarrollador',91,659,133,11,'Autor de la remisión',7);
 }
 caja(p1,fechaRemision(r.enviado_en),90,175,228,13,'Fecha de remisión',8);
 caja(p1,r.docente_nombre,330,175,228,13,'Docente que remite',8);
 caja(p1,r.datos.nombre,90,258,230,17,'Nombre del estudiante');
 caja(p1,`${nombreGrado(r.grado)} ${r.seccion} · ${r.anio_lectivo}`,331,258,119,17,'Curso',8);
 caja(p1,r.datos.edad,458,258,102,17,'Edad');
 caja(p1,`${r.datos.tipo_documento} ${r.datos.documento}`,90,300,230,17,'Identificación');
 caja(p1,r.datos.eps,331,300,119,17,'EPS',8);
 caja(p1,r.datos.reprobo,458,306,102,9,'¿Reprobó el año anterior?',6);
 caja(p1,r.datos.acudiente,90,340,230,17,'Acudiente',8);
 caja(p1,r.datos.telefono1,331,340,119,17,'Teléfono 1',8);
 caja(p1,r.datos.telefono2||'No registrado',458,340,102,17,'Teléfono 2',8);
 caja(p1,r.datos.motivo,92,430,427,224,'Motivo de la remisión',10);
 caja(p2,r.datos.riesgos,92,199,427,134,'Factores de riesgo',10);
 caja(p2,r.datos.estrategias,92,425,427,134,'Estrategias pedagógicas',10);
 async function firma(f:FirmaPiar,x:number,top:number){if(!f?.imagen)return;const img=await pdf.embedPng(f.imagen);const dim=img.scaleToFit(125,25);p2.drawImage(img,{x,y:792-top-dim.height,width:dim.width,height:dim.height});caja(p2,f.nombre,x,top+27,130,10,'Nombre de quien firma',7);caja(p2,'Doc. '+f.documento,x,top+39,130,9,'Documento de quien firma',6);}
 await firma(r.origen==='coordinacion' ? r.firma_coordinacion : r.firma_docente,90,598);
 await firma(r.firma_orientacion,237,598);
 caja(p2,r.recibido_en?fechaRemision(r.recibido_en):'Pendiente',385,623,132,20,'Recibido por orientación',8);
 const control=[`Origen: ${r.origen==='desarrollador'?'Desarrollador':r.origen==='coordinacion'?'Coordinación':'Docente'}`,`Estado: ${ESTADOS_REMISION[r.estado]}`,`Destino: ${r.origen==='coordinacion'?'Orientación escolar':DESTINOS[r.destino]}`,`Identificador: ${r.id}`,`Enviada: ${fechaRemision(r.enviado_en)}`,`Decisión de coordinación: ${fechaRemision(r.decidido_en)}`,`Coordinación: ${r.coordinador_nombre??'Pendiente'}`,`Recibida por: ${r.orientador_nombre??'Pendiente'}`,`Recepción de orientación: ${fechaRemision(r.recibido_en)}`];
 if(r.motivo_rechazo)control.push('Motivo del rechazo: '+r.motivo_rechazo);
 control.push('Adjuntos: '+(d.adjuntos.length?d.adjuntos.map(a=>a.nombre).join('; '):'Sin adjuntos'));
 control.push('Las firmas son capturas electrónicas vinculadas al registro y a su historial. Este PDF no tiene firma digital certificada.');
 anexos.push({titulo:'Control de la remisión',lineas:control.flatMap(t=>lineas(t,500,10))});
 let pagina:PDFPage|null=null;let y=0;
 function nuevaPagina(){const p=pdf.addPage([612,792]);p.drawText('LICEO FRANCÉS JEAN DU PLESSIS',{x:50,y:748,size:13,font:bold,color:rgb(.34,.45,.36)});p.drawText(limpiar('Anexo al formato de remisión · '+r.datos.nombre.slice(0,60)),{x:50,y:729,size:9,font});p.drawLine({start:{x:50,y:715},end:{x:562,y:715},thickness:.5,color:rgb(.75,.8,.75)});p.drawText('Página '+pdf.getPageCount(),{x:515,y:30,size:9,font});pagina=p;y=690;}
 for(const anexo of anexos){if(!pagina||y<125)nuevaPagina();pagina!.drawText(anexo.titulo,{x:50,y,size:12,font:bold});y-=24;for(const l of anexo.lineas){if(y<55)nuevaPagina();pagina!.drawText(l,{x:50,y,size:10,font});y-=14;}y-=25;}
 pdf.setTitle('Remisión escolar · '+r.datos.nombre);pdf.setAuthor('Liceo Francés Jean Du Plessis');return new Blob([new Uint8Array(await pdf.save())],{type:'application/pdf'});
}
