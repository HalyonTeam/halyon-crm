-- 0013 · A la base entra solo la API
-- La app usa login de Firebase y habla únicamente con la API, que entra con la
-- service key. Por eso (handoff 4.8): RLS prendido en todas las tablas, sin
-- políticas y sin permisos para los roles anon y authenticated. Así la clave
-- pública de Supabase, si alguien la tuviera, no lee ni escribe nada.
-- Las políticas viejas dependían de current_user_workspace_id() (un resto de
-- cuando la app hablaba directo con Supabase) y dos dejaban leer a cualquiera
-- los tipos de evento y la disponibilidad del sistema viejo de turnos.

do $$
declare r record;
begin
  for r in select schemaname, tablename, policyname from pg_policies where schemaname = 'public' loop
    execute format('drop policy %I on %I.%I', r.policyname, r.schemaname, r.tablename);
  end loop;
  for r in
    select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p')
  loop
    execute format('alter table public.%I enable row level security', r.relname);
  end loop;
end $$;

drop function if exists public.current_user_workspace_id();

revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke execute on all functions in schema public from anon, authenticated;

-- Lo que se cree de acá en adelante tampoco les da permisos
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke execute on functions from anon, authenticated;
