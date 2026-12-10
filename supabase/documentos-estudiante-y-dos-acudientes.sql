update storage.buckets set file_size_limit=52428800
where id in ('admisiones-soportes','protocolos-pdf');

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('estudiantes-documentos-pdf','estudiantes-documentos-pdf',false,52428800,array['application/pdf']);

create function orientacion_privado.acceso_documentos_estudiante(p_ruta text,p_accion text)
returns boolean language plpgsql stable security definer set search_path='' as $$
declare
  rol text := orientacion_privado.rol_actual();
  ficha public.estudiantes%rowtype;
begin
  if auth.uid() is null or coalesce(rol,'') not in ('orientador','superadministrador','desarrollador')
    or p_ruta !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}--[A-Za-z0-9_-]{1,120}[.]pdf$' then
    return false;
  end if;
  select * into ficha from public.estudiantes where id=split_part(p_ruta,'/',1)::uuid;
  if not found then return false; end if;
  return case p_accion
    when 'leer' then not ficha.eliminando or rol in ('superadministrador','desarrollador')
    when 'subir' then not ficha.eliminando
    when 'borrar' then ficha.eliminando and rol in ('superadministrador','desarrollador')
    else false
  end;
exception when invalid_text_representation then return false;
end $$;

revoke all on function orientacion_privado.acceso_documentos_estudiante(text,text) from public,anon,authenticated;
grant execute on function orientacion_privado.acceso_documentos_estudiante(text,text) to authenticated;

create policy estudiantes_pdf_lectura on storage.objects for select to authenticated
using (bucket_id='estudiantes-documentos-pdf' and orientacion_privado.acceso_documentos_estudiante(name,'leer'));
create policy estudiantes_pdf_subida on storage.objects for insert to authenticated
with check (bucket_id='estudiantes-documentos-pdf' and orientacion_privado.acceso_documentos_estudiante(name,'subir'));
create policy estudiantes_pdf_reemplazo on storage.objects for update to authenticated
using (bucket_id='estudiantes-documentos-pdf' and orientacion_privado.acceso_documentos_estudiante(name,'subir'))
with check (bucket_id='estudiantes-documentos-pdf' and orientacion_privado.acceso_documentos_estudiante(name,'subir'));
create policy estudiantes_pdf_borrado on storage.objects for delete to authenticated
using (bucket_id='estudiantes-documentos-pdf' and orientacion_privado.acceso_documentos_estudiante(name,'borrar'));

create policy admisiones_posteriores_reemplazo on storage.objects for update to authenticated
using (bucket_id='admisiones-soportes' and orientacion_privado.acceso_soporte_posterior(name,'subir'))
with check (bucket_id='admisiones-soportes' and coalesce(metadata->>'mimetype','application/pdf')='application/pdf'
  and orientacion_privado.acceso_soporte_posterior(name,'subir'));

create function orientacion_privado.confirmar_retiro_documentos_estudiante()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if exists (select 1 from storage.objects where bucket_id='estudiantes-documentos-pdf'
      and name like old.id::text||'/%') then
    raise exception 'Retira los documentos PDF del estudiante antes de completar la eliminación';
  end if;
  return old;
end $$;

revoke all on function orientacion_privado.confirmar_retiro_documentos_estudiante() from public,anon,authenticated;
create trigger estudiantes_retirar_documentos before delete on public.estudiantes
for each row execute function orientacion_privado.confirmar_retiro_documentos_estudiante();

CREATE OR REPLACE FUNCTION orientacion_privado.entrevista_operar_base(p_accion text, p_id uuid, p_datos jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare e public.entrevistas_admision%rowtype; rol text:=orientacion_privado.rol_actual(); firma jsonb; quien text; meta jsonb; resultado jsonb; n integer; sin_extra boolean;
 formato_nuevo boolean; nombre_profesional text; adjunto text; registro_firmas jsonb; segundo_acudiente jsonb;
begin
 if auth.uid() is null or coalesce(rol,'') not in('orientador','superadministrador','desarrollador') then raise exception 'No tienes permiso para administrar entrevistas'; end if;
 if p_id is null then raise exception 'Falta identificar la entrevista'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_id::text,41));
 select * into e from public.entrevistas_admision where id=p_id for update;
 if found and rol='orientador' and e.creado_por<>auth.uid() then raise exception 'No tienes acceso a esta entrevista'; end if;
 if p_accion in('rechazar_preparar','rechazar_finalizar') then
  if e.id is null then return jsonb_build_object('eliminado',true); end if;
  if e.estado not in('Pendiente','No admitido') or e.archivado or e.estudiante_id is not null or exists(select 1 from public.admisiones_vinculos where entrevista_id=p_id) then raise exception 'Solo se puede rechazar un aspirante sin admisión vinculada'; end if;
  if e.eliminando and e.borrado_motivo is distinct from 'rechazo' then raise exception 'La entrevista tiene otro borrado pendiente'; end if;
  if p_accion='rechazar_preparar' then
   if not e.eliminando then
    if (p_datos->>'version')::integer is distinct from e.version then raise exception 'Actualiza el listado antes de registrar el rechazo'; end if;
    update public.entrevistas_admision set estado='No admitido',eliminando=true,borrado_motivo='rechazo',borrado_por=auth.uid(),version=version+1,actualizado_en=now() where id=p_id;
   end if;
   return jsonb_build_object('ruta',case when exists(select 1 from storage.objects where bucket_id='admisiones-soportes' and name=p_id::text||'/soporte') then p_id::text||'/soporte' else null end);
  end if;
  if not e.eliminando or e.borrado_motivo is distinct from 'rechazo' then raise exception 'Primero registra la decisión de rechazo'; end if;
  if rol not in ('superadministrador','desarrollador') and e.creado_por<>auth.uid() and e.borrado_por<>auth.uid() then raise exception 'No tienes permiso para completar este rechazo'; end if;
  if exists(select 1 from storage.objects where bucket_id='admisiones-soportes' and name=p_id::text||'/soporte') then raise exception 'Falta retirar el soporte del aspirante rechazado'; end if;
  delete from public.entrevistas_admision where id=p_id;
  return jsonb_build_object('eliminado',true);
 end if;
 if p_accion in('preparar_borrado','finalizar_borrado') then
  if rol not in ('superadministrador','desarrollador') then raise exception 'Solo superadministradores y desarrollador pueden eliminar registros'; end if;
  if e.id is null then return jsonb_build_object('eliminado',true); end if;
  if coalesce(p_datos->>'confirmacion','')<>coalesce(e.datos->>'nombre','') then raise exception 'La confirmación del nombre no coincide'; end if;
  if p_accion='preparar_borrado' then
   update public.entrevistas_admision set eliminando=true,borrado_motivo='manual',borrado_por=auth.uid(),version=version+1,actualizado_en=now() where id=p_id and not eliminando;
   return jsonb_build_object('ruta',case when e.soporte_nombre is null then null else p_id::text||'/soporte' end);
  end if;
  if not e.eliminando then raise exception 'Primero prepara la eliminación'; end if;
  if exists(select 1 from storage.objects where bucket_id='admisiones-soportes' and name=p_id::text||'/soporte') then raise exception 'Primero retira el soporte mediante Storage'; end if;
  delete from public.admisiones_vinculos where entrevista_id=p_id;
  delete from public.entrevistas_admision where id=p_id;
  return jsonb_build_object('eliminado',true);
 end if;
 if e.eliminando then raise exception 'Esta entrevista tiene una eliminación pendiente'; end if;
 if p_accion='reservar' then
  if e.id is not null and e.estado<>'Borrador' then return to_jsonb(e); end if;
  if e.id is not null and e.creado_por<>auth.uid() and rol<>'desarrollador' then raise exception 'Solo el autor puede completar su borrador'; end if;
  if jsonb_typeof(p_datos->'datos') is distinct from 'object' or coalesce(length(btrim(p_datos->'datos'->>'nombre')),0) not between 2 and 180 then raise exception 'Revisa los datos de la entrevista'; end if;
  if length((p_datos->'datos')::text)>200000 or length(coalesce(p_datos->>'notasPrivadas',''))>50000 then raise exception 'El contenido de la entrevista es demasiado extenso'; end if;
  registro_firmas := p_datos->'firmas';
  formato_nuevo := coalesce(registro_firmas->>'formato' = 'admision_v2', false);
  if formato_nuevo then
   firma := registro_firmas->'acudiente';
   if jsonb_typeof(firma) is distinct from 'object'
      or firma->'aceptacion' is distinct from 'true'::jsonb
      or coalesce(length(btrim(firma->>'nombre')),0) not between 2 and 180
      or coalesce(length(btrim(firma->>'documento')),0) not between 3 and 40
      or coalesce(firma->>'fecha','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9:.]+Z$' then
    raise exception 'Completa el nombre, documento y aceptación del acudiente';
   end if;
   if registro_firmas ? 'segundoAcudiente' and registro_firmas->'segundoAcudiente' <> 'null'::jsonb then
    segundo_acudiente := registro_firmas->'segundoAcudiente';
    if jsonb_typeof(segundo_acudiente) is distinct from 'object'
       or segundo_acudiente->'aceptacion' is distinct from 'true'::jsonb
       or coalesce(length(btrim(segundo_acudiente->>'nombre')),0) not between 2 and 180
       or coalesce(length(btrim(segundo_acudiente->>'documento')),0) not between 3 and 40
       or upper(btrim(segundo_acudiente->>'documento'))=upper(btrim(firma->>'documento'))
       or coalesce(segundo_acudiente->>'fecha','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9:.]+Z$' then
     raise exception 'Revisa los datos y la aceptación del segundo acudiente. Su documento debe ser distinto';
    end if;
   end if;
   foreach quien in array array['orientador','acudiente','segundoAcudiente'] loop
    firma := registro_firmas->quien;
    if coalesce(firma->>'imagen','') <> '' and (
       length(firma->>'imagen') > 700000
       or firma->>'imagen' !~ '^data:image/png;base64,iVBORw0KGgo[A-Za-z0-9+/=]+$') then
     raise exception 'Revisa el trazo de la firma de %', quien;
    end if;
   end loop;
   select nombre into strict nombre_profesional from public.perfiles where auth_user_id=auth.uid();
   if p_datos->>'soporteNombre' is not null then
    adjunto := 'tarjeta_profesional';
    if registro_firmas->>'adjunto' = 'soporte_anterior'
       and e.soporte_nombre is not null and e.firmas->>'adjunto' is distinct from 'tarjeta_profesional' then
     adjunto := 'soporte_anterior';
    end if;
   end if;
   firma := registro_firmas->'acudiente';
   registro_firmas := jsonb_build_object(
    'formato','admision_v2',
    'orientador',jsonb_build_object('nombre',nombre_profesional,'documento','','imagen',
                                   coalesce(registro_firmas->'orientador'->>'imagen',''),'aceptacion',false,'fecha',''),
    'acudiente',jsonb_build_object('nombre',btrim(firma->>'nombre'),'documento',btrim(firma->>'documento'),
                                  'imagen',coalesce(firma->>'imagen',''),'aceptacion',true,'fecha',firma->>'fecha'),
    'adjunto',adjunto
   );
   if segundo_acudiente is not null then
    registro_firmas := registro_firmas || jsonb_build_object('segundoAcudiente',jsonb_build_object(
      'nombre',btrim(segundo_acudiente->>'nombre'),'documento',btrim(segundo_acudiente->>'documento'),
      'imagen',coalesce(segundo_acudiente->>'imagen',''),'aceptacion',true,'fecha',segundo_acudiente->>'fecha'));
   end if;
   p_datos := jsonb_set(p_datos,'{datos,orientador}',to_jsonb(nombre_profesional));
  else
   foreach quien in array array['orientador','acudiente'] loop
    firma:=p_datos->'firmas'->quien;
    if firma is null or coalesce((firma->>'aceptacion')::boolean,false)=false or coalesce(length(btrim(firma->>'nombre')),0)<2 or coalesce(length(btrim(firma->>'documento')),0)<3 or coalesce(firma->>'imagen','') !~ '^data:image/png;base64,iVBORw0KGgo[A-Za-z0-9+/=[:space:]]+$' or length(firma->>'imagen')>700000 or coalesce(firma->>'fecha','')='' then raise exception 'Completa nombres, documentos, aceptación y las dos firmas PNG'; end if;
   end loop;
  end if;
  if jsonb_typeof(p_datos->'condiciones') is distinct from 'array' or jsonb_array_length(p_datos->'condiciones')>50 then raise exception 'Revisa las condiciones registradas'; end if;
  sin_extra:=coalesce((p_datos->>'sinAdicionales')::boolean,false);
  if sin_extra and (coalesce(p_datos->>'notasPrivadas','')<>'' or jsonb_array_length(p_datos->'condiciones')>0 or (not formato_nuevo and p_datos->>'soporteNombre' is not null)) then raise exception 'Revisa las notas, condiciones y adjuntos de la entrevista'; end if;
  if not sin_extra and coalesce(length(btrim(p_datos->>'notasPrivadas')),0)=0 then raise exception 'Escribe observaciones adicionales'; end if;
  if p_datos->>'soporteNombre' is not null and (length(p_datos->>'soporteNombre') not between 1 and 255 or coalesce(p_datos->>'soporteTipo','') not in('application/pdf','image/jpeg','image/png') or coalesce((p_datos->>'soporteTamano')::bigint,0) not between 1 and 20971520) then raise exception 'El soporte debe ser PDF, JPG o PNG de hasta 20 MB'; end if;
  if not formato_nuevo and jsonb_array_length(p_datos->'condiciones')>0 and coalesce(p_datos->>'fuente','')<>'Reportado por acudiente' and p_datos->>'soporteNombre' is null then raise exception 'Falta el soporte profesional'; end if;
  insert into public.entrevistas_admision(id,datos,firmas,notas_privadas,condiciones,fuente,sin_adicionales,soporte_nombre,soporte_tipo,soporte_tamano)
  values(p_id,p_datos->'datos',registro_firmas,coalesce(p_datos->>'notasPrivadas',''),array(select jsonb_array_elements_text(p_datos->'condiciones')),coalesce(p_datos->>'fuente',''),sin_extra,p_datos->>'soporteNombre',p_datos->>'soporteTipo',(p_datos->>'soporteTamano')::bigint)
  on conflict(id) do update set datos=excluded.datos,firmas=excluded.firmas,notas_privadas=excluded.notas_privadas,condiciones=excluded.condiciones,fuente=excluded.fuente,sin_adicionales=excluded.sin_adicionales,soporte_nombre=excluded.soporte_nombre,soporte_tipo=excluded.soporte_tipo,soporte_tamano=excluded.soporte_tamano,version=public.entrevistas_admision.version+1,actualizado_en=now()
  returning * into e;
  if formato_nuevo and e.soporte_nombre is null and exists(
   select 1 from storage.objects where bucket_id='admisiones-soportes' and name=p_id::text||'/soporte'
  ) then
   return to_jsonb(e) || jsonb_build_object('limpiarSoporte',true);
  end if;
  return to_jsonb(e);
 end if;
 if e.id is null then raise exception 'La entrevista no existe'; end if;
 if p_accion='finalizar' then
  if e.estado<>'Borrador' then return to_jsonb(e); end if;
  if e.creado_por<>auth.uid() and rol<>'desarrollador' then raise exception 'Solo el autor puede finalizar su borrador'; end if;
  if e.soporte_nombre is not null then
   select metadata into meta from storage.objects where bucket_id='admisiones-soportes' and name=p_id::text||'/soporte';
   if not found or (meta->>'size')::bigint<>e.soporte_tamano or coalesce(meta->>'mimetype','')<>e.soporte_tipo then raise exception 'El soporte no terminó de subirse o no coincide. Vuelve a seleccionarlo y reintenta'; end if;
  elsif exists(select 1 from storage.objects where bucket_id='admisiones-soportes' and name=p_id::text||'/soporte') then raise exception 'Hay un soporte de un intento anterior. Selecciónalo de nuevo o pide al superadministrador retirar el borrador'; end if;
  update public.entrevistas_admision set estado=case when sin_adicionales then 'Sin seguimiento' else 'Pendiente' end,finalizado_en=now(),actualizado_en=now(),version=version+1 where id=p_id returning * into e;
  return to_jsonb(e);
 end if;
 if e.estado='Borrador' then raise exception 'Primero finaliza la entrevista'; end if;
 if (p_datos->>'version')::integer is distinct from e.version then raise exception 'La entrevista fue actualizada. Actualiza el listado antes de reintentar'; end if;
 if p_accion='decidir' then
  if e.estado<>'Pendiente' or e.archivado then raise exception 'La entrevista ya tiene una decisión o está archivada'; end if;
  if p_datos->>'estado'='Admitido' then
   resultado:=orientacion_privado.admitir_aspirante(e.id,e.datos,coalesce((p_datos->>'confirmar_existente')::boolean,false));
   if coalesce((resultado->>'requiere_confirmacion')::boolean,false) then return resultado; end if;
   update public.entrevistas_admision set estado='Admitido',estudiante_id=(resultado->>'estudiante_id')::uuid,version=version+1,actualizado_en=now() where id=p_id returning * into e;
  elsif p_datos->>'estado'='No admitido' then
   raise exception 'Usa el flujo de rechazo con eliminación de archivos';
  else raise exception 'Decisión inválida'; end if;
 elsif p_accion='archivar' then
  if e.estado<>'Sin seguimiento' or e.notas_privadas<>'' or cardinality(e.condiciones)>0 or (e.soporte_nombre is not null and e.firmas->>'adjunto' is distinct from 'tarjeta_profesional') then raise exception 'Solo se archivan entrevistas finalizadas sin seguimiento'; end if;
  update public.entrevistas_admision set archivado=coalesce((p_datos->>'archivado')::boolean,false),version=version+1,actualizado_en=now() where id=p_id returning * into e;
 else raise exception 'Acción inválida'; end if;
 return to_jsonb(e);
end $function$;

notify pgrst,'reload schema';
