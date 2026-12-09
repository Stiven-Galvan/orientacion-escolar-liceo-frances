insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('protocolos-pdf','protocolos-pdf',false,20971520,array['application/pdf']);

create function orientacion_privado.acceso_soporte_posterior(p_ruta text,p_accion text)
returns boolean language plpgsql stable security definer set search_path='' as $$
declare
  entrevista public.entrevistas_admision%rowtype;
  rol text := orientacion_privado.rol_actual();
begin
  if auth.uid() is null or coalesce(rol,'') not in ('orientador','superadministrador','desarrollador')
    or p_ruta !~ '^[0-9a-f-]{36}/posterior-[0-9a-f-]{36}--[A-Za-z0-9_-]{1,120}[.]pdf$' then
    return false;
  end if;

  if p_accion in ('leer','borrar') then
    return orientacion_privado.acceso_soporte(split_part(p_ruta,'/',1)||'/soporte',p_accion);
  end if;
  if p_accion <> 'subir' then return false; end if;

  select * into entrevista from public.entrevistas_admision
    where id=split_part(p_ruta,'/',1)::uuid;
  return coalesce(
    entrevista.estado in ('Pendiente','Sin seguimiento','Admitido')
    and not entrevista.eliminando
    and (rol in ('superadministrador','desarrollador') or entrevista.creado_por=auth.uid()), false);
exception when invalid_text_representation then return false;
end $$;

revoke all on function orientacion_privado.acceso_soporte_posterior(text,text) from public,anon,authenticated;
grant execute on function orientacion_privado.acceso_soporte_posterior(text,text) to authenticated;

create policy admisiones_posteriores_lectura on storage.objects for select to authenticated
using (bucket_id='admisiones-soportes' and orientacion_privado.acceso_soporte_posterior(name,'leer'));
create policy admisiones_posteriores_subida on storage.objects for insert to authenticated
with check (bucket_id='admisiones-soportes' and coalesce(metadata->>'mimetype','application/pdf')='application/pdf'
  and orientacion_privado.acceso_soporte_posterior(name,'subir'));
create policy admisiones_posteriores_borrado on storage.objects for delete to authenticated
using (bucket_id='admisiones-soportes' and orientacion_privado.acceso_soporte_posterior(name,'borrar'));

create policy protocolos_pdf_lectura on storage.objects for select to authenticated
using (bucket_id='protocolos-pdf' and (select orientacion_privado.rol_actual())
  in ('orientador','superadministrador','desarrollador','docente','coordinacion_academica','coordinacion_convivencial'));
create policy protocolos_pdf_subida on storage.objects for insert to authenticated
with check (bucket_id='protocolos-pdf'
  and name ~ '^biblioteca/[0-9a-f-]{36}--[A-Za-z0-9_-]{1,120}[.]pdf$'
  and (select orientacion_privado.rol_actual()) in ('orientador','superadministrador','desarrollador'));

create function orientacion_privado.confirmar_retiro_soportes_posteriores()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if exists (select 1 from storage.objects where bucket_id='admisiones-soportes'
      and name like old.id::text||'/posterior-%') then
    raise exception 'Retira los soportes PDF de esta entrevista antes de completar la eliminación';
  end if;
  return old;
end $$;

revoke all on function orientacion_privado.confirmar_retiro_soportes_posteriores() from public,anon,authenticated;
create trigger entrevistas_retirar_soportes_posteriores before delete on public.entrevistas_admision
for each row execute function orientacion_privado.confirmar_retiro_soportes_posteriores();
