-- 0051 · Soporte de Halyon: el equipo de plataforma (CV-19, 30/09).
--
-- Hasta ahora solo el Super Admin (SUPER_ADMIN_EMAILS o SUPER_ADMIN_UID, en
-- variables del servidor) podía entrar a las empresas como soporte. Con esta
-- tabla, el Super Admin suma o saca personas "Soporte de Halyon" desde
-- Super Admin → Equipo de Halyon, sin tocar variables.
--
-- Una persona soporte:
--  - entra a las empresas como soporte (las mismas reglas del modo soporte);
--  - usa "Como el cliente (prueba)" y "Charla de prueba" en las cuentas de prueba;
--  - NO da ni saca roles, no toca planes, no crea ni archiva empresas y no ve
--    la configuración de plataforma (las rutas de Super Admin siguen siendo
--    solo del Super Admin).
--
-- solo_demos (prendido por defecto): entra únicamente a las empresas demo
-- (workspaces.config.demo = true). Lo revisa la API en cada pedido.
--
-- La API la reconoce por su mail verificado o por su uid de Firebase, igual
-- que al Super Admin: no hay login nuevo. Sacarla borra la fila (queda en la
-- auditoría) y le corta el acceso enseguida.
-- Se puede correr más de una vez. La API anterior no usa esta tabla.

create table if not exists public.soporte_halyon (
  id uuid primary key default gen_random_uuid(),
  email text not null unique check (email = lower(email) and position('@' in email) > 1),
  nombre text,
  firebase_uid text,
  solo_demos boolean not null default true,
  creado_por text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists soporte_halyon_uid_idx on public.soporte_halyon (firebase_uid) where firebase_uid is not null;
alter table public.soporte_halyon enable row level security;
revoke all on public.soporte_halyon from anon, authenticated;
comment on table public.soporte_halyon is 'CV-19: personas "Soporte de Halyon". Las da y las saca el Super Admin (Super Admin → Equipo de Halyon).';
comment on column public.soporte_halyon.email is 'Mail con el que entra (tiene que estar verificado en Firebase).';
comment on column public.soporte_halyon.firebase_uid is 'Se completa la primera vez que entra con ese mail verificado.';
comment on column public.soporte_halyon.solo_demos is 'true: entra solo a las empresas demo (config.demo). Para empresas reales, el Super Admin lo apaga con doble confirmación.';
