create or replace function orientacion_privado.entrevistas_equipo(p_busqueda text, p_desde integer,p_salon text)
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
    and (
      p_salon is null
      or case when strpos(p_salon,'/')>0
        then orientacion_privado.clave_salon(e.datos->>'grado',e.datos->>'grupo')=p_salon
        -- Normaliza el grado sin depender de que el aspirante tenga sección.
        else split_part(orientacion_privado.clave_salon(e.datos->>'grado','_'),'/',1)=p_salon
      end
    )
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

notify pgrst,'reload schema';
