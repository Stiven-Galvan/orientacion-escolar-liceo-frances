begin;

create table public.estudiantes_seguimiento_privado (
  estudiante_id uuid primary key references public.estudiantes(id) on delete cascade,
  clasificacion text check (clasificacion in ('verde','amarillo','azul','morado','rojo')),
  compromiso text check (compromiso in ('academico','convivencial','ambos')),
  motivo text,
  constraint estudiantes_compromiso_motivo check (
    (compromiso is null and motivo is null)
    or (compromiso is not null and motivo is not null and char_length(btrim(motivo)) between 1 and 2000)
  )
);

create table public.entrevistas_compromiso_privado (
  entrevista_id uuid primary key references public.entrevistas_admision(id) on delete cascade,
  compromiso text check (compromiso in ('academico','convivencial','ambos')),
  motivo text,
  constraint entrevistas_compromiso_motivo check (
    (compromiso is null and motivo is null)
    or (compromiso is not null and motivo is not null and char_length(btrim(motivo)) between 1 and 2000)
  )
);

alter table public.estudiantes_seguimiento_privado enable row level security;
alter table public.entrevistas_compromiso_privado enable row level security;
revoke all on public.estudiantes_seguimiento_privado, public.entrevistas_compromiso_privado from public, anon, authenticated;
grant select, insert, update on public.estudiantes_seguimiento_privado, public.entrevistas_compromiso_privado to authenticated;

create policy seguimiento_estudiantes_orientacion on public.estudiantes_seguimiento_privado
for all to authenticated
using ((select orientacion_privado.rol_actual()) in ('orientador','superadministrador','desarrollador'))
with check (
  (select orientacion_privado.rol_actual()) in ('orientador','superadministrador','desarrollador')
  and exists (select 1 from public.estudiantes e where e.id=estudiante_id and not e.eliminando and not e.archivado)
);

create policy compromiso_entrevista_lectura on public.entrevistas_compromiso_privado
for select to authenticated
using ((select orientacion_privado.rol_actual()) in ('orientador','superadministrador','desarrollador'));

create policy compromiso_entrevista_edicion on public.entrevistas_compromiso_privado
for all to authenticated
using ((select orientacion_privado.rol_actual()) in ('orientador','superadministrador','desarrollador')
  and exists (select 1 from public.entrevistas_admision e where e.id=entrevista_id and not e.eliminando))
with check ((select orientacion_privado.rol_actual()) in ('orientador','superadministrador','desarrollador')
  and exists (select 1 from public.entrevistas_admision e where e.id=entrevista_id and not e.eliminando));

create function orientacion_privado.entrevistas_equipo_fichas(p_busqueda text,p_desde integer)
returns setof jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object(
    'id',e.id,'responsable',s.responsable,'estado',e.estado,'version',e.version,
    'archivado',e.archivado,'creado_por',e.creado_por,'estudiante_id',e.estudiante_id,
    'condiciones',e.condiciones,'clasificacion',c.color,
    'datos',jsonb_build_object('nombre',s.aspirante,'fecha',s.fecha,'grado',e.datos->>'grado','ingreso',e.datos->>'ingreso')
  )
  from orientacion_privado.entrevistas_equipo(p_busqueda,p_desde) s
  join public.entrevistas_admision e on e.id=s.id
  left join public.admision_clasificaciones c on c.entrevista_id=e.id
  order by e.creado_en desc,e.id desc;
$$;

create function orientacion_privado.entrevista_equipo_detalle(p_id uuid)
returns jsonb language sql stable security definer set search_path='' as $$
  select to_jsonb(e) || jsonb_build_object('clasificacion',c.color)
  from public.entrevistas_admision e
  left join public.admision_clasificaciones c on c.entrevista_id=e.id
  where auth.uid() is not null
    and (select orientacion_privado.rol_actual()) in ('orientador','superadministrador','desarrollador')
    and e.id=p_id and not e.eliminando and e.estado in ('Pendiente','Sin seguimiento','Admitido');
$$;

create function public.entrevistas_equipo_fichas(p_busqueda text,p_desde integer)
returns setof jsonb language sql stable security invoker set search_path='' as $$
  select * from orientacion_privado.entrevistas_equipo_fichas(p_busqueda,p_desde);
$$;

create function public.entrevista_equipo_detalle(p_id uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
  select orientacion_privado.entrevista_equipo_detalle(p_id);
$$;

revoke all on function orientacion_privado.entrevistas_equipo_fichas(text,integer), orientacion_privado.entrevista_equipo_detalle(uuid),
  public.entrevistas_equipo_fichas(text,integer), public.entrevista_equipo_detalle(uuid) from public,anon,authenticated;
grant execute on function orientacion_privado.entrevistas_equipo_fichas(text,integer), orientacion_privado.entrevista_equipo_detalle(uuid),
  public.entrevistas_equipo_fichas(text,integer), public.entrevista_equipo_detalle(uuid) to authenticated;

notify pgrst,'reload schema';
commit;
