-- El destino es un curso del catálogo del mismo año lectivo.
create function orientacion_privado.curso_para_matricula(p_curso uuid,p_anio integer)
returns public.grupos language plpgsql stable security invoker set search_path='' as $$
declare destino public.grupos%rowtype;
begin
  select * into destino from public.grupos g
  where g.id=p_curso and g.anio_lectivo=p_anio
    and (p_anio<>2027 or
      case when g.grado in ('pre-kinder','7','8','10','11') then g.seccion=''
      else g.seccion in ('A','B') end);
  if not found then raise exception 'Selecciona un curso válido para el año de la matrícula'; end if;
  return destino;
end $$;
revoke all on function orientacion_privado.curso_para_matricula(uuid,integer) from public,anon,authenticated;
grant execute on function orientacion_privado.curso_para_matricula(uuid,integer) to authenticated;

create function public.cambiar_curso_matricula(
  p_matricula uuid,p_curso uuid,p_grado_actual text,p_seccion_actual text
)
returns void language plpgsql security invoker set search_path='' as $$
declare alumno uuid; actual public.matriculas%rowtype; destino public.grupos%rowtype;
begin
  if coalesce(orientacion_privado.rol_actual(),'') not in ('orientador','superadministrador','desarrollador') then
    raise exception using errcode='42501',message='No tienes permiso para editar la matrícula';
  end if;
  select e.id into alumno from public.matriculas m join public.estudiantes e on e.id=m.estudiante_id
  where m.id=p_matricula and not e.eliminando for update of e;
  if not found then raise exception 'La matrícula ya no está disponible'; end if;
  select * into actual from public.matriculas m
  where m.id=p_matricula and m.estudiante_id=alumno for update;
  if not found then raise exception 'La matrícula ya no está disponible'; end if;
  destino:=orientacion_privado.curso_para_matricula(p_curso,actual.anio_lectivo);
  if actual.grupo_id=destino.id then return; end if;
  if not exists(select 1 from public.grupos g where g.id=actual.grupo_id
      and g.grado=p_grado_actual and g.seccion=p_seccion_actual) then
    raise exception 'Otra persona cambió el curso. Actualiza la ficha antes de guardar.';
  end if;
  update public.matriculas set grupo_id=destino.id where id=actual.id;
  if not found then raise exception 'No se pudo actualizar la matrícula'; end if;
  -- Invalida formularios de ficha abiertos antes del cambio de matrícula.
  update public.estudiantes set nombre=nombre where id=alumno;
end $$;
revoke all on function public.cambiar_curso_matricula(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.cambiar_curso_matricula(uuid,uuid,text,text) to authenticated;


CREATE OR REPLACE FUNCTION orientacion_privado.admitir_aspirante(p_entrevista_id uuid, p_datos jsonb, p_confirmar_existente boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare existente public.estudiantes%rowtype; vinculo public.admisiones_vinculos%rowtype; resultado jsonb; estudiante uuid; tipo text; documento text; grado_e text; anio integer; seccion_e text; conserva boolean:=false; destino public.grupos%rowtype;
begin
 if auth.uid() is null or coalesce(orientacion_privado.rol_actual(),'') not in ('orientador','superadministrador','desarrollador') then raise exception 'No tienes permiso para admitir aspirantes'; end if;
 if p_entrevista_id is null or jsonb_typeof(p_datos) is distinct from 'object' then raise exception 'Datos de admisión incompletos'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_entrevista_id::text,17));
 select * into vinculo from public.admisiones_vinculos where entrevista_id=p_entrevista_id;
 if found then return jsonb_build_object('estudiante_id',vinculo.estudiante_id,'ya_vinculado',true,'requiere_confirmacion',false); end if;
 tipo:=case upper(btrim(p_datos->>'tipoDocumento')) when 'PASAPORTE' then 'PAS' when 'OTRO' then 'OTRO' else upper(btrim(p_datos->>'tipoDocumento')) end;
 documento:=upper(regexp_replace(coalesce(p_datos->>'documento',''),'[[:space:]]','','g'));
 grado_e:=case lower(btrim(p_datos->>'grado')) when 'pre-kinder' then 'pre-kinder' when 'pre-kínder' then 'pre-kinder' when 'kinder' then 'kinder' when 'kínder' then 'kinder' when 'transición' then 'transicion' when 'transicion' then 'transicion' else regexp_replace(p_datos->>'grado','[^0-9]','','g') end;
 anio:=(p_datos->>'ingreso')::integer;
 seccion_e:=upper(btrim(coalesce(p_datos->>'grupo','')));
 if p_datos ? 'curso_admision' then
  destino:=orientacion_privado.curso_para_matricula((p_datos->>'curso_admision')::uuid,anio);
  grado_e:=destino.grado;
  seccion_e:=destino.seccion;
 end if;
 if tipo is null or tipo not in ('TI','RC','CC','CE','PPT','PAS','OTRO') or documento !~ '^[A-Z0-9-]{3,30}$' then raise exception 'Revisa el tipo y número de documento antes de admitir'; end if;
 if anio is null or anio not between 2000 and 2100 or grado_e is null or grado_e not in ('pre-kinder','kinder','transicion','1','2','3','4','5','6','7','8','9','10','11') or length(seccion_e)>30 then raise exception 'Revisa el año, grado y grupo de ingreso'; end if;
 if anio=2027 then
  if grado_e in ('pre-kinder','7','8','10','11') then seccion_e:=''; end if;
  if not exists (
    select 1 from public.grupos g where g.anio_lectivo=anio and g.grado=grado_e
      and g.seccion=seccion_e
      and (grado_e in ('pre-kinder','7','8','10','11') or seccion_e in ('A','B'))
  ) then raise exception 'Selecciona el salón A o B de ingreso antes de admitir'; end if;
 end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(tipo||':'||documento,23));
 select * into existente from public.estudiantes where tipo_documento=tipo and numero_documento=documento for update;
 if found and existente.eliminando then raise exception 'El estudiante tiene una eliminación pendiente'; end if;
 if found then
  if not coalesce(p_confirmar_existente,false) then
   return jsonb_build_object('requiere_confirmacion',true,'estudiante_id',existente.id,'nombre_existente',existente.nombre);
  end if;
  estudiante:=existente.id;
  conserva:=exists(select 1 from public.matriculas where estudiante_id=estudiante and anio_lectivo=anio);
  if conserva and destino.id is not null then
   update public.matriculas set grupo_id=destino.id
   where estudiante_id=estudiante and anio_lectivo=anio and grupo_id is distinct from destino.id;
   if found then
    conserva:=false;
    update public.estudiantes set actualizado_en=now() where id=estudiante;
   end if;
  elsif not conserva then
   resultado:=public.guardar_estudiante(to_jsonb(existente)||jsonb_build_object('anio_lectivo',anio,'grado',grado_e,'seccion',seccion_e),estudiante,existente.version);
  end if;
 else
  estudiante:=p_entrevista_id;
  resultado:=public.guardar_estudiante(jsonb_build_object('nombre',p_datos->>'nombre','tipo_documento',tipo,'numero_documento',documento,'fecha_nacimiento',p_datos->>'nacimiento','estado','activo','es_prueba',coalesce((p_datos->>'esPrueba')::boolean,true),'acudiente_nombre',p_datos->>'acudientes','acudiente_telefono',p_datos->>'celular','acudiente_correo',p_datos->>'correo','anio_lectivo',anio,'grado',grado_e,'seccion',seccion_e),estudiante,null);
 end if;
 insert into public.admisiones_vinculos(entrevista_id,estudiante_id,anio_lectivo) values(p_entrevista_id,estudiante,anio);
 return jsonb_build_object('requiere_confirmacion',false,'estudiante_id',estudiante,'matricula_conservada',conserva,'existente',existente.id is not null);
end $function$;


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
   resultado:=orientacion_privado.admitir_aspirante(e.id,case
     when p_datos ? 'curso_admision' then e.datos || jsonb_build_object('curso_admision',p_datos->>'curso_admision')
     when p_datos ? 'salon_admision' then e.datos || jsonb_build_object('grupo',p_datos->>'salon_admision')
     else e.datos end,coalesce((p_datos->>'confirmar_existente')::boolean,false));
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


CREATE OR REPLACE FUNCTION orientacion_privado.piar_flujo(p_accion text, p_id uuid DEFAULT NULL::uuid, p_datos jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare rol text:=orientacion_privado.rol_actual();actor public.perfiles%rowtype;p public.procesos_piar%rowtype;e public.estudiantes%rowtype;sid uuid;doc uuid;per int;k text;mat text;elegidas text[];fallas text[]:='{}';estado jsonb;r jsonb;ap public.piar_aportes%rowtype;v int;es_manager boolean;ultima bigint;
begin
 if auth.uid() is null or coalesce(rol,'') not in ('docente','orientador','superadministrador','desarrollador') then raise exception 'No tienes acceso a PIAR';end if;
 if length(p_datos::text)>3000000 then raise exception 'El contenido es demasiado extenso';end if;
 select * into actor from public.perfiles where auth_user_id=auth.uid();es_manager=rol<>'docente';
 if p_accion='novedades' then
 if not es_manager then raise exception 'Las novedades de orientación son privadas';end if;
 select coalesce(ultimo_id,0) into ultima from orientacion_privado.piar_lecturas where auth_user_id=auth.uid();ultima=coalesce(ultima,0);
 return jsonb_build_object('total',(select count(*) from public.piar_eventos where id>ultima),'eventos',coalesce((select jsonb_agg(to_jsonb(t) order by t.id desc) from(select ev.*,al.nombre as estudiante_nombre from public.piar_eventos ev join public.procesos_piar pr on pr.id=ev.proceso_id join public.estudiantes al on al.id=pr.estudiante_id where ev.id>ultima order by ev.id desc limit 10)t),'[]'::jsonb));
 elsif p_accion='leer_novedades' then
 if not es_manager then raise exception 'Acceso restringido';end if;
 insert into orientacion_privado.piar_lecturas(auth_user_id,ultimo_id) values(auth.uid(),coalesce((p_datos->>'ultimo_id')::bigint,0)) on conflict(auth_user_id) do update set ultimo_id=greatest(orientacion_privado.piar_lecturas.ultimo_id,excluded.ultimo_id);return '{}'::jsonb;
 elsif p_accion='mis_procesos' then
 return coalesce((select jsonb_agg(to_jsonb(t) order by t.estudiante_nombre,t.anio_lectivo desc) from(
 select pr.id,pr.estudiante_id,al.nombre as estudiante_nombre,pr.anio_lectivo,pr.periodo_activo,
 exists(select 1 from public.piar_convocados c where c.proceso_id=pr.id and c.periodo=pr.periodo_activo and c.docente_id=actor.id and c.activo and not exists(select 1 from public.piar_aportes a where a.proceso_id=pr.id and a.periodo=pr.periodo_activo and a.docente_perfil_id=actor.id)) as pendiente
 from public.procesos_piar pr join public.estudiantes al on al.id=pr.estudiante_id where not al.eliminando and not al.archivado and al.estado='activo' and (es_manager or exists(select 1 from public.piar_convocados c where c.proceso_id=pr.id and c.docente_id=actor.id and c.activo and exists(select 1 from public.matriculas m join public.docentes_cursos dc on dc.grupo_id=m.grupo_id and dc.activo where m.estudiante_id=pr.estudiante_id and m.anio_lectivo=pr.anio_lectivo and dc.docente_perfil_id=actor.id)))
 )t),'[]'::jsonb);
 end if;
 select estudiante_id into sid from public.procesos_piar where id=p_id;
 select * into e from public.estudiantes where id=sid for update;
 select * into p from public.procesos_piar where id=p_id for update;
 if not found or e.eliminando then raise exception 'El proceso no está disponible';end if;
 if not es_manager and not exists(
   select 1 from public.piar_convocados c
   join public.matriculas m on m.estudiante_id=e.id and m.anio_lectivo=p.anio_lectivo
   join public.docentes_cursos dc on dc.grupo_id=m.grupo_id and dc.docente_perfil_id=c.docente_id and dc.activo
   where c.proceso_id=p_id and c.docente_id=actor.id and c.activo
 ) then raise exception 'No tienes este PIAR asignado en el curso actual';end if;
 if p_accion='version' then return jsonb_build_object('version',p.version);end if;
 if p_accion='detalle' then
 if not es_manager then
 return jsonb_build_object('id',p.id,'estudiante_id',e.id,'estudiante_nombre',e.nombre,'anio_lectivo',p.anio_lectivo,'periodo_activo',p.periodo_activo,'version',p.version,'materias',p.materias,'convocados',coalesce((select jsonb_agg(to_jsonb(c)||jsonb_build_object('enviado',exists(select 1 from public.piar_aportes a where a.proceso_id=p_id and a.periodo=c.periodo and a.docente_perfil_id=c.docente_id))) from public.piar_convocados c where c.proceso_id=p_id and c.docente_id=actor.id),'[]'::jsonb),'aportes',coalesce((select jsonb_agg(to_jsonb(a) order by a.periodo) from public.piar_aportes a where a.proceso_id=p_id and a.enviado_por=auth.uid()),'[]'::jsonb));
 end if;
 estado=orientacion_privado.piar_estado(p_id);
 return to_jsonb(p)||estado||jsonb_build_object('estudiante_nombre',e.nombre,'estudiante',jsonb_build_object('nombre',e.nombre,'tipo_documento',e.tipo_documento,'documento',e.numero_documento,'nacimiento',e.fecha_nacimiento,'acudiente',e.acudiente_nombre),'convocados',coalesce((select jsonb_agg(to_jsonb(c)||jsonb_build_object('enviado',exists(select 1 from public.piar_aportes a where a.proceso_id=p_id and a.periodo=c.periodo and a.docente_perfil_id=c.docente_id)) order by c.periodo,c.nombre) from public.piar_convocados c where c.proceso_id=p_id),'[]'::jsonb),'aportes',coalesce((select jsonb_agg(to_jsonb(a) order by a.periodo,a.docente_nombre) from public.piar_aportes a where a.proceso_id=p_id),'[]'::jsonb),'eventos',coalesce((select jsonb_agg(to_jsonb(ev) order by ev.id desc) from(select * from public.piar_eventos where proceso_id=p_id order by id desc limit 50)ev),'[]'::jsonb));
 elsif p_accion='enviar_docente' then
 if rol not in ('docente','desarrollador') then raise exception 'Solo el docente asignado o el desarrollador pueden enviar este aporte';end if;
 per=(p_datos->>'periodo')::int;doc=case when rol='desarrollador' then coalesce((p_datos->>'docente_id')::uuid,actor.id) else actor.id end;
 if per is distinct from p.periodo_activo then raise exception 'Este período está cerrado. Espera a que orientación abra el siguiente';end if;
 if not exists(select 1 from public.piar_convocados where proceso_id=p_id and periodo=per and docente_id=doc and activo) then raise exception 'No estás convocado en este período';end if;
 if rol='docente' and not exists(select 1 from public.matriculas m join public.docentes_cursos dc on dc.grupo_id=m.grupo_id and dc.activo where m.estudiante_id=e.id and m.anio_lectivo=p.anio_lectivo and dc.docente_perfil_id=actor.id) then raise exception 'Ya no das clase a este estudiante';end if;
 select * into ap from public.piar_aportes where proceso_id=p_id and periodo=per and docente_perfil_id=doc;
 if found then return jsonb_build_object('enviado',true,'ya_enviado',true);end if;
 if jsonb_typeof(p_datos->'asignaturas') is distinct from 'array' then raise exception 'Selecciona tus asignaturas';end if;
 select array_agg(distinct x) into elegidas from jsonb_array_elements_text(p_datos->'asignaturas') x;
 if coalesce(cardinality(elegidas),0)=0 or not elegidas <@ p.materias then raise exception 'Selecciona únicamente las materias habilitadas de este PIAR';end if;
 if not orientacion_privado.piar_firma_valida(p_datos->'firma') then raise exception 'Completa tu nombre, documento, aceptación y firma';end if;
 foreach mat in array elegidas loop foreach k in array array['objetivos','barreras','ajustes','evaluacion'] loop if coalesce(length(btrim(p_datos->'datos'->mat->>k)),0) not between 1 and 4000 then raise exception 'Completa objetivos, barreras, ajustes y evaluación para %',mat;end if;end loop;end loop;
 insert into public.piar_aportes(proceso_id,docente_perfil_id,docente_nombre,periodo,asignaturas,datos,firma,enviado_por,enviado_nombre)
 values(p_id,doc,(select nombre from public.piar_convocados where proceso_id=p_id and periodo=per and docente_id=doc),per,elegidas,(select jsonb_object_agg(x,p_datos->'datos'->x) from unnest(elegidas)x),p_datos->'firma',auth.uid(),actor.nombre);
 update public.procesos_piar set version=version+1 where id=p_id;
 insert into public.piar_eventos(proceso_id,texto,actor_nombre) values(p_id,'Aporte enviado: período '||per||' · '||array_to_string(elegidas,', '),actor.nombre);
 return jsonb_build_object('enviado',true);
 end if;
 if not es_manager then raise exception 'Esta acción solo corresponde a orientación y administración';end if;
 if p_accion in ('guardar_orientacion','enviar_orientacion') then
 if (p_datos->>'version')::int is distinct from p.version_orientacion then raise exception 'El PIAR cambió. Actualiza antes de guardar para no sobrescribir otros cambios';end if;
 if jsonb_typeof(p_datos->'campos') is distinct from 'object' or jsonb_typeof(p_datos->'firmas') is distinct from 'object' or jsonb_typeof(p_datos->'materias') is distinct from 'array' then raise exception 'Revisa los campos del PIAR';end if;
 select array_agg(distinct x) into elegidas from jsonb_array_elements_text(p_datos->'materias') x;
 if coalesce(cardinality(elegidas),0)=0 or not elegidas <@ ARRAY['Matemáticas','Geometría','Estadística','Ciencias naturales','Física','Química','Biología','Competencias comunicativas','Inglés','Francés','Historia','Geografía','Constitución','Competencias ciudadanas','Economía Política','Filosofía','Artes / Dibujo técnico','Ética y religión','Ed. Física','Ed. Financiera','Tecnología']::text[] then raise exception 'Selecciona las asignaturas que aplican al estudiante';end if;
 foreach k in array ARRAY['fecha_lugar','persona_diligencia','rol_diligencia','nombres','apellidos','lugar_nacimiento','edad','nacimiento','tipo_documento','documento','departamento','municipio','direccion','barrio','telefono','correo','centro_proteccion','grado','etnia','victima','afiliacion','eps','regimen','emergencia','atencion_salud','frecuencia_salud','diagnostico','diagnostico_detalle','terapias','terapia_1','frecuencia_terapia_1','tratamiento','tratamiento_detalle','medicamentos','apoyos','madre','padre','ocupacion_madre','ocupacion_padre','educacion_madre','educacion_padre','cuidador','parentesco','educacion_cuidador','telefono_cuidador','correo_cuidador','hermanos','lugar_hermanos','apoyo_crianza','convivientes','proteccion','subsidio','institucion_anterior','ultimo_grado','aprobo','cambio_institucion','informe_previo','origen_informe','programas','programas_detalle','institucion','sede','transporte','distancia','jornada','gustos','habilidades','compromisos_familia','mejoramiento_1_1','mejoramiento_1_2','mejoramiento_2_1','mejoramiento_2_2','mejoramiento_3_1','mejoramiento_3_2','mejoramiento_4_1','mejoramiento_4_2','mejoramiento_5_1','mejoramiento_5_2','actividad_1_0','actividad_1_1','actividad_1_2','otros_1_28_3','otros_1_28_4','otros_1_28_5','otros_1_30_3','otros_1_30_4','otros_1_30_5','otros_1_33_3','otros_1_33_4','otros_1_33_5','otros_1_34_3','otros_1_34_4','otros_1_34_5','otros_1_35_3','otros_1_35_4','otros_1_35_5','otros_2_28_3','otros_2_28_4','otros_2_28_5','otros_2_30_3','otros_2_30_4','otros_2_30_5','otros_2_33_3','otros_2_33_4','otros_2_33_5','otros_2_34_3','otros_2_34_4','otros_2_34_5','otros_2_35_3','otros_2_35_4','otros_2_35_5','otros_3_28_3','otros_3_28_4','otros_3_28_5','otros_3_30_3','otros_3_30_4','otros_3_30_5','otros_3_33_3','otros_3_33_4','otros_3_33_5','otros_3_34_3','otros_3_34_4','otros_3_34_5','otros_3_35_3','otros_3_35_4','otros_3_35_5']::text[] loop if length(coalesce(p_datos->'campos'->>k,''))>4000 then raise exception 'El campo % supera los 4000 caracteres',k;end if;
 if p_accion='enviar_orientacion' and k !~ '^otros_[23]_' and coalesce(length(btrim(p_datos->'campos'->>k)),0)=0 then fallas=array_append(fallas,k);end if;
 if p_accion='enviar_orientacion' and (k like 'otros_2_%' and p.periodo_activo>=2 or k like 'otros_3_%' and p.periodo_activo=3) and coalesce(length(btrim(p_datos->'campos'->>k)),0)=0 then fallas=array_append(fallas,k);end if;
 end loop;
 if p_accion='enviar_orientacion' then
 foreach k in array array['orientacion','estudiante','acudiente','directivo'] loop if not orientacion_privado.piar_firma_valida(p_datos->'firmas'->k) then fallas=array_append(fallas,'Firma: '||k);end if;end loop;
 if cardinality(fallas)>0 then raise exception 'Faltan campos o firmas: %',array_to_string(fallas,', ');end if;
 end if;
 update public.procesos_piar set campos=p_datos->'campos',firmas=p_datos->'firmas',materias=elegidas,orientacion_enviado=p_accion='enviar_orientacion',publicada=case when p_accion='enviar_orientacion' then jsonb_build_object('campos',p_datos->'campos','firmas',p_datos->'firmas','materias',elegidas) else publicada end,version=version+1,version_orientacion=version_orientacion+1 where id=p_id;
 insert into public.piar_eventos(proceso_id,texto,actor_nombre) values(p_id,case when p_accion='enviar_orientacion' then 'Orientación envió su información. Vista previa disponible.' else 'Orientación guardó cambios en borrador.' end,actor.nombre);
 return jsonb_build_object('guardado',true);
 elsif p_accion='abrir_periodo' then
 per=(p_datos->>'periodo')::int;
 if per is distinct from p.periodo_activo+1 or per>3 then raise exception 'Abre los períodos en orden: 1, 2 y 3';end if;
 if not exists(select 1 from public.piar_convocados where proceso_id=p_id and periodo=p.periodo_activo and activo) or exists(select 1 from public.piar_convocados c where c.proceso_id=p_id and c.periodo=p.periodo_activo and c.activo and not exists(select 1 from public.piar_aportes a where a.proceso_id=p_id and a.periodo=c.periodo and a.docente_perfil_id=c.docente_id)) then raise exception 'Hay docentes pendientes en el período actual';end if;
 foreach mat in array p.materias loop if not exists(select 1 from public.piar_aportes a where a.proceso_id=p_id and a.periodo=p.periodo_activo and mat=any(a.asignaturas)) then raise exception 'Falta diligenciar la materia % en el período actual',mat;end if;end loop;
 perform orientacion_privado.piar_convocar(p_id,per);
 if not exists(select 1 from public.piar_convocados where proceso_id=p_id and periodo=per and activo) then raise exception 'Asigna docentes al curso antes de abrir el período';end if;
 update public.procesos_piar set periodo_activo=per,version=version+1 where id=p_id;
 insert into public.piar_eventos(proceso_id,texto,actor_nombre) values(p_id,'Se abrió el período '||per,actor.nombre);return '{}'::jsonb;
 elsif p_accion='sincronizar_docentes' then
 perform orientacion_privado.piar_convocar(p_id,p.periodo_activo);update public.procesos_piar set version=version+1 where id=p_id;insert into public.piar_eventos(proceso_id,texto,actor_nombre) values(p_id,'Se actualizaron los docentes convocados.',actor.nombre);return '{}'::jsonb;
 elsif p_accion='convocado' then
 doc=(p_datos->>'docente_id')::uuid;per=p.periodo_activo;
 if exists(select 1 from public.piar_aportes where proceso_id=p_id and periodo=per and docente_perfil_id=doc) then raise exception 'Un aporte enviado se conserva';end if;
 update public.piar_convocados set activo=(p_datos->>'activo')::boolean where proceso_id=p_id and periodo=per and docente_id=doc;
 update public.procesos_piar set version=version+1 where id=p_id;
 insert into public.piar_eventos(proceso_id,texto,actor_nombre) values(p_id,'Se actualizó la convocatoria docente del período '||per,actor.nombre);return '{}'::jsonb;
 elsif p_accion in ('vista_previa','documento') then
 if p.publicada is null then raise exception 'Orientación debe enviar sus anexos para habilitar la vista previa';end if;
 estado=orientacion_privado.piar_estado(p_id);
 if p_accion='documento' and not (estado->>'completo')::boolean then raise exception 'El archivo todavía no está completamente diligenciado';end if;
 return jsonb_build_object('proceso',to_jsonb(p)-'campos'-'firmas'-'publicada','estudiante',jsonb_build_object('nombre',e.nombre,'documento',e.numero_documento),'campos',p.publicada->'campos','firmas',p.publicada->'firmas','materias',p.publicada->'materias','completo',(estado->>'completo')::boolean,'aportes',coalesce((select jsonb_agg(to_jsonb(a) order by a.periodo,a.docente_nombre) from public.piar_aportes a where a.proceso_id=p_id),'[]'::jsonb));
 end if;
 raise exception 'Acción no permitida';
end$function$;


notify pgrst,'reload schema';
