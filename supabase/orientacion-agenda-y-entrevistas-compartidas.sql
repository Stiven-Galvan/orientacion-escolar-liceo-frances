-- Proyecciones de solo lectura. Las políticas de los expedientes y las citas siguen vigentes.
create function orientacion_privado.agenda_equipo_dia(p_dia date, p_estado text)
returns table(id uuid, inicio timestamptz, fin timestamptz, tipo text, responsable_nombre text)
language sql stable security definer set search_path='' as $$
  select c.id,c.inicio,c.fin,c.tipo,p.nombre
  from public.agenda_citas c
  join public.perfiles p on p.id=c.responsable_id and p.rol='orientador'
  where auth.uid() is not null
    and (select orientacion_privado.rol_actual())='orientador'
    and p.auth_user_id is distinct from auth.uid()
    and p_dia between date '2000-01-01' and date '2100-12-31'
    and c.inicio < ((p_dia+1)::timestamp at time zone 'America/Bogota')
    and c.fin > (p_dia::timestamp at time zone 'America/Bogota')
    and (coalesce(p_estado,'')='' or c.estado=p_estado)
  order by c.inicio,c.id;
$$;

create function orientacion_privado.entrevistas_equipo(p_busqueda text, p_desde integer)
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

create function public.agenda_equipo_dia(p_dia date,p_estado text)
returns table(id uuid,inicio timestamptz,fin timestamptz,tipo text,responsable_nombre text)
language sql stable security invoker set search_path='' as $$
  select * from orientacion_privado.agenda_equipo_dia(p_dia,p_estado);
$$;

create function public.entrevistas_equipo(p_busqueda text,p_desde integer)
returns table(id uuid,aspirante text,responsable text,fecha text,estado text)
language sql stable security invoker set search_path='' as $$
  select * from orientacion_privado.entrevistas_equipo(p_busqueda,p_desde);
$$;

revoke all on function orientacion_privado.agenda_equipo_dia(date,text), orientacion_privado.entrevistas_equipo(text,integer),
 public.agenda_equipo_dia(date,text), public.entrevistas_equipo(text,integer) from public,anon,authenticated;
grant execute on function orientacion_privado.agenda_equipo_dia(date,text), orientacion_privado.entrevistas_equipo(text,integer),
 public.agenda_equipo_dia(date,text), public.entrevistas_equipo(text,integer) to authenticated;
notify pgrst,'reload schema';
