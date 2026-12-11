-- 11/10 (Maxi, CV-165): debajo de la burbuja, si el cliente abrió el link que
-- le mandaste (un producto, por ahora) y cuándo. Cada link que sale desde una
-- charla lleva un código corto (?e=…); al abrirse la página pública, se anota.
create table if not exists public.links_enviados (
  codigo text primary key check (codigo ~ '^[a-z0-9]{6,16}$'),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  conversacion_id uuid references public.conversaciones(id) on delete cascade,
  tipo text not null check (tipo in ('producto', 'propiedad', 'proyecto', 'otro')),
  ref_id uuid,
  creado_at timestamptz not null default now(),
  abierto_at timestamptz,
  ultima_at timestamptz,
  veces integer not null default 0 check (veces >= 0)
);
comment on table public.links_enviados is 'Links mandados desde una charla con su código corto, y cuándo los abrió el cliente (CV-165, 0078).';
create index if not exists links_enviados_conv_idx on public.links_enviados (conversacion_id, creado_at desc);
alter table public.links_enviados enable row level security;
revoke all on public.links_enviados from anon, authenticated;
