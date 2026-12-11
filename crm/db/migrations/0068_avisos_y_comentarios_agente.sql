-- 0068 · Avisos al asignar y el agente en los comentarios (tanda 16).
--
-- 1. Tareas, oportunidades y proyectos guardan quién se los asignó a la persona
--    y cuándo (assigned_by, assigned_at). Con eso le llega el aviso y Hoy le
--    muestra "Te asignaron" (lo que otra persona le pasó y sigue pendiente).
-- 2. Cada cuenta de Instagram o Facebook tiene su ajuste "Respuestas a
--    comentarios": apagado (por defecto), propone (el agente arma un borrador
--    que una persona publica, edita o descarta) o solo (el agente publica).
-- 3. Cada comentario guarda lo que hizo el agente: el borrador, si lo publicó,
--    o si lo dejó para una persona (queja, insulto, spam o algo privado) y
--    por qué. Las respuestas que publicó el agente quedan marcadas
--    (por_agente) para no contestarse a sí mismo.
--
-- Aditiva: se puede correr más de una vez.

-- 1. Quién asignó y cuándo ---------------------------------------------------
alter table public.tasks add column if not exists assigned_by uuid references public.team_members(id) on delete set null;
alter table public.tasks add column if not exists assigned_at timestamptz;
alter table public.leads add column if not exists assigned_by uuid references public.team_members(id) on delete set null;
alter table public.leads add column if not exists assigned_at timestamptz;
alter table public.projects add column if not exists assigned_by uuid references public.team_members(id) on delete set null;
alter table public.projects add column if not exists assigned_at timestamptz;

comment on column public.tasks.assigned_by is 'Quién le asignó la tarea a assigned_to (null = se la asignó sola o nadie). Para el aviso y "Te asignaron" en Hoy.';
comment on column public.tasks.assigned_at is 'Cuándo se asignó a assigned_to por última vez.';
comment on column public.leads.assigned_by is 'Quién le asignó la oportunidad a assigned_to (null = se la asignó sola o nadie).';
comment on column public.leads.assigned_at is 'Cuándo se asignó a assigned_to por última vez.';
comment on column public.projects.assigned_by is 'Quién le asignó el proyecto a assigned_to (null = se lo asignó solo o nadie).';
comment on column public.projects.assigned_at is 'Cuándo se asignó a assigned_to por última vez.';

-- Quien asigna también tiene que ser de la misma empresa (como en 0018)
drop trigger if exists misma_empresa on public.tasks;
create trigger misma_empresa before insert or update on public.tasks
  for each row execute function public.halyon_misma_empresa('lead_id', 'leads', 'contact_id', 'contacts', 'project_id', 'projects', 'assigned_to', 'team_members', 'created_by', 'team_members', 'completed_by', 'team_members', 'assigned_by', 'team_members');
drop trigger if exists misma_empresa on public.leads;
create trigger misma_empresa before insert or update on public.leads
  for each row execute function public.halyon_misma_empresa('contact_id', 'contacts', 'assigned_to', 'team_members', 'created_by', 'team_members', 'assigned_by', 'team_members');
drop trigger if exists misma_empresa on public.projects;
create trigger misma_empresa before insert or update on public.projects
  for each row execute function public.halyon_misma_empresa('contact_id', 'contacts', 'lead_id', 'leads', 'assigned_to', 'team_members', 'created_by', 'team_members', 'assigned_by', 'team_members');

create index if not exists tasks_asignadas_idx on public.tasks (workspace_id, assigned_to, assigned_at desc) where assigned_by is not null and deleted_at is null;
create index if not exists leads_asignadas_idx on public.leads (workspace_id, assigned_to, assigned_at desc) where assigned_by is not null and deleted_at is null;
create index if not exists projects_asignados_idx on public.projects (workspace_id, assigned_to, assigned_at desc) where assigned_by is not null and deleted_at is null;
create index if not exists tasks_assigned_by_idx on public.tasks (assigned_by) where assigned_by is not null;
create index if not exists leads_assigned_by_idx on public.leads (assigned_by) where assigned_by is not null;
create index if not exists projects_assigned_by_idx on public.projects (assigned_by) where assigned_by is not null;

-- 2. Respuestas a comentarios, por cuenta ------------------------------------
alter table public.cuentas_canal add column if not exists comentarios_agente text not null default 'apagado';
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'cuentas_canal_comentarios_agente_check') then
    alter table public.cuentas_canal add constraint cuentas_canal_comentarios_agente_check check (comentarios_agente in ('apagado', 'propone', 'solo'));
  end if;
end $$;
comment on column public.cuentas_canal.comentarios_agente is 'Respuestas a comentarios (Instagram y Facebook): apagado, propone (borrador para que una persona lo publique) o solo (el agente publica).';

-- 3. Lo que hizo el agente con cada comentario -------------------------------
alter table public.comentarios add column if not exists agente_estado text;
alter table public.comentarios add column if not exists agente_texto text;
alter table public.comentarios add column if not exists agente_motivo text;
alter table public.comentarios add column if not exists agente_privado boolean not null default false;
alter table public.comentarios add column if not exists agente_at timestamptz;
alter table public.comentarios add column if not exists por_agente boolean not null default false;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'comentarios_agente_estado_check') then
    alter table public.comentarios add constraint comentarios_agente_estado_check check (agente_estado is null or agente_estado in ('borrador', 'publicado', 'para_persona', 'descartado'));
  end if;
end $$;
comment on column public.comentarios.agente_estado is 'Lo que hizo el agente: borrador (espera que una persona lo publique), publicado, para_persona (no responde en público) o descartado (una persona lo descartó). null = no lo tocó.';
comment on column public.comentarios.agente_texto is 'El borrador del agente, o lo que publicó.';
comment on column public.comentarios.agente_motivo is 'Por qué lo dejó para una persona (queja, insulto, spam, pide algo privado).';
comment on column public.comentarios.agente_privado is 'El agente sugiere seguir por mensaje directo.';
comment on column public.comentarios.por_agente is 'Respuesta propia publicada por el agente (no se responde a sí mismo).';

create index if not exists comentarios_agente_idx on public.comentarios (workspace_id, agente_estado) where agente_estado is not null;
