-- 0030 · Instagram y Facebook por Zernio (fase 2 del plan de Zernio y C2 de la etapa 3).
--
-- 1. Las charlas aceptan el canal "facebook" (Messenger). Instagram ya estaba.
-- 2. Comentarios de Instagram y Facebook: no son charlas (son públicos y cuelgan
--    de una publicación), así que van en su propia tabla. Entran por el webhook
--    de Zernio (comment.received) y se responden en público o por privado
--    (Meta permite un solo mensaje privado por comentario).

alter table public.conversaciones drop constraint if exists conversaciones_canal_check;
alter table public.conversaciones add constraint conversaciones_canal_check
  check (canal in ('whatsapp', 'instagram', 'facebook', 'email'));

create table public.comentarios (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  cuenta_id uuid not null references public.cuentas_canal(id) on delete cascade,
  plataforma text not null check (plataforma in ('instagram', 'facebook')),
  externo_id text not null,
  post_externo_id text not null,
  post_texto text,
  post_imagen text,
  post_link text,
  padre_externo_id text,
  autor_id text,
  autor_usuario text,
  autor_nombre text,
  autor_foto text,
  propio boolean not null default false,
  texto text,
  estado text not null default 'nuevo' check (estado in ('nuevo', 'visto', 'respondido', 'oculto')),
  respuesta_privada_at timestamptz,
  respondido_por uuid references public.team_members(id) on delete set null,
  anuncio jsonb,
  contact_id uuid references public.contacts(id) on delete set null,
  raw jsonb,
  escrito_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint comentarios_unico unique (workspace_id, plataforma, externo_id)
);
comment on table public.comentarios is 'Comentarios de Instagram y Facebook (por Zernio). propio = lo escribió la cuenta (nuestras respuestas públicas).';
comment on column public.comentarios.respuesta_privada_at is 'Meta deja un solo mensaje privado por comentario: si tiene fecha, ya se usó.';
comment on column public.comentarios.anuncio is 'Si el comentario es en un anuncio: { id, titulo } (Instagram) o { estado } (Facebook).';
create index comentarios_bandeja_idx on public.comentarios (workspace_id, estado, escrito_at desc);
create index comentarios_post_idx on public.comentarios (workspace_id, post_externo_id);
create index comentarios_cuenta_idx on public.comentarios (cuenta_id);
create index comentarios_contacto_idx on public.comentarios (contact_id);
create index comentarios_respondido_por_idx on public.comentarios (respondido_por);

create trigger trg_comentarios_touch before update on public.comentarios
  for each row execute function public.touch_updated_at();
create trigger misma_empresa before insert or update on public.comentarios
  for each row execute function public.halyon_misma_empresa('cuenta_id', 'cuentas_canal', 'contact_id', 'contacts', 'respondido_por', 'team_members');

alter table public.comentarios enable row level security;
