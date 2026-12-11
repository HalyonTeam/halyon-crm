-- 0041 · La configuración de la empresa se guarda por partes (pasada de control de la etapa 4).
--
-- workspaces.config junta muchas cosas (roles, turnos, fidelización, bot,
-- embudo, plan…). Cada pantalla leía todo, cambiaba lo suyo y guardaba todo de
-- nuevo: si dos personas guardaban a la vez, un cambio pisaba al otro (por
-- ejemplo, prender la fidelización podía devolver los roles a como estaban).
--
-- halyon_config_cambiar aplica SOLO los cambios que le pasan, sobre lo que hay
-- en la base en ese momento y con la fila trabada:
--   p_cambios: [{ "ruta": ["equipo", "permisos"], "valor": {...} },
--               { "ruta": ["whatsapp"], "quitar": true }]
-- La ruta tiene uno o dos niveles. Devuelve la configuración como quedó.
-- Se puede correr más de una vez.
create or replace function public.halyon_config_cambiar(p_ws uuid, p_cambios jsonb)
returns jsonb
language plpgsql
set search_path = public
as $$
declare
  c jsonb;
  cambio jsonb;
  ruta text[];
begin
  select coalesce(config, '{}'::jsonb) into c from workspaces where id = p_ws for update;
  if not found then
    raise exception 'La empresa no existe' using errcode = 'P0002';
  end if;
  if jsonb_typeof(c) is distinct from 'object' then
    c := '{}'::jsonb;
  end if;
  for cambio in select * from jsonb_array_elements(coalesce(p_cambios, '[]'::jsonb)) loop
    select array_agg(x order by n) into ruta from jsonb_array_elements_text(cambio -> 'ruta') with ordinality as t(x, n);
    if ruta is null or array_length(ruta, 1) not between 1 and 2 then
      raise exception 'Ruta inválida en la configuración' using errcode = '22023';
    end if;
    if coalesce((cambio ->> 'quitar')::boolean, false) then
      c := c #- ruta;
    else
      -- Si la parte de arriba todavía no existe (o no es un grupo), se crea
      if array_length(ruta, 1) = 2 and jsonb_typeof(c -> ruta[1]) is distinct from 'object' then
        c := jsonb_set(c, array[ruta[1]], '{}'::jsonb, true);
      end if;
      c := jsonb_set(c, ruta, coalesce(cambio -> 'valor', 'null'::jsonb), true);
    end if;
  end loop;
  update workspaces set config = c, updated_at = now() where id = p_ws;
  return c;
end $$;

revoke all on function public.halyon_config_cambiar(uuid, jsonb) from public, anon, authenticated;
comment on function public.halyon_config_cambiar(uuid, jsonb) is 'Cambia partes de workspaces.config sin pisar lo que otro guardó a la vez.';
