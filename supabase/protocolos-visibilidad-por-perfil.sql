-- La audiencia forma parte de la ruta del PDF. Las cargas directa y reanudable
-- usan el mismo identificador y la misma política de Storage.
create function orientacion_privado.audiencia_protocolo(p_ruta text)
returns text language sql immutable security invoker set search_path='' as $$
 select case
   when p_ruta ~ '^biblioteca/[0-9a-f-]{36}--[A-Za-z0-9_-]{1,120}[.]pdf$' then 'todos'
   else substring(p_ruta from '^biblioteca/[0-9a-f-]{36}--aud[.](todos|c|d|o|cd|co|do|cdo)[.][A-Za-z0-9_-]{1,120}[.]pdf$')
 end;
$$;

create or replace function orientacion_privado.pdf_editable_por_orientador(p_bucket text,p_ruta text)
returns boolean language sql immutable security invoker set search_path='' as $$
 select coalesce(case p_bucket
   when 'estudiantes-documentos-pdf' then
     p_ruta ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}--[A-Za-z0-9_-]{1,120}[.]pdf$'
   when 'admisiones-soportes' then
     p_ruta ~ '^[0-9a-f-]{36}/posterior-[0-9a-f-]{36}--[A-Za-z0-9_-]{1,120}[.]pdf$'
   when 'protocolos-pdf' then orientacion_privado.audiencia_protocolo(p_ruta) is not null
   else false end,false);
$$;

create function orientacion_privado.protocolo_visible(p_audiencia text,p_rol text,p_autor boolean)
returns boolean language sql immutable security invoker set search_path='' as $$
 select coalesce(
   p_rol in ('superadministrador','desarrollador')
   or (p_rol='orientador' and p_autor)
   or (p_audiencia='todos' and p_rol in ('docente','orientador','coordinacion_academica','coordinacion_convivencial'))
   or case p_rol
     when 'docente' then strpos(p_audiencia,'d')>0
     when 'orientador' then strpos(p_audiencia,'o')>0
     when 'coordinacion_academica' then strpos(p_audiencia,'c')>0
     when 'coordinacion_convivencial' then strpos(p_audiencia,'c')>0
     else false end, false);
$$;

revoke all on function orientacion_privado.audiencia_protocolo(text),
  orientacion_privado.protocolo_visible(text,text,boolean) from public,anon,authenticated;
grant execute on function orientacion_privado.audiencia_protocolo(text),
  orientacion_privado.protocolo_visible(text,text,boolean) to authenticated;

alter policy protocolos_pdf_lectura on storage.objects using (
  bucket_id='protocolos-pdf'
  and orientacion_privado.protocolo_visible(
    orientacion_privado.audiencia_protocolo(name),
    (select orientacion_privado.rol_actual()),
    owner_id=(select auth.uid())::text
  )
);

alter policy protocolos_pdf_subida on storage.objects with check (
  bucket_id='protocolos-pdf'
  and name ~ '^biblioteca/[0-9a-f-]{36}--aud[.]'
  and orientacion_privado.audiencia_protocolo(name) is not null
  and (select orientacion_privado.rol_actual()) in ('orientador','superadministrador','desarrollador')
);

notify pgrst,'reload schema';
