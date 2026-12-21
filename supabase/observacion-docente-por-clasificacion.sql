-- La primera observación automática se solicita para el período 1 de la
-- matrícula más reciente. Los demás períodos conservan su habilitación manual.
create function orientacion_privado.asignar_observacion_por_clasificacion(
  p_grupo uuid, p_estudiante uuid default null
)
returns void language plpgsql security definer set search_path='' as $$
declare solicitante uuid;
begin
  if p_grupo is null then return; end if;
  -- Serializa clasificación y asignación docente cuando coinciden en un curso.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_grupo::text,764));
  solicitante:=auth.uid();
  if solicitante is null then
    select auth_user_id into solicitante
    from public.perfiles
    where activo and auth_user_id is not null
      and rol in ('desarrollador','superadministrador','orientador')
    order by (rol='desarrollador') desc, id
    limit 1;
  end if;
  if solicitante is null then return; end if;

  insert into public.observaciones_docentes (
    estudiante_id,estudiante_nombre,docente_perfil_id,docente_nombre,
    anio_lectivo,periodo,curso,solicitado_por,solicitado_nombre
  )
  select e.id,e.nombre,d.id,d.nombre,m.anio_lectivo,1,
    g.grado||case when g.seccion<>'' then ' · '||g.seccion else '' end,
    solicitante,'Asignación automática · En observación'
  from public.matriculas m
  join public.grupos g on g.id=m.grupo_id
  join public.estudiantes e on e.id=m.estudiante_id
  join public.estudiantes_seguimiento_privado s on s.estudiante_id=e.id and s.clasificacion='amarillo'
  join public.docentes_cursos dc on dc.grupo_id=m.grupo_id and dc.activo
  join public.perfiles d on d.id=dc.docente_perfil_id and d.rol='docente' and d.activo and d.auth_user_id is not null
  where m.grupo_id=p_grupo and (p_estudiante is null or e.id=p_estudiante)
    and e.estado='activo' and not e.archivado and not e.eliminando
    and not exists (select 1 from public.matriculas posterior
      where posterior.estudiante_id=e.id and posterior.anio_lectivo>m.anio_lectivo)
  order by e.id,d.id
  on conflict (estudiante_id,docente_perfil_id,anio_lectivo,periodo) do nothing;
end $$;
revoke all on function orientacion_privado.asignar_observacion_por_clasificacion(uuid,uuid)
from public,anon,authenticated;

create function orientacion_privado.activar_observacion_al_clasificar()
returns trigger language plpgsql security definer set search_path='' as $$
declare grupo uuid;
begin
  select m.grupo_id into grupo from public.matriculas m
  where m.estudiante_id=new.estudiante_id order by m.anio_lectivo desc limit 1;
  perform orientacion_privado.asignar_observacion_por_clasificacion(grupo,new.estudiante_id);
  return new;
end $$;
revoke all on function orientacion_privado.activar_observacion_al_clasificar()
from public,anon,authenticated;

create trigger observacion_al_clasificar
after insert or update of clasificacion on public.estudiantes_seguimiento_privado
for each row when (new.clasificacion='amarillo')
execute function orientacion_privado.activar_observacion_al_clasificar();

create function orientacion_privado.activar_observacion_al_matricular()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  perform orientacion_privado.asignar_observacion_por_clasificacion(new.grupo_id,new.estudiante_id);
  return new;
end $$;
revoke all on function orientacion_privado.activar_observacion_al_matricular()
from public,anon,authenticated;

create trigger observacion_al_matricular
after insert or update of grupo_id on public.matriculas
for each row execute function orientacion_privado.activar_observacion_al_matricular();

create function orientacion_privado.activar_observacion_al_asignar_docente()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  perform orientacion_privado.asignar_observacion_por_clasificacion(new.grupo_id);
  return new;
end $$;
revoke all on function orientacion_privado.activar_observacion_al_asignar_docente()
from public,anon,authenticated;

create trigger observacion_al_asignar_docente
after insert or update of activo,grupo_id,docente_perfil_id on public.docentes_cursos
for each row when (new.activo)
execute function orientacion_privado.activar_observacion_al_asignar_docente();

-- Habilita también a quienes ya están en observación y tienen docentes asignados.
do $backfill$
declare grupo uuid;
begin
  for grupo in
    select distinct m.grupo_id
    from public.estudiantes_seguimiento_privado s
    join lateral (
      select grupo_id from public.matriculas where estudiante_id=s.estudiante_id
      order by anio_lectivo desc limit 1
    ) m on true
    where s.clasificacion='amarillo'
    order by m.grupo_id
  loop
    perform orientacion_privado.asignar_observacion_por_clasificacion(grupo);
  end loop;
end $backfill$;
