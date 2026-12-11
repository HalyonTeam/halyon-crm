-- 11/10 (Maxi, CV-171): tickets de ayuda. El cliente carga el problema desde
-- la app y ve si se resolvió; Halyon lo atiende en Super Admin (con aviso de
-- ticket nuevo). El mail de ayuda sigue disponible.
-- estado: abierto (espera a Halyon), respondido (espera al cliente), resuelto.
create table if not exists public.tickets (
  id uuid primary key default gen_random_uuid(),
  numero bigint generated always as identity,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  creado_por uuid references public.team_members(id) on delete set null,
  creado_nombre text,
  creado_email text,
  asunto text not null check (char_length(asunto) between 1 and 140),
  pantalla text check (pantalla is null or char_length(pantalla) <= 200),
  estado text not null default 'abierto' check (estado in ('abierto', 'respondido', 'resuelto')),
  resuelto_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.tickets is 'Tickets de ayuda de cada empresa, atendidos por Halyon en Super Admin (CV-171, 0080).';
create index if not exists tickets_empresa_idx on public.tickets (workspace_id, updated_at desc);
create index if not exists tickets_estado_idx on public.tickets (estado, updated_at desc);
create index if not exists tickets_creado_por_idx on public.tickets (creado_por);

create table if not exists public.ticket_mensajes (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.tickets(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  de text not null check (de in ('cliente', 'halyon')),
  autor_nombre text,
  texto text not null check (char_length(texto) between 1 and 5000),
  created_at timestamptz not null default now()
);
comment on table public.ticket_mensajes is 'Lo que se escriben el cliente y Halyon en cada ticket (CV-171, 0080).';
create index if not exists ticket_mensajes_ticket_idx on public.ticket_mensajes (ticket_id, created_at);
create index if not exists ticket_mensajes_ws_idx on public.ticket_mensajes (workspace_id);

alter table public.tickets enable row level security;
alter table public.ticket_mensajes enable row level security;
revoke all on public.tickets from anon, authenticated;
revoke all on public.ticket_mensajes from anon, authenticated;

drop trigger if exists trg_tickets_touch on public.tickets;
create trigger trg_tickets_touch before update on public.tickets for each row execute function public.touch_updated_at();
