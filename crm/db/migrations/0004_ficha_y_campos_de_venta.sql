-- 0004 · Ficha de contacto, campos de venta y configuración por empresa.
--  - notas: notas internas de un contacto, una oportunidad o una charla.
--  - reuniones: reuniones con el contacto (con link de Meet si Google está conectado).
--  - actividad: lo que pasó con cada contacto/oportunidad (cambios de etapa, tareas, etc.).
--  - leads: campos de venta de Halyon (docs/estrategia-comercial.md) y montos en pesos.
--  - contacts: rubro y ciudad del negocio.
--  - workspaces: plantillas, configuración (etapas del embudo, campos, textos) y suspensión.
-- Todas las tablas nuevas con RLS y sin políticas: solo entra la API.

-- ── Notas ──────────────────────────────────────────────────────────────────
create table public.notas (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  contact_id uuid references public.contacts(id) on delete cascade,
  lead_id uuid references public.leads(id) on delete cascade,
  conversacion text,
  texto text not null check (length(texto) between 1 and 5000),
  autor_id uuid references public.team_members(id) on delete set null,
  autor_nombre text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
comment on table public.notas is 'Notas internas: de un contacto, de una oportunidad o de una charla (conversacion = "cuenta::contacto"). El cliente nunca las ve.';
create index notas_contacto_idx on public.notas (workspace_id, contact_id, created_at desc) where deleted_at is null;
create index notas_lead_idx on public.notas (workspace_id, lead_id) where deleted_at is null;
create index notas_conversacion_idx on public.notas (workspace_id, conversacion) where deleted_at is null;
alter table public.notas enable row level security;

-- ── Reuniones ──────────────────────────────────────────────────────────────
create table public.reuniones (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  contact_id uuid references public.contacts(id) on delete set null,
  lead_id uuid references public.leads(id) on delete set null,
  titulo text not null check (length(titulo) between 1 and 200),
  descripcion text,
  inicio timestamptz not null,
  fin timestamptz not null,
  meet_url text,
  google_event_id text,
  invitados text[] not null default '{}',
  estado text not null default 'agendada' check (estado in ('agendada', 'hecha', 'cancelada', 'no_vino')),
  origen text not null default 'manual' check (origen in ('manual', 'bot', 'charla', 'oportunidad')),
  creada_por uuid references public.team_members(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  constraint reuniones_fin_despues check (fin > inicio)
);
comment on table public.reuniones is 'Reuniones con contactos. Si Google Calendar está conectado se crean ahí con link de Meet (google_event_id, meet_url).';
create index reuniones_inicio_idx on public.reuniones (workspace_id, inicio) where deleted_at is null;
create index reuniones_contacto_idx on public.reuniones (workspace_id, contact_id) where deleted_at is null;
alter table public.reuniones enable row level security;

-- ── Actividad ──────────────────────────────────────────────────────────────
create table public.actividad (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  contact_id uuid references public.contacts(id) on delete cascade,
  lead_id uuid references public.leads(id) on delete cascade,
  tipo text not null,
  detalle jsonb not null default '{}',
  autor_id uuid references public.team_members(id) on delete set null,
  autor_nombre text,
  created_at timestamptz not null default now()
);
comment on table public.actividad is 'Historial: cambios de etapa, semáforo, tareas hechas, reuniones, respuestas del bot. Alimenta la ficha y los reportes del embudo.';
create index actividad_contacto_idx on public.actividad (workspace_id, contact_id, created_at desc);
create index actividad_lead_idx on public.actividad (workspace_id, lead_id, created_at desc);
create index actividad_tipo_idx on public.actividad (workspace_id, tipo, created_at desc);
alter table public.actividad enable row level security;

-- ── Contactos: datos del negocio ───────────────────────────────────────────
alter table public.contacts
  add column rubro text,
  add column ciudad text;

-- ── Oportunidades: campos de venta ─────────────────────────────────────────
alter table public.leads
  add column semaforo text check (semaforo in ('verde', 'amarillo', 'rojo')),
  add column necesidad text check (necesidad in ('presencia', 'catalogo', 'tienda', 'especial')),
  add column dominio text check (dominio in ('si', 'no', 'no_sabe')),
  add column problema text,
  add column respuesta text,
  add column proxima_accion text,
  add column proxima_accion_at timestamptz,
  add column motivo_descarte text,
  add column monto numeric(14, 2),
  add column moneda text not null default 'ARS' check (moneda in ('ARS', 'USD')),
  add column campos jsonb not null default '{}',
  add column etapa_cambiada_at timestamptz not null default now(),
  add column cerrada_at timestamptz;
comment on column public.leads.semaforo is 'verde: necesidad + interés (reunión); amarillo: puede servir, no ahora (seguimiento con fecha); rojo: no encaja.';
comment on column public.leads.campos is 'Campos extra de la plantilla del rubro (ej. inmobiliaria).';
comment on column public.leads.amount_usd is 'VIEJO: reemplazado por monto + moneda. Se borra cuando la API vieja deje de usarlo (etapa 4).';

update public.leads set monto = amount_usd, moneda = 'USD' where amount_usd is not null and monto is null;
update public.leads set etapa_cambiada_at = updated_at;

create index leads_proxima_accion_idx on public.leads (workspace_id, proxima_accion_at) where deleted_at is null;
create index leads_etapa_idx on public.leads (workspace_id, stage) where deleted_at is null;

-- ── Empresas: plantillas, configuración y suspensión ───────────────────────
alter table public.workspaces
  add column plantillas text[] not null default '{ventas}',
  add column config jsonb not null default '{}',
  add column suspendida_at timestamptz,
  add column onboarding_at timestamptz;
comment on column public.workspaces.plantillas is 'Plantillas por rubro: ventas, inmobiliaria, turnos. Se combinan.';
comment on column public.workspaces.config is 'Configuración de la empresa: embudo (etapas), campos, textos, horarios. Sale de la plantilla y cada empresa la ajusta.';
comment on column public.workspaces.suspendida_at is 'Si tiene fecha, nadie de la empresa puede entrar (lo decide el Super Admin).';

-- Las empresas existentes ya pasaron el primer ingreso.
update public.workspaces set onboarding_at = coalesce(onboarding_at, created_at);
update public.workspaces set plantillas = '{turnos}' where primary_module = 'appointments' and not sales_enabled;
