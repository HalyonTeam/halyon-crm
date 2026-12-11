-- 0021 · Bandeja de trabajos (SA-06).
--
-- Después de responder "recibido" a Kapso quedaba trabajo en la memoria de la
-- API (bajar el archivo, crear el contacto, que conteste el bot, avisos de
-- conexión). Si fallaba o la API se reiniciaba, se perdía para siempre.
--
-- Ahora cada trabajo se guarda acá ANTES de responder, y un procesador lo
-- toma, lo hace y lo marca. Si falla, se reintenta más tarde (con espera
-- creciente); si se agota, queda "fallido" a la vista del Super Admin y se
-- puede reprocesar. Si la API se cae con un trabajo en curso, otro lo retoma
-- cuando vence su toma.

create table public.trabajos (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid references public.workspaces(id) on delete cascade,
  tipo text not null,
  datos jsonb not null default '{}',
  clave text not null unique,
  estado text not null default 'pendiente' check (estado in ('pendiente', 'en_curso', 'hecho', 'fallido')),
  intentos integer not null default 0,
  max_intentos integer not null default 5,
  proximo_at timestamptz not null default now(),
  tomado_hasta timestamptz,
  ultimo_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.trabajos is 'Trabajos de fondo con reintentos (webhooks de Kapso: archivo, contacto, bot, avisos). clave evita repetidos.';
create index trabajos_pendientes_idx on public.trabajos (proximo_at) where estado in ('pendiente', 'en_curso');
create index trabajos_fallidos_idx on public.trabajos (created_at desc) where estado = 'fallido';
alter table public.trabajos enable row level security;
revoke all on public.trabajos from anon, authenticated;

-- Toma hasta p_limite trabajos listos (o abandonados) sin pisarse con otro procesador.
create or replace function public.halyon_tomar_trabajos(p_limite integer, p_segundos integer)
returns setof public.trabajos
language sql
set search_path = public
as $$
  update public.trabajos t
  set estado = 'en_curso',
      intentos = t.intentos + 1,
      tomado_hasta = now() + make_interval(secs => p_segundos),
      updated_at = now()
  where t.id in (
    select id from public.trabajos
    where (estado = 'pendiente' and proximo_at <= now())
       or (estado = 'en_curso' and tomado_hasta < now())
    order by proximo_at
    limit p_limite
    for update skip locked
  )
  returning t.*;
$$;

revoke all on function public.halyon_tomar_trabajos(integer, integer) from public, anon, authenticated;
