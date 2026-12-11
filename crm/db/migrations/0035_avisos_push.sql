-- 0035 · Avisos en el celular y la compu (Bloque 5 de la etapa 4, A5.2 a A5.5).
--  - dispositivos_push: cada navegador donde la persona prendió los avisos
--    (su suscripción push). `apagados`: tipos de aviso que no quiere en ESE
--    dispositivo (por ejemplo, los comentarios solo en la compu).
--  - team_members.avisos: lo que elige la persona para todos sus dispositivos
--    (tipos, sonido, horario de silencio, "solo lo mío").
--  - avisos_enviados: un renglón por evento y persona. Así un aviso llega una
--    sola vez aunque el evento se procese dos veces, y queda registro de a
--    quién se le mandó.
create table if not exists public.dispositivos_push (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  member_id uuid not null references public.team_members(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  nombre text,
  apagados text[] not null default '{}',
  fallos integer not null default 0,
  ultimo_aviso_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists dispositivos_push_member_idx on public.dispositivos_push (member_id);
alter table public.dispositivos_push enable row level security;
comment on table public.dispositivos_push is 'Navegadores con los avisos push prendidos (uno por suscripción). apagados: tipos que no se mandan a ese dispositivo.';

alter table public.team_members add column if not exists avisos jsonb not null default '{}'::jsonb;
comment on column public.team_members.avisos is 'Preferencias de avisos: { tipos: { mensaje: false, … }, sonido, silencio: { desde, hasta }, solo_mio }.';

create table if not exists public.avisos_enviados (
  clave text not null,
  member_id uuid not null references public.team_members(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  tipo text not null,
  dispositivos integer not null default 0,
  created_at timestamptz not null default now(),
  primary key (clave, member_id)
);
create index if not exists avisos_enviados_ws_idx on public.avisos_enviados (workspace_id, created_at desc);
alter table public.avisos_enviados enable row level security;
comment on table public.avisos_enviados is 'Un renglón por evento y persona: evita avisos repetidos. Se limpian los de más de 30 días.';
