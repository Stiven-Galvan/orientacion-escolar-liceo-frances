-- Catálogo solicitado. Conserva grupos históricos que ya tengan matrículas.
insert into public.grupos (anio_lectivo, grado, seccion)
select 2027, grado, seccion
from (values ('pre-kinder'), ('7'), ('8'), ('10'), ('11')) g(grado)
cross join (values ('')) s(seccion)
union all
select 2027, grado, seccion
from (values ('kinder'), ('transicion'), ('1'), ('2'), ('3'), ('4'), ('5'), ('6'), ('9')) g(grado)
cross join (values ('A'), ('B')) s(seccion)
on conflict (anio_lectivo, grado, seccion) do nothing;

alter table public.autonomo_archivos drop constraint autonomo_archivos_tamano_check;
alter table public.autonomo_archivos add constraint autonomo_archivos_tamano_check
  check (tamano between 1 and 209715200);

create table public.mensajes_equipo (
  id bigint generated always as identity primary key,
  remitente uuid not null default auth.uid(),
  destinatario uuid not null,
  texto text not null check (char_length(btrim(texto)) between 1 and 3000),
  fecha timestamptz not null default now(),
  leido_en timestamptz,
  check (destinatario <> remitente)
);
create index mensajes_equipo_enviados on public.mensajes_equipo(remitente, destinatario, id desc);
create index mensajes_equipo_recibidos on public.mensajes_equipo(destinatario, remitente, id desc);
alter table public.mensajes_equipo enable row level security;
revoke all on public.mensajes_equipo from public, anon, authenticated;
grant select, insert (destinatario,texto), update (leido_en) on public.mensajes_equipo to authenticated;

create function orientacion_privado.contacto_mensajes(p_usuario uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select (select orientacion_privado.rol_actual()) is not null and exists (
    select 1 from public.perfiles p
    where p.auth_user_id=p_usuario and p.activo
  )
$$;
revoke all on function orientacion_privado.contacto_mensajes(uuid) from public,anon,authenticated;
grant execute on function orientacion_privado.contacto_mensajes(uuid) to authenticated;

create policy mensajes_participantes on public.mensajes_equipo for select to authenticated
using ((select orientacion_privado.rol_actual()) is not null
       and (select auth.uid()) in (remitente,destinatario));
create policy mensajes_enviar on public.mensajes_equipo for insert to authenticated
with check (remitente=(select auth.uid()) and orientacion_privado.contacto_mensajes(destinatario));
create policy mensajes_leer on public.mensajes_equipo for update to authenticated
using (destinatario=(select auth.uid()) and (select orientacion_privado.rol_actual()) is not null)
with check (destinatario=(select auth.uid()) and leido_en is not null and
            (select orientacion_privado.rol_actual()) is not null);

create function orientacion_privado.contactos_mensajes()
returns table (id uuid, nombre text, rol text)
language sql stable security definer set search_path='' as $$
  select p.auth_user_id,p.nombre,p.rol::text
  from public.perfiles p
  where (select orientacion_privado.rol_actual()) is not null
    and p.activo and p.auth_user_id <> (select auth.uid())
  order by p.nombre
$$;
revoke all on function orientacion_privado.contactos_mensajes() from public,anon,authenticated;
grant execute on function orientacion_privado.contactos_mensajes() to authenticated;
create function public.contactos_mensajes()
returns table (id uuid, nombre text, rol text)
language sql stable security invoker set search_path='' as $$
  select * from orientacion_privado.contactos_mensajes()
$$;
revoke all on function public.contactos_mensajes() from public,anon,authenticated;
grant execute on function public.contactos_mensajes() to authenticated;

create table public.actividad_equipo (
  id bigint primary key,
  actor_id uuid not null,
  actor_nombre text not null,
  modulo text not null,
  accion text not null,
  fecha timestamptz not null
);
alter table public.actividad_equipo enable row level security;
revoke all on public.actividad_equipo from public,anon,authenticated;
grant select on public.actividad_equipo to authenticated;
create policy actividad_equipo_lectura on public.actividad_equipo for select to authenticated
using ((select orientacion_privado.rol_actual()) is not null);

-- Solo comparte el actor, la operación y el módulo, sin nombres de estudiantes
-- ni identificadores, documentos o contenido de las fichas.
create function orientacion_privado.publicar_actividad_equipo()
returns trigger language plpgsql security definer set search_path='' as $$
declare modulo text;
begin
  if new.actor_auth_id is null or new.actor_nombre is null then return new; end if;
  modulo := case new.tabla
    when 'observaciones_docentes' then 'Observación docente'
    when 'remisiones' then 'Remisiones'
    when 'entrevistas_admision' then 'Admisiones'
    when 'admisiones_vinculos' then 'Admisiones'
    when 'procesos_piar' then 'PIAR'
    when 'piar_aportes' then 'PIAR'
    when 'estudiantes' then 'Estudiantes'
    when 'orientacion_casos' then 'Seguimiento'
    when 'procesos_autonomos' then 'Procesos autónomos'
    when 'intervenciones' then 'Intervenciones'
    when 'agenda_citas' then 'Agenda'
  end;
  if modulo is not null and new.accion in ('INSERT','UPDATE','DELETE') then
    insert into public.actividad_equipo values
      (new.id,new.actor_auth_id,new.actor_nombre,modulo,new.accion,new.fecha);
  end if;
  return new;
end $$;
revoke all on function orientacion_privado.publicar_actividad_equipo() from public,anon,authenticated;
create trigger avisar_cambio_equipo after insert on public.historial
for each row execute function orientacion_privado.publicar_actividad_equipo();

alter table public.admisiones_vinculos add column clasificacion_admitida text
  check (clasificacion_admitida in ('verde','amarillo','azul','morado','rojo'));
alter table public.orientacion_casos add column admision_entrevista_id uuid;
create unique index seguimiento_admision_unico on public.orientacion_casos(admision_entrevista_id)
where admision_entrevista_id is not null;

create function orientacion_privado.preparar_clasificacion_admitida()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  select color into new.clasificacion_admitida
  from public.admision_clasificaciones where entrevista_id=new.entrevista_id;
  return new;
end $$;
revoke all on function orientacion_privado.preparar_clasificacion_admitida() from public,anon,authenticated;
create trigger capturar_clasificacion_admitida before insert on public.admisiones_vinculos
for each row execute function orientacion_privado.preparar_clasificacion_admitida();

create function orientacion_privado.procesar_clasificacion_admitida()
returns trigger language plpgsql security definer set search_path='' as $$
declare autor uuid; responsable uuid; actor_nombre text;
begin
  select e.creado_por into autor from public.entrevistas_admision e where e.id=new.entrevista_id;
  select p.id into responsable from public.perfiles p
    where p.auth_user_id=autor and p.rol='orientador' and p.activo;
  select p.nombre into actor_nombre from public.perfiles p where p.auth_user_id=auth.uid();
  if new.clasificacion_admitida='morado' then
    insert into public.procesos_piar(estudiante_id,anio_lectivo,iniciado_por,iniciado_nombre)
    values(new.estudiante_id,new.anio_lectivo,coalesce(auth.uid(),autor),coalesce(actor_nombre,'Admisiones'))
    on conflict (estudiante_id,anio_lectivo) do nothing;
  elsif new.clasificacion_admitida='azul' then
    insert into public.orientacion_casos(estudiante_id,responsable_id,proxima_accion,vence_el,admision_entrevista_id)
    values(new.estudiante_id,responsable,'Revisar el ingreso y programar el primer seguimiento.',
      greatest(make_date(new.anio_lectivo,1,1), (now() at time zone 'America/Bogota')::date)+7,new.entrevista_id)
    on conflict (admision_entrevista_id) where admision_entrevista_id is not null do nothing;
  end if;
  return new;
end $$;
revoke all on function orientacion_privado.procesar_clasificacion_admitida() from public,anon,authenticated;
create trigger activar_proceso_por_admision after insert on public.admisiones_vinculos
for each row execute function orientacion_privado.procesar_clasificacion_admitida();

-- Si un docente se asigna después de la matrícula, actualiza la convocatoria
-- del período vigente sin reactivar una convocatoria retirada manualmente.
create function orientacion_privado.convocar_piar_por_curso()
returns trigger language plpgsql security definer set search_path='' as $$
declare proceso record;
begin
  for proceso in
    select p.id,p.periodo_activo from public.procesos_piar p
    join public.matriculas m on m.estudiante_id=p.estudiante_id and m.anio_lectivo=p.anio_lectivo
    where m.grupo_id=new.grupo_id
  loop
    perform orientacion_privado.piar_convocar(proceso.id,proceso.periodo_activo);
  end loop;
  return new;
end $$;
revoke all on function orientacion_privado.convocar_piar_por_curso() from public,anon,authenticated;
create trigger convocar_piar_al_asignar_docente after insert or update of activo,grupo_id on public.docentes_cursos
for each row when (new.activo) execute function orientacion_privado.convocar_piar_por_curso();
create trigger convocar_piar_al_matricular after insert or update of grupo_id on public.matriculas
for each row execute function orientacion_privado.convocar_piar_por_curso();

CREATE OR REPLACE FUNCTION orientacion_privado.admitir_aspirante(p_entrevista_id uuid, p_datos jsonb, p_confirmar_existente boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare existente public.estudiantes%rowtype; vinculo public.admisiones_vinculos%rowtype; resultado jsonb; estudiante uuid; tipo text; documento text; grado_e text; anio integer; seccion_e text; conserva boolean:=false;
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
 select * into existente from public.estudiantes where tipo_documento=tipo and numero_documento=documento;
 if found and existente.eliminando then raise exception 'El estudiante tiene una eliminación pendiente'; end if;
 if found then
  if not coalesce(p_confirmar_existente,false) then
   return jsonb_build_object('requiere_confirmacion',true,'estudiante_id',existente.id,'nombre_existente',existente.nombre);
  end if;
  estudiante:=existente.id;
  conserva:=exists(select 1 from public.matriculas where estudiante_id=estudiante and anio_lectivo=anio);
  if not conserva then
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
   resultado:=orientacion_privado.admitir_aspirante(e.id,case when p_datos ? 'salon_admision' then e.datos || jsonb_build_object('grupo',p_datos->>'salon_admision') else e.datos end,coalesce((p_datos->>'confirmar_existente')::boolean,false));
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

CREATE OR REPLACE FUNCTION orientacion_privado.mis_estudiantes_cursos(p_anio integer, p_grupo uuid, p_busqueda text, p_pagina integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare docente uuid;
begin
 if auth.uid() is null or coalesce(orientacion_privado.rol_actual(),'')<>'docente' then raise exception 'Esta consulta requiere una cuenta docente activa'; end if;
 if p_anio is not null and p_anio not between 2000 and 2100 then raise exception 'Selecciona un año válido'; end if;
 select id into docente from public.perfiles where auth_user_id=auth.uid() and rol='docente' and activo and not requiere_cambio_password;
 return (
 with cursos as(select g.id,g.anio_lectivo,g.grado,g.seccion from public.docentes_cursos d join public.grupos g on g.id=d.grupo_id where d.docente_perfil_id=docente and d.activo and (p_anio is null or g.anio_lectivo=p_anio)),
 base as(
 select e.id,e.nombre,m.anio_lectivo,g.id as grupo_id,g.grado,g.seccion,o.pendientes,o.enviados,adm.clasificacion_admitida,case when exists(select 1 from public.piar_convocados pc where pc.proceso_id=pr.id and pc.docente_id=docente and pc.activo) then pr.id end as piar_id,pr.periodo_activo as piar_periodo
 from public.matriculas m join cursos g on g.id=m.grupo_id join public.estudiantes e on e.id=m.estudiante_id left join public.procesos_piar pr on pr.estudiante_id=e.id and pr.anio_lectivo=m.anio_lectivo
 left join lateral (select v.clasificacion_admitida from public.admisiones_vinculos v where v.estudiante_id=e.id and v.anio_lectivo=m.anio_lectivo and v.clasificacion_admitida is not null order by v.entrevista_id limit 1) adm on true
 cross join lateral (
 select count(*) filter(where enviado_en is null) as pendientes,count(*) filter(where enviado_en is not null and enviado_por=auth.uid()) as enviados
 from public.observaciones_docentes where estudiante_id=e.id and anio_lectivo=m.anio_lectivo and docente_perfil_id=docente
 ) o
 where not e.archivado and not e.eliminando and e.estado='activo' and (adm.clasificacion_admitida is not null or o.pendientes+o.enviados>0 or exists(select 1 from public.piar_convocados pc where pc.proceso_id=pr.id and pc.docente_id=docente and pc.activo))
 and (p_grupo is null or g.id=p_grupo)
 and (coalesce(btrim(p_busqueda),'')='' or position(lower(btrim(p_busqueda)) in lower(e.nombre))>0)
 ), pagina as(select * from base order by nombre,anio_lectivo desc,id limit 25 offset (least(greatest(coalesce(p_pagina,1),1),100000)-1)*25)
 select jsonb_build_object('grupos',coalesce((select jsonb_agg(to_jsonb(g) order by g.grado,g.seccion) from cursos g),'[]'::jsonb),'estudiantes',coalesce((select jsonb_agg(to_jsonb(e) order by e.nombre,e.anio_lectivo desc,e.id) from pagina e),'[]'::jsonb),'total',(select count(*) from base))
 );
end $function$;


-- Los soportes grandes se almacenan por partes de 16 MiB en el mismo
-- bucket privado, manteniendo el tope de Storage del proyecto.
create function orientacion_privado.objetos_archivo_autonomo(p_ruta text,p_tamano bigint)
returns table (ruta text,tamano bigint)
language sql immutable security invoker set search_path='' as $$
  select p_ruta,p_tamano where p_tamano<=20971520
  union all
  select p_ruta||'.parte-'||n,least(16777216,p_tamano-(n-1)*16777216)
  from generate_series(1::bigint,(p_tamano+16777215)/16777216) n
  where p_tamano>20971520
$$;
revoke all on function orientacion_privado.objetos_archivo_autonomo(text,bigint) from public,anon,authenticated;

CREATE OR REPLACE FUNCTION orientacion_privado.autonomo_archivo_acceso(p_ruta text, p_operacion text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select auth.uid() is not null and orientacion_privado.rol_actual() in ('orientador','superadministrador','desarrollador') and exists(select 1 from public.autonomo_archivos a join public.procesos_autonomos p on p.id=a.proceso_id join public.estudiantes e on e.id=p.estudiante_id where a.ruta=split_part(p_ruta,'.parte-',1) and p_ruta in (select ruta from orientacion_privado.objetos_archivo_autonomo(a.ruta,a.tamano)) and case p_operacion when 'leer' then not p.eliminando and not a.retirando when 'subir' then not p.eliminando and not e.eliminando and not a.completo and not a.retirando and (orientacion_privado.rol_actual() in ('superadministrador','desarrollador') or p.autor_id=(select id from public.perfiles where auth_user_id=auth.uid())) when 'borrar' then (p.eliminando and orientacion_privado.rol_actual() in ('superadministrador','desarrollador')) or (a.retirando and not e.eliminando and (orientacion_privado.rol_actual() in ('superadministrador','desarrollador') or (not a.completo and p.autor_id=(select id from public.perfiles where auth_user_id=auth.uid())))) else false end);
$function$;

CREATE OR REPLACE FUNCTION orientacion_privado.autonomo_flujo(p_accion text, p_id uuid DEFAULT NULL::uuid, p_datos jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare ro text:=orientacion_privado.rol_actual();actor public.perfiles%rowtype;r public.procesos_autonomos%rowtype;ar public.autonomo_archivos%rowtype;e public.estudiantes%rowtype;sid uuid;viejo uuid;bus text;obs text;ficha jsonb;
begin
 if auth.uid() is null or coalesce(ro,'') not in ('orientador','superadministrador','desarrollador') then raise exception using errcode='42501',message='No tienes acceso a Procesos autónomos';end if;
 if p_datos is null or jsonb_typeof(p_datos)<>'object' or length(p_datos::text)>30000 then raise exception 'Contenido no válido';end if;
 select * into actor from public.perfiles where auth_user_id=auth.uid();
 if p_accion='listar' then
  bus:=lower(btrim(coalesce(p_datos->>'busqueda','')));sid:=nullif(p_datos->>'estudiante_id','')::uuid;
  return coalesce((select jsonb_agg(to_jsonb(q) order by q.actualizado_en desc,q.id) from(select pa.id,pa.estudiante_id,pa.estudiante_nombre,pa.curso,left(pa.observacion,240) observacion,pa.version,pa.completo,pa.autor_id,pa.autor_nombre,pa.creado_en,pa.actualizado_en,pa.eliminando,(select count(*) from public.autonomo_archivos a where a.proceso_id=pa.id) total_archivos,(select count(*) from public.autonomo_archivos a where a.proceso_id=pa.id and a.completo and not a.retirando) archivos_completos from public.procesos_autonomos pa where (sid is null or pa.estudiante_id=sid) and (bus='' or strpos(lower(pa.estudiante_nombre||' '||pa.curso||' '||pa.observacion||' '||pa.autor_nombre),bus)>0) order by pa.actualizado_en desc,pa.id limit 500)q),'[]'::jsonb);
 end if;
 if p_id is null then raise exception 'Falta identificar el registro';end if;
 select estudiante_id into viejo from public.procesos_autonomos where id=p_id;sid:=coalesce(viejo,nullif(p_datos->>'estudiante_id','')::uuid);
 if sid is not null then select * into e from public.estudiantes where id=sid for update;end if;
 select * into r from public.procesos_autonomos where id=p_id for update;
 if p_accion='detalle' then
  if r.id is null then raise exception 'Registro no disponible';end if;
  return jsonb_build_object('registro',to_jsonb(r),'archivos',coalesce((select jsonb_agg(to_jsonb(a) order by a.creado_en,a.id) from public.autonomo_archivos a where a.proceso_id=p_id),'[]'::jsonb),'historial',coalesce((select jsonb_agg(to_jsonb(qh) order by qh.fecha desc,qh.id desc) from(select h.* from orientacion_privado.autonomo_historial h where h.registro_id=p_id order by h.fecha desc,h.id desc limit 100)qh),'[]'::jsonb));
 end if;
 if r.id is not null and ro='orientador' and r.autor_id<>actor.id then raise exception using errcode='42501',message='Solo puedes modificar tus propios registros';end if;
 if r.eliminando and p_accion not in ('preparar_eliminacion','eliminar') then raise exception 'El registro está en proceso de eliminación';end if;
 if e.eliminando and p_accion not in ('preparar_eliminacion','eliminar') then raise exception 'La ficha se está eliminando';end if;
 if p_accion='guardar' then
  if e.id is null then raise exception 'Selecciona una ficha existente';end if;
  if r.id is not null and (r.estudiante_id is distinct from nullif(p_datos->>'estudiante_id','')::uuid or (p_datos->>'version')::int is distinct from r.version) then raise exception 'La ficha del registro es fija o el registro cambió. Actualiza antes de guardar';end if;
  obs:=btrim(coalesce(p_datos->>'observacion',''));if length(obs) not between 3 and 12000 then raise exception 'Completa la observación, entre 3 y 12000 caracteres';end if;
  if r.id is null then
   ficha:=orientacion_privado.estudiante_para_intervencion(e,(now() at time zone 'America/Bogota')::date);
   insert into public.procesos_autonomos(id,estudiante_id,estudiante_nombre,curso,observacion,autor_id,autor_nombre) values(p_id,e.id,e.nombre,ficha->>'curso',obs,actor.id,actor.nombre) returning * into r;
  elsif r.observacion<>obs then update public.procesos_autonomos set observacion=obs,version=version+1,actualizado_en=now() where id=p_id returning * into r;end if;
  return to_jsonb(r);
 end if;
 if r.id is null then raise exception 'Primero guarda el registro';end if;
 if p_accion in ('preparar_eliminacion','eliminar') then
  if ro not in ('superadministrador','desarrollador') then raise exception using errcode='42501',message='Solo administración puede eliminar registros';end if;
  if p_accion='preparar_eliminacion' then if not r.eliminando then update public.procesos_autonomos set eliminando=true where id=p_id;end if;return coalesce((select jsonb_agg(o.name) from public.autonomo_archivos a join storage.objects o on o.bucket_id='procesos-autonomos' and o.name in (select ruta from orientacion_privado.objetos_archivo_autonomo(a.ruta,a.tamano)) where a.proceso_id=p_id),'[]'::jsonb);end if;
  if not r.eliminando or exists(select 1 from storage.objects o join public.autonomo_archivos a on o.name in (select ruta from orientacion_privado.objetos_archivo_autonomo(a.ruta,a.tamano)) and o.bucket_id='procesos-autonomos' where a.proceso_id=p_id) then raise exception 'Termina de retirar los archivos antes de eliminar';end if;
  delete from public.procesos_autonomos where id=p_id;return jsonb_build_object('eliminado',true);
 end if;
 if p_accion='reservar_archivo' then
  if (p_datos->>'version')::int is distinct from r.version then raise exception 'El registro cambió. Actualiza antes de adjuntar';end if;
  select * into ar from public.autonomo_archivos where id=(p_datos->>'id')::uuid for update;
  if ar.id is not null then
   if ar.proceso_id<>p_id or ar.nombre is distinct from p_datos->>'nombre' or ar.tipo is distinct from p_datos->>'tipo' or ar.tamano is distinct from (p_datos->>'tamano')::bigint or ar.retirando then raise exception 'El archivo no coincide con la carga pendiente';end if;
  else
   if (select count(*) from public.autonomo_archivos where proceso_id=p_id)>=10 then raise exception 'Máximo 10 archivos por registro';end if;
   insert into public.autonomo_archivos(id,proceso_id,estudiante_id,nombre,tipo,tamano,ruta,creado_por,creado_nombre) values((p_datos->>'id')::uuid,p_id,r.estudiante_id,p_datos->>'nombre',p_datos->>'tipo',(p_datos->>'tamano')::bigint,p_id::text||'/'||(p_datos->>'id'),auth.uid(),actor.nombre) returning * into ar;
   update public.procesos_autonomos set completo=false,actualizado_en=now() where id=p_id;
  end if;
  return to_jsonb(ar)||jsonb_build_object('partes_subidas',coalesce((select jsonb_agg(o.name) from storage.objects o join orientacion_privado.objetos_archivo_autonomo(ar.ruta,ar.tamano) p on p.ruta=o.name where o.bucket_id='procesos-autonomos' and (o.metadata->>'size')::bigint=p.tamano and o.metadata->>'mimetype'=ar.tipo),'[]'::jsonb));
 elsif p_accion='confirmar_archivo' then
  select * into ar from public.autonomo_archivos where id=(p_datos->>'archivo_id')::uuid and proceso_id=p_id for update;
  if ar.id is null or ar.retirando then raise exception 'Archivo no disponible';end if;
  if not ar.completo then
   if exists(select 1 from orientacion_privado.objetos_archivo_autonomo(ar.ruta,ar.tamano) p where not exists(select 1 from storage.objects o where o.bucket_id='procesos-autonomos' and o.name=p.ruta and o.metadata->>'mimetype'=ar.tipo and (o.metadata->>'size')::bigint=p.tamano)) then raise exception 'El archivo no terminó de guardarse';end if;
   update public.autonomo_archivos set completo=true,confirmado_en=now() where id=ar.id returning * into ar;update public.procesos_autonomos set actualizado_en=now() where id=p_id;
  end if;return to_jsonb(ar);
 elsif p_accion='finalizar' then
  if not exists(select 1 from public.autonomo_archivos where proceso_id=p_id) or exists(select 1 from public.autonomo_archivos where proceso_id=p_id and (not completo or retirando)) then raise exception 'Agrega al menos un archivo y termina las cargas pendientes';end if;
  if not r.completo then update public.procesos_autonomos set completo=true,actualizado_en=now() where id=p_id returning * into r;end if;return to_jsonb(r);
 elsif p_accion in ('preparar_borrado_archivo','quitar_archivo') then
  select * into ar from public.autonomo_archivos where id=(p_datos->>'archivo_id')::uuid and proceso_id=p_id for update;
  if ar.id is null then return null;end if;
  if ro='orientador' and ar.completo then raise exception using errcode='42501',message='Solo administración puede retirar archivos ya confirmados';end if;
  if p_accion='preparar_borrado_archivo' then
   if not ar.retirando then update public.autonomo_archivos set retirando=true where id=ar.id returning * into ar;update public.procesos_autonomos set completo=false,actualizado_en=now() where id=p_id;end if;return to_jsonb(ar);
  end if;
  if not ar.retirando or exists(select 1 from storage.objects o where o.bucket_id='procesos-autonomos' and o.name in (select ruta from orientacion_privado.objetos_archivo_autonomo(ar.ruta,ar.tamano))) then raise exception 'Primero retira el archivo del almacenamiento';end if;
  delete from public.autonomo_archivos where id=ar.id;update public.procesos_autonomos set completo=false,actualizado_en=now() where id=p_id;return null;
 end if;
 raise exception 'Acción de Procesos autónomos no válida';
end $function$;

CREATE OR REPLACE FUNCTION orientacion_privado.baja_estudiante(p_id uuid, p_confirmacion text, p_finalizar boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare e public.estudiantes%rowtype; entrevistas uuid[]; rutas jsonb; evidencias_rutas jsonb; remisiones_rutas jsonb;intervenciones_rutas jsonb;autonomos_rutas jsonb;especiales_rutas jsonb;
begin
 if auth.uid() is null or coalesce(orientacion_privado.rol_actual(),'') not in ('superadministrador','desarrollador') then raise exception 'Solo superadministradores y desarrollador pueden eliminar estudiantes'; end if;
 select * into e from public.estudiantes where id=p_id for update;
 if not found then return jsonb_build_object('eliminado',true); end if;
 perform 1 from public.intervenciones i where exists(select 1 from public.intervencion_estudiantes ie where ie.intervencion_id=i.id and ie.estudiante_id=p_id) order by i.id for update;
 perform 1 from public.procesos_autonomos where estudiante_id=p_id order by id for update;
 perform 1 from public.actividad_actas ac where ac.tipo in ('remision_eps','remision_comisaria') and ac.datos->>'estudiante_id'=p_id::text order by ac.id for update;
 if p_confirmacion is distinct from e.nombre then raise exception 'La confirmación del nombre no coincide'; end if;
 select coalesce(array_agg(id order by id),'{}'::uuid[]) into entrevistas from public.entrevistas_admision where estudiante_id=p_id;
 perform 1 from public.entrevistas_admision where id=any(entrevistas) order by id for update;
 if not p_finalizar then
  update public.estudiantes set eliminando=true,actualizado_en=now() where id=p_id and not eliminando;
  update public.entrevistas_admision set eliminando=true,borrado_motivo='estudiante',borrado_por=auth.uid(),version=version+1,actualizado_en=now() where id=any(entrevistas) and (not eliminando or borrado_motivo is distinct from 'estudiante');
  select coalesce(jsonb_agg(name),'[]'::jsonb) into rutas from storage.objects where bucket_id='admisiones-soportes' and split_part(name,'/',1)=any(array(select id::text from unnest(entrevistas) as x(id)));
  select coalesce(jsonb_agg(s.name),'[]'::jsonb) into evidencias_rutas from storage.objects s where s.bucket_id='observacion-evidencias' and split_part(s.name,'/',1) in(select id::text from public.observaciones_docentes where estudiante_id=p_id);
  select coalesce(jsonb_agg(o.name),'[]'::jsonb) into remisiones_rutas from storage.objects o where o.bucket_id='remisiones-soportes' and split_part(o.name,'/',1) in(select r.id::text from public.remisiones r where r.estudiante_id=p_id);
  update public.intervenciones i set eliminando=true where not i.eliminando and exists(select 1 from public.intervencion_estudiantes ie where ie.intervencion_id=i.id and ie.estudiante_id=p_id) and not exists(select 1 from public.intervencion_estudiantes ie where ie.intervencion_id=i.id and ie.estudiante_id<>p_id);
  select coalesce(jsonb_agg(o.name),'[]'::jsonb) into intervenciones_rutas from storage.objects o join public.intervencion_documentos d on d.ruta=o.name and o.bucket_id='intervenciones-archivos' where exists(select 1 from public.intervencion_estudiantes ie where ie.intervencion_id=d.intervencion_id and ie.estudiante_id=p_id) and not exists(select 1 from public.intervencion_estudiantes ie where ie.intervencion_id=d.intervencion_id and ie.estudiante_id<>p_id);
  update public.procesos_autonomos set eliminando=true where estudiante_id=p_id and not eliminando;
  select coalesce(jsonb_agg(o.name),'[]'::jsonb) into autonomos_rutas from storage.objects o join public.autonomo_archivos a on o.name in (select ruta from orientacion_privado.objetos_archivo_autonomo(a.ruta,a.tamano)) and o.bucket_id='procesos-autonomos' where a.estudiante_id=p_id;
  update public.actividad_actas set eliminando=true where tipo in ('remision_eps','remision_comisaria') and datos->>'estudiante_id'=p_id::text and not eliminando;
  select coalesce(jsonb_agg(o.name),'[]'::jsonb) into especiales_rutas from storage.objects o join public.actividad_pdfs ap on ap.ruta=o.name and o.bucket_id='actividades-archivos' join public.actividad_actas ac on ac.id=ap.acta_id where ac.tipo in ('remision_eps','remision_comisaria') and ac.datos->>'estudiante_id'=p_id::text;
  return jsonb_build_object('especiales_rutas',especiales_rutas,'autonomos_rutas',autonomos_rutas,'intervenciones_rutas',intervenciones_rutas,'remisiones_rutas',remisiones_rutas,'rutas',rutas,'evidencias_rutas',evidencias_rutas,'entrevistas',cardinality(entrevistas));
 end if;
 if not e.eliminando then raise exception 'Primero prepara la eliminación del estudiante'; end if;
 if exists(select 1 from public.entrevistas_admision where id=any(entrevistas) and not eliminando) then raise exception 'Hay una entrevista que no se preparó para borrar'; end if;
 if exists(select 1 from storage.objects where bucket_id='admisiones-soportes' and split_part(name,'/',1)=any(array(select id::text from unnest(entrevistas) as x(id)))) then raise exception 'Falta retirar los soportes del estudiante'; end if;
 if exists(select 1 from storage.objects s where s.bucket_id='observacion-evidencias' and split_part(s.name,'/',1) in(select id::text from public.observaciones_docentes where estudiante_id=p_id)) then raise exception 'Falta retirar las evidencias de observación docente'; end if;
 if exists(select 1 from storage.objects o where o.bucket_id='remisiones-soportes' and split_part(o.name,'/',1) in(select r.id::text from public.remisiones r where r.estudiante_id=p_id)) then raise exception 'Falta retirar los adjuntos de remisiones del estudiante';end if;
 if exists(select 1 from storage.objects o join public.intervencion_documentos d on d.ruta=o.name and o.bucket_id='intervenciones-archivos' where exists(select 1 from public.intervencion_estudiantes ie where ie.intervencion_id=d.intervencion_id and ie.estudiante_id=p_id) and not exists(select 1 from public.intervencion_estudiantes ie where ie.intervencion_id=d.intervencion_id and ie.estudiante_id<>p_id)) then raise exception 'Falta retirar los PDF o listados de intervenciones. Reintenta la eliminación del expediente';end if;
 if exists(select 1 from storage.objects o join public.autonomo_archivos a on o.name in (select ruta from orientacion_privado.objetos_archivo_autonomo(a.ruta,a.tamano)) and o.bucket_id='procesos-autonomos' where a.estudiante_id=p_id) then raise exception 'Falta retirar los archivos de procesos autónomos';end if;
 delete from public.procesos_autonomos where estudiante_id=p_id;
 delete from public.intervenciones i where exists(select 1 from public.intervencion_estudiantes ie where ie.intervencion_id=i.id and ie.estudiante_id=p_id) and not exists(select 1 from public.intervencion_estudiantes ie where ie.intervencion_id=i.id and ie.estudiante_id<>p_id);
 update public.intervenciones i set estudiantes=coalesce((select jsonb_agg(x) from jsonb_array_elements(i.estudiantes)x where x->>'id'<>p_id::text),'[]'::jsonb),version=version+1,actualizado_en=now() where exists(select 1 from public.intervencion_estudiantes ie where ie.intervencion_id=i.id and ie.estudiante_id=p_id);
 delete from public.intervencion_estudiantes where estudiante_id=p_id;
 delete from public.admisiones_vinculos where estudiante_id=p_id or entrevista_id=any(entrevistas);
 delete from public.entrevistas_admision where id=any(entrevistas);
 delete from public.matriculas where estudiante_id=p_id;
 if exists(select 1 from storage.objects o join public.actividad_pdfs ap on ap.ruta=o.name and o.bucket_id='actividades-archivos' join public.actividad_actas ac on ac.id=ap.acta_id where ac.tipo in ('remision_eps','remision_comisaria') and ac.datos->>'estudiante_id'=p_id::text) then raise exception 'Falta retirar los PDF de remisiones especiales';end if;
 delete from public.actividad_actas where tipo in ('remision_eps','remision_comisaria') and datos->>'estudiante_id'=p_id::text;
 delete from public.estudiantes where id=p_id;
 return jsonb_build_object('eliminado',true);
end $function$;



create policy protocolos_pdf_reemplazo on storage.objects for update to authenticated
using (bucket_id='protocolos-pdf' and
  orientacion_privado.audiencia_protocolo(name) is not null and
  ((select orientacion_privado.rol_actual()) in ('superadministrador','desarrollador')
    or ((select orientacion_privado.rol_actual())='orientador' and owner_id=(select auth.uid())::text)))
with check (bucket_id='protocolos-pdf' and
  orientacion_privado.audiencia_protocolo(name) is not null and
  coalesce(metadata->>'mimetype','application/pdf')='application/pdf' and
  ((select orientacion_privado.rol_actual()) in ('superadministrador','desarrollador')
    or ((select orientacion_privado.rol_actual())='orientador' and owner_id=(select auth.uid())::text)));

notify pgrst,'reload schema';
