-- 0024 · Archivar y eliminar empresas (P8).
--
-- Archivar: la empresa sale de la lista del Super Admin, nadie de adentro
-- entra (queda suspendida) y se puede recuperar.
-- Eliminar (solo archivadas): borra todos sus datos de una vez, en el orden
-- que piden las relaciones. Los archivos de Storage los borra la API.

alter table public.workspaces add column if not exists archivada_at timestamptz;
comment on column public.workspaces.archivada_at is 'Archivada por el Super Admin: fuera de la lista y sin acceso. Se puede recuperar o eliminar.';

create or replace function public.halyon_eliminar_empresa(p_ws uuid)
returns void
language plpgsql
set search_path = public
as $$
begin
  if not exists (select 1 from public.workspaces where id = p_ws and archivada_at is not null) then
    raise exception 'Solo se elimina una empresa archivada' using errcode = 'P0001';
  end if;
  -- Estas cuatro no se borran solas con la empresa (restrict): primero ellas
  delete from public.tasks where workspace_id = p_ws;
  delete from public.projects where workspace_id = p_ws;
  delete from public.leads where workspace_id = p_ws;
  delete from public.contacts where workspace_id = p_ws;
  -- El resto cuelga de la empresa y se va con ella (cascade)
  delete from public.workspaces where id = p_ws;
end;
$$;

revoke all on function public.halyon_eliminar_empresa(uuid) from public, anon, authenticated;
