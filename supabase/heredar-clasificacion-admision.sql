alter table public.estudiantes_seguimiento_privado
  add column clasificacion_origen text check (clasificacion_origen in ('admision','manual'));

update public.estudiantes_seguimiento_privado
set clasificacion_origen='manual'
where clasificacion is not null;

-- Recupera el resultado de admisiones guardadas antes de tomar la copia.
update public.admisiones_vinculos v
set clasificacion_admitida=c.color
from public.admision_clasificaciones c, public.entrevistas_admision t
where v.clasificacion_admitida is null and v.entrevista_id=c.entrevista_id
  and t.id=v.entrevista_id and t.estado='Admitido'
  and t.estudiante_id=v.estudiante_id and not t.eliminando;

-- Una ficha ya clasificada manualmente conserva su decisión. Los demás
-- campos privados, como el motivo del compromiso, no se modifican.
insert into public.estudiantes_seguimiento_privado as ficha
  (estudiante_id,clasificacion,clasificacion_origen)
select distinct on (v.estudiante_id)
  v.estudiante_id,v.clasificacion_admitida,'admision'
from public.admisiones_vinculos v
join public.estudiantes e on e.id=v.estudiante_id
where v.clasificacion_admitida is not null and not e.eliminando
order by v.estudiante_id,v.anio_lectivo desc,v.creado_en desc,v.id desc
on conflict (estudiante_id) do update
set clasificacion=excluded.clasificacion, clasificacion_origen=excluded.clasificacion_origen
where ficha.clasificacion is null and ficha.clasificacion_origen is null;

create function orientacion_privado.heredar_clasificacion_admision()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.clasificacion_admitida is null or exists (
    select 1 from public.admisiones_vinculos v
    where v.estudiante_id=new.estudiante_id and v.clasificacion_admitida is not null
      and (v.anio_lectivo,v.creado_en,v.id) > (new.anio_lectivo,new.creado_en,new.id)
  ) then return new; end if;

  insert into public.estudiantes_seguimiento_privado as ficha
    (estudiante_id,clasificacion,clasificacion_origen)
  values (new.estudiante_id,new.clasificacion_admitida,'admision')
  on conflict (estudiante_id) do update
    set clasificacion=excluded.clasificacion, clasificacion_origen=excluded.clasificacion_origen
    where ficha.clasificacion_origen='admision'
      or (ficha.clasificacion is null and ficha.clasificacion_origen is null);
  return new;
end $$;
revoke all on function orientacion_privado.heredar_clasificacion_admision() from public,anon,authenticated;

create trigger heredar_clasificacion_en_ficha after insert on public.admisiones_vinculos
for each row execute function orientacion_privado.heredar_clasificacion_admision();

notify pgrst,'reload schema';
