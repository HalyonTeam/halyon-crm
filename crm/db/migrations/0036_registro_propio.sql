-- 0036 · Registro propio (Bloque 8 de la etapa 4, 2.8 / A6).
-- Cualquiera puede darse de alta solo desde /registro: deja sus datos, le
-- llega el link al mail (o entra con Google) y al confirmar se crea su empresa
-- con la plantilla del rubro y la prueba de 7 días del plan Negocio; al
-- vencer vuelve al plan gratis (Prueba) sin borrar nada.
--
-- Esta tabla guarda cada registro: lo pendiente (esperando que confirme el
-- mail) y lo completado (con la empresa que se creó), para verlo en Super
-- Admin y para no crear empresas repetidas. La prueba de 7 días vive en
-- workspaces.config.prueba (plan, hasta, vuelve_a, avisos, vencida_at).
create table public.registros (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  nombre text not null,
  telefono text,
  negocio text not null,
  plantilla text not null check (plantilla in ('ventas', 'turnos', 'inmobiliaria')),
  origen text not null default 'mail' check (origen in ('mail', 'google')),
  estado text not null default 'pendiente' check (estado in ('pendiente', 'completado')),
  ip text,
  workspace_id uuid references public.workspaces(id) on delete set null,
  acepto_terminos_at timestamptz,
  created_at timestamptz not null default now(),
  completado_at timestamptz
);
create index registros_email_idx on public.registros (lower(email), created_at desc);
create index registros_estado_idx on public.registros (estado, created_at desc);
alter table public.registros enable row level security;
revoke all on public.registros from anon, authenticated;
comment on table public.registros is 'Altas por cuenta propia (/registro): pendiente = esperando confirmar el mail; completado = empresa creada (workspace_id).';
comment on column public.registros.acepto_terminos_at is 'Cuándo aceptó los términos y la privacidad (borrador, revisar).';
