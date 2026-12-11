-- 0063 · Ajustes generales de Halyon (06/10/2026).
--
-- Interruptores que valen para todo el sistema y los cambia el Super Admin.
-- El primero: "pagos" (Maxi, 06/10). Apagados, la pantalla de pagos solo se
-- ve en las empresas marcadas para probar; prendidos, en todas.
-- Se puede correr más de una vez.

create table if not exists public.halyon_ajustes (
  clave text primary key,
  valor jsonb not null default '{}'::jsonb,
  cambiado_por text,
  updated_at timestamptz not null default now()
);
comment on table public.halyon_ajustes is 'Ajustes generales de Halyon (los cambia el Super Admin): por ejemplo, si los pagos están prendidos para todas las empresas.';
alter table public.halyon_ajustes enable row level security;
revoke all on public.halyon_ajustes from anon, authenticated;

insert into public.halyon_ajustes (clave, valor) values ('pagos', '{"prendidos": false}'::jsonb)
on conflict (clave) do nothing;
