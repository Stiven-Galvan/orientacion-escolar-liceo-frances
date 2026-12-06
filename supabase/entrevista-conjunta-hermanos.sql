create function public.guardar_entrevista_hermanos(
  p_primero uuid, p_segundo uuid, p_registros jsonb, p_firmas jsonb, p_vista text default null
)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  rol text := orientacion_privado.rol_actual();
  ids uuid[] := array[p_primero,p_segundo];
  entrevista_id_actual uuid;
  indice integer;
  existente public.entrevistas_admision%rowtype;
  existentes integer := 0;
  registro jsonb;
  datos jsonb;
  fila jsonb;
  resultado jsonb := '[]'::jsonb;
begin
  if auth.uid() is null or coalesce(rol,'') not in ('orientador','superadministrador','desarrollador') then
    raise exception using errcode='42501', message='Tu cuenta no puede registrar entrevistas de admisión';
  end if;
  if p_primero is null or p_segundo is null or p_primero=p_segundo
    or jsonb_typeof(p_registros) is distinct from 'array' then
    raise exception 'La entrevista conjunta requiere dos aspirantes';
  end if;
  if jsonb_array_length(p_registros)<>2 then raise exception 'La entrevista conjunta requiere dos aspirantes'; end if;
  if upper(btrim(p_registros->0->'datos'->>'tipoDocumento'))=upper(btrim(p_registros->1->'datos'->>'tipoDocumento'))
    and upper(btrim(p_registros->0->'datos'->>'documento'))=upper(btrim(p_registros->1->'datos'->>'documento')) then
    raise exception 'Usa un documento diferente para cada aspirante';
  end if;

  -- Mantiene el mismo orden de bloqueo para cualquier reintento concurrente.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(least(p_primero,p_segundo)::text,41));
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(greatest(p_primero,p_segundo)::text,41));
  foreach entrevista_id_actual in array ids loop
    select * into existente from public.entrevistas_admision e where e.id=entrevista_id_actual;
    if found then
      if existente.creado_por is distinct from auth.uid()
        or existente.datos->>'sesionHermanos' is distinct from p_primero::text
        or existente.estado='Borrador' or existente.eliminando then
        raise exception 'Uno de los registros ya está siendo usado. Actualiza el listado de entrevistas';
      end if;
      existentes := existentes+1;
    end if;
  end loop;
  if existentes=1 then raise exception 'La entrevista conjunta ya fue registrada. Actualiza el listado antes de continuar'; end if;

  for indice in 0..1 loop
    entrevista_id_actual := ids[indice+1];
    registro := p_registros->indice;
    datos := registro->'datos';
    if jsonb_typeof(datos) is distinct from 'object'
      or coalesce(btrim(datos->>'documento'),'') !~ '^[A-Za-z0-9-]{3,30}$'
      or coalesce(btrim(datos->>'grado'),'')='' then
      raise exception 'Revisa el documento y el grado de cada aspirante';
    end if;

    fila := public.entrevista_operar('reservar',entrevista_id_actual,jsonb_build_object(
      'datos',datos || jsonb_build_object('sesionHermanos',p_primero::text),
      'firmas',p_firmas,'notasPrivadas',registro->>'notasPrivadas',
      'condiciones',registro->'condiciones','fuente',registro->>'fuente',
      'sinAdicionales',registro->'sinAdicionales'
    ));
    if fila->>'creado_por' is distinct from auth.uid()::text
      or fila->'datos'->>'sesionHermanos' is distinct from p_primero::text then
      raise exception 'Uno de los identificadores ya pertenece a otra entrevista';
    end if;
    if fila->>'estado'='Borrador' then
      fila := public.entrevista_operar('finalizar',entrevista_id_actual,jsonb_strip_nulls(jsonb_build_object(
        'clasificacion',registro->>'clasificacion','vista',p_vista
      )));
    else
      -- El reintento solo recupera los dos registros ya guardados.
      fila := fila || jsonb_build_object('clasificacion',case when p_vista is not null then
        public.entrevista_operar('clasificaciones_vista',entrevista_id_actual,
          jsonb_build_object('ids',jsonb_build_array(entrevista_id_actual),'vista',p_vista))->0->>'color'
      else (select c.color from public.admision_clasificaciones c where c.entrevista_id=entrevista_id_actual) end);
    end if;
    resultado := resultado || jsonb_build_array(fila);
  end loop;
  return resultado;
end $$;

revoke all on function public.guardar_entrevista_hermanos(uuid,uuid,jsonb,jsonb,text) from public,anon,authenticated;
grant execute on function public.guardar_entrevista_hermanos(uuid,uuid,jsonb,jsonb,text) to authenticated;
notify pgrst,'reload schema';
