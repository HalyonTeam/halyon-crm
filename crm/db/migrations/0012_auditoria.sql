-- 0012 · Auditoría del Super Admin
-- Registro de lo que hace Halyon sobre las empresas: altas, cambios de
-- plantilla, suspensiones y todo lo que se cambia entrando como soporte.
-- Solo la API (service role) lee y escribe: RLS prendido y sin políticas.

create table if not exists public.auditoria (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  workspace_id uuid references public.workspaces(id) on delete set null,
  actor_uid text not null,
  actor_email text,
  accion text not null,
  detalle jsonb not null default '{}',
  ip text
);

alter table public.auditoria enable row level security;
revoke all on public.auditoria from anon, authenticated;

create index if not exists auditoria_ws_fecha on public.auditoria (workspace_id, created_at desc);
create index if not exists auditoria_fecha on public.auditoria (created_at desc);

comment on table public.auditoria is 'Lo que hace el Super Admin sobre las empresas (alta, plantillas, suspensión, soporte). Solo la API.';
comment on column public.auditoria.accion is 'alta, cambio, suspension, reactivacion, soporte_entrada, soporte_cambio, invitacion, kapso_link…';

alter table public.workspaces
  add column if not exists suspendida_motivo text;

comment on column public.workspaces.suspendida_motivo is 'Por qué se suspendió (lo ve el Super Admin).';
