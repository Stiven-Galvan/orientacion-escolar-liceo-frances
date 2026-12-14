create function orientacion_privado.clave_salon(p_grado text,p_seccion text)
returns text language sql immutable security invoker set search_path='' as $$
  with valores as (
    select case lower(btrim(p_grado))
      when 'pre-kínder' then 'pre-kinder' when 'pre-kinder' then 'pre-kinder'
      when 'kínder' then 'kinder' when 'kinder' then 'kinder'
      when 'transición' then 'transicion' when 'transicion' then 'transicion'
      else regexp_replace(p_grado,'[^0-9]','','g') end as grado,
      upper(btrim(p_seccion)) as seccion
  )
  select grado||'/'||seccion from valores
   where grado in ('pre-kinder','kinder','transicion','1','2','3','4','5','6','7','8','9','10','11')
     and char_length(seccion) between 1 and 30;
$$;

create function orientacion_privado.salones_admision()
returns table(clave text,grado text,seccion text)
language sql stable security definer set search_path='' as $$
  with cuenta as (select orientacion_privado.rol_actual() rol), claves as (
    select orientacion_privado.clave_salon(g.grado,g.seccion) as clave
      from public.grupos g cross join cuenta
      where cuenta.rol in ('orientador','superadministrador','desarrollador')
    union
    select orientacion_privado.clave_salon(e.datos->>'grado',e.datos->>'grupo')
      from public.entrevistas_admision e cross join cuenta
      where not e.eliminando and e.estado<>'No admitido'
        and (cuenta.rol in ('superadministrador','desarrollador')
          or (cuenta.rol='orientador' and (e.estado<>'Borrador' or e.creado_por=(select auth.uid()))))
  )
  select c.clave,split_part(c.clave,'/',1),substr(c.clave,strpos(c.clave,'/')+1)
    from claves c where c.clave is not null;
$$;

create function public.salones_admision()
returns table(clave text,grado text,seccion text)
language sql stable security invoker set search_path='' as $$
  select * from orientacion_privado.salones_admision();
$$;

-- Los nombres anteriores siguen disponibles para las versiones de la aplicación ya abiertas.
create function orientacion_privado.entrevistas_equipo(p_busqueda text, p_desde integer,p_salon text)
returns table(id uuid, aspirante text, responsable text, fecha text, estado text)
language sql stable security definer set search_path='' as $$
  select e.id,e.datos->>'nombre',coalesce(nullif(e.datos->>'orientador',''),a.nombre,'Sin registrar'),
         coalesce(nullif(e.datos->>'fecha',''),(e.creado_en at time zone 'America/Bogota')::date::text),
         e.estado
  from public.entrevistas_admision e
  left join public.perfiles a on a.auth_user_id=e.creado_por
  where auth.uid() is not null
    and (select orientacion_privado.rol_actual()) in ('orientador','superadministrador','desarrollador')
    and not e.eliminando
    and (p_salon is null or orientacion_privado.clave_salon(e.datos->>'grado',e.datos->>'grupo')=p_salon)
    and e.estado in ('Pendiente','Sin seguimiento','Admitido')
    and (
      strpos(translate(lower(coalesce(e.datos->>'nombre','')), 'áéíóúü','aeiouu'),
             translate(lower(btrim(left(coalesce(p_busqueda,''),150))), 'áéíóúü','aeiouu'))>0
      or strpos(translate(lower(coalesce(nullif(e.datos->>'orientador',''),a.nombre,'')), 'áéíóúü','aeiouu'),
                translate(lower(btrim(left(coalesce(p_busqueda,''),150))), 'áéíóúü','aeiouu'))>0
    )
  order by e.creado_en desc,e.id desc
  limit 26 offset greatest(coalesce(p_desde,0),0);
$$;

create function orientacion_privado.entrevistas_equipo_fichas(p_busqueda text,p_desde integer,p_salon text)
returns setof jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object(
    'id',e.id,'responsable',s.responsable,'estado',e.estado,'version',e.version,
    'archivado',e.archivado,'creado_por',e.creado_por,'estudiante_id',e.estudiante_id,
    'condiciones',e.condiciones,'clasificacion',c.color,
    'datos',jsonb_build_object('nombre',s.aspirante,'fecha',s.fecha,'grado',e.datos->>'grado','ingreso',e.datos->>'ingreso','grupo',e.datos->>'grupo')
  )
  from orientacion_privado.entrevistas_equipo(p_busqueda,p_desde,p_salon) s
  join public.entrevistas_admision e on e.id=s.id
  left join public.admision_clasificaciones c on c.entrevista_id=e.id
  order by e.creado_en desc,e.id desc;
$$;

create function public.entrevistas_equipo_fichas(p_busqueda text,p_desde integer,p_salon text)
returns setof jsonb language sql stable security invoker set search_path='' as $$
  select * from orientacion_privado.entrevistas_equipo_fichas(p_busqueda,p_desde,p_salon);
$$;

revoke all on function orientacion_privado.clave_salon(text,text) from public,anon,authenticated;

revoke all on function orientacion_privado.salones_admision(), public.salones_admision(),
  orientacion_privado.entrevistas_equipo(text,integer,text), orientacion_privado.entrevistas_equipo_fichas(text,integer,text),
  public.entrevistas_equipo_fichas(text,integer,text) from public,anon,authenticated;
grant execute on function orientacion_privado.salones_admision(), public.salones_admision(),
  orientacion_privado.entrevistas_equipo(text,integer,text), orientacion_privado.entrevistas_equipo_fichas(text,integer,text),
  public.entrevistas_equipo_fichas(text,integer,text) to authenticated;

notify pgrst,'reload schema';
