-- 0026 · Fotos de las propiedades (P26/P27, EXP-08).
--
-- Las fotos se guardan en el bucket privado "medios" (carpeta
-- <empresa>/propiedades/<propiedad>/) y la lista de rutas vive en
-- projects.rubro_data.fotos, en orden (la primera es la principal).
--
-- Agregar y quitar se hace acá, en una sola sentencia, para que dos fotos que
-- se suben a la vez no se pisen (leer, sumar y guardar desde la API perdería
-- una). Solo la API las usa.

create or replace function public.halyon_agregar_foto(p_proyecto uuid, p_ws uuid, p_ruta text, p_max integer)
returns jsonb
language sql
set search_path = public
as $$
  update public.projects
  set rubro_data = jsonb_set(
        coalesce(rubro_data, '{}'::jsonb),
        '{fotos}',
        coalesce(rubro_data -> 'fotos', '[]'::jsonb) || to_jsonb(p_ruta)
      ),
      updated_at = now()
  where id = p_proyecto
    and workspace_id = p_ws
    and deleted_at is null
    and jsonb_array_length(coalesce(rubro_data -> 'fotos', '[]'::jsonb)) < p_max
  returning rubro_data -> 'fotos';
$$;

create or replace function public.halyon_quitar_foto(p_proyecto uuid, p_ws uuid, p_ruta text)
returns jsonb
language sql
set search_path = public
as $$
  update public.projects
  set rubro_data = jsonb_set(
        rubro_data,
        '{fotos}',
        coalesce((select jsonb_agg(f) from jsonb_array_elements(rubro_data -> 'fotos') f where f <> to_jsonb(p_ruta)), '[]'::jsonb)
      ),
      updated_at = now()
  where id = p_proyecto
    and workspace_id = p_ws
    and deleted_at is null
    and rubro_data -> 'fotos' ? p_ruta
  returning rubro_data -> 'fotos';
$$;

revoke all on function public.halyon_agregar_foto(uuid, uuid, text, integer) from public, anon, authenticated;
revoke all on function public.halyon_quitar_foto(uuid, uuid, text) from public, anon, authenticated;
