create function orientacion_privado.pdf_editable_por_orientador(p_bucket text,p_ruta text)
returns boolean language sql immutable security invoker set search_path='' as $$
 select coalesce(case p_bucket
   when 'estudiantes-documentos-pdf' then
     p_ruta ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}--[A-Za-z0-9_-]{1,120}[.]pdf$'
   when 'admisiones-soportes' then
     p_ruta ~ '^[0-9a-f-]{36}/posterior-[0-9a-f-]{36}--[A-Za-z0-9_-]{1,120}[.]pdf$'
   when 'protocolos-pdf' then
     p_ruta ~ '^biblioteca/[0-9a-f-]{36}--[A-Za-z0-9_-]{1,120}[.]pdf$'
   else false end,false);
$$;

create function orientacion_privado.orientador_puede_borrar_pdf(p_bucket text,p_ruta text,p_propietario text)
returns boolean language sql stable security invoker set search_path='' as $$
 select coalesce(p_propietario=(select auth.uid())::text and (select orientacion_privado.rol_actual())='orientador'
   and orientacion_privado.pdf_editable_por_orientador(p_bucket,p_ruta)
   and case p_bucket
     when 'estudiantes-documentos-pdf' then orientacion_privado.acceso_documentos_estudiante(p_ruta,'subir')
     when 'admisiones-soportes' then orientacion_privado.acceso_soporte_posterior(p_ruta,'subir')
     when 'protocolos-pdf' then true
     else false end,false);
$$;

revoke all on function orientacion_privado.pdf_editable_por_orientador(text,text),
  orientacion_privado.orientador_puede_borrar_pdf(text,text,text) from public,anon,authenticated;
grant execute on function orientacion_privado.pdf_editable_por_orientador(text,text),
  orientacion_privado.orientador_puede_borrar_pdf(text,text,text) to authenticated;

create policy orientador_borra_pdf_propio on storage.objects for delete to authenticated
using (orientacion_privado.orientador_puede_borrar_pdf(bucket_id,name,owner_id));

-- El reemplazo puede cambiar el propietario de un objeto. Para orientación, la
-- fila existente también tiene que ser propia antes de permitir un reemplazo.
create policy orientador_reemplaza_pdf_propio on storage.objects as restrictive for update to authenticated
using (
  not orientacion_privado.pdf_editable_por_orientador(bucket_id,name)
  or (select orientacion_privado.rol_actual()) is distinct from 'orientador'
  or owner_id=(select auth.uid())::text
)
with check (
  not orientacion_privado.pdf_editable_por_orientador(bucket_id,name)
  or (select orientacion_privado.rol_actual()) is distinct from 'orientador'
  or owner_id=(select auth.uid())::text
);

create function public.permisos_documentos_pdf(p_bucket text,p_carpeta text)
returns jsonb language sql stable security invoker set search_path='' as $$
 with perfil as (select orientacion_privado.rol_actual()='orientador' as orientador)
 select jsonb_build_object('solo_propios',coalesce(perfil.orientador,false),'propios',
   case when perfil.orientador then coalesce((
     select jsonb_agg(o.name) from storage.objects o
     where o.bucket_id=p_bucket
       and split_part(o.name,'/',1)=p_carpeta
       and orientacion_privado.orientador_puede_borrar_pdf(o.bucket_id,o.name,o.owner_id)
   ),'[]'::jsonb) else '[]'::jsonb end)
 from perfil;
$$;

revoke all on function public.permisos_documentos_pdf(text,text) from public,anon,authenticated;
grant execute on function public.permisos_documentos_pdf(text,text) to authenticated;
notify pgrst,'reload schema';
