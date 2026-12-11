-- 0073 · Seguridad del 10/10/2026 (pedido de Maxi).
--
-- 1. Cerrar sesión también en el servidor: el pase de Firebase vale hasta una
--    hora aunque la persona salga. Al cerrar sesión, la API anota la huella
--    (sha256) del pase hasta que vence, y lo rechaza aunque alguien lo haya
--    copiado. Nunca se guarda el pase, solo su huella.
-- 2. Las seis funciones que todavía se podían ejecutar desde afuera (0061 lo
--    dejó anotado): son triggers y no se pueden llamar sueltas, pero se cierran
--    igual. Los triggers siguen andando: el permiso se mira al crearlos, no al
--    dispararse.
--
-- Aditiva. Se puede correr más de una vez.

create table if not exists public.sesiones_cerradas (
  huella text primary key,
  vence timestamptz not null
);
create index if not exists sesiones_cerradas_vence_idx on public.sesiones_cerradas (vence);

alter table public.sesiones_cerradas enable row level security;
revoke all on public.sesiones_cerradas from anon, authenticated;

do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as firma
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.prorettype = 'trigger'::regtype
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.firma);
  end loop;
end $$;
