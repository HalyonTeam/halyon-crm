-- 0006 · Conversaciones, archivos de WhatsApp y avisos.
--  - conversaciones: una fila por charla (cuenta + contacto) con lo que la
--    bandeja necesita: no leídos, último mensaje, ventana de 24 h, a quién
--    está asignada, bot pausado o derivado a una persona.
--    Se mantiene sola con un trigger al entrar cada mensaje (así también sirve
--    para la API vieja, que sigue guardando mails hasta la etapa 4).
--  - mensajes: respuesta citada, archivo en Storage, reacciones.
--  - Storage: bucket privado "medios" (links firmados de corta duración).
--  - notificaciones: avisos en la app (ej. "el bot agendó una reunión").

-- ── Conversaciones ─────────────────────────────────────────────────────────
create table public.conversaciones (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  canal text not null default 'whatsapp' check (canal in ('whatsapp', 'instagram', 'email')),
  cuenta text not null,
  contacto_ref text not null,
  contact_id uuid references public.contacts(id) on delete set null,
  asignada_a uuid references public.team_members(id) on delete set null,
  estado text not null default 'abierta' check (estado in ('abierta', 'archivada')),
  no_leidos integer not null default 0 check (no_leidos >= 0),
  marcada_no_leida boolean not null default false,
  ultimo_mensaje_at timestamptz,
  ultimo_mensaje_texto text,
  ultimo_mensaje_tipo text,
  ultimo_mensaje_direccion text,
  ultimo_entrante_at timestamptz,
  bot_pausado boolean not null default false,
  bot_pausado_por text,
  bot_pausado_at timestamptz,
  derivada boolean not null default false,
  derivada_motivo text,
  derivada_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint conversaciones_unica unique (workspace_id, cuenta, contacto_ref)
);
comment on table public.conversaciones is 'Una charla (cuenta + contacto). La mantiene el trigger de mensajes. cuenta = waba_phone (kapso:…, ig:…, casilla de mail); contacto_ref = contact_phone.';
comment on column public.conversaciones.ultimo_entrante_at is 'Último mensaje del contacto: la ventana de 24 h de WhatsApp se cuenta desde acá.';
comment on column public.conversaciones.derivada is 'El bot la pasó a una persona (pidió humano, cupo del bot, tema especial).';
create index conversaciones_bandeja_idx on public.conversaciones (workspace_id, estado, ultimo_mensaje_at desc);
create index conversaciones_contacto_idx on public.conversaciones (workspace_id, contact_id);
alter table public.conversaciones enable row level security;

-- ── Mensajes: vínculo con la charla, citas, archivos y reacciones ──────────
alter table public.mensajes
  add column conversacion_id uuid references public.conversaciones(id) on delete cascade,
  add column responde_a text,
  add column media_path text,
  add column media_nombre text,
  add column media_tamano integer,
  add column transcripcion text,
  add column reacciones jsonb not null default '[]';
comment on column public.mensajes.responde_a is 'external_id del mensaje citado (respuesta a un mensaje).';
comment on column public.mensajes.media_path is 'Ruta del archivo en el bucket privado "medios" ({empresa}/{charla}/{archivo}).';
create index mensajes_conversacion_idx on public.mensajes (conversacion_id, sent_at desc) where deleted_at is null;
create index mensajes_external_idx on public.mensajes (workspace_id, external_id);

-- Resumen de la charla al guardar cada mensaje.
create or replace function public.mensajes_a_conversacion()
returns trigger
language plpgsql
set search_path to 'pg_catalog', 'public'
as $$
declare
  conv uuid;
  entrante boolean := new.direction = 'inbound';
  cuando timestamptz := coalesce(new.sent_at, new.created_at, now());
  resumen text := left(coalesce(nullif(new.body, ''), '(' || coalesce(new.type, 'mensaje') || ')'), 280);
begin
  if new.waba_phone is null or new.contact_phone is null then
    return new;
  end if;
  insert into public.conversaciones as c (
    workspace_id, canal, cuenta, contacto_ref, contact_id,
    no_leidos, ultimo_mensaje_at, ultimo_mensaje_texto, ultimo_mensaje_tipo,
    ultimo_mensaje_direccion, ultimo_entrante_at
  ) values (
    new.workspace_id, coalesce(new.channel, 'whatsapp'), new.waba_phone, new.contact_phone, new.contact_id,
    case when entrante and coalesce(new.status, 'received') = 'received' then 1 else 0 end,
    cuando, resumen, new.type, new.direction, case when entrante then cuando end
  )
  on conflict (workspace_id, cuenta, contacto_ref) do update set
    contact_id = coalesce(c.contact_id, excluded.contact_id),
    no_leidos = c.no_leidos + excluded.no_leidos,
    marcada_no_leida = case when entrante then c.marcada_no_leida else false end,
    estado = case when entrante then 'abierta' else c.estado end,
    ultimo_mensaje_at = greatest(coalesce(c.ultimo_mensaje_at, excluded.ultimo_mensaje_at), excluded.ultimo_mensaje_at),
    ultimo_mensaje_texto = case when excluded.ultimo_mensaje_at >= coalesce(c.ultimo_mensaje_at, '-infinity') then excluded.ultimo_mensaje_texto else c.ultimo_mensaje_texto end,
    ultimo_mensaje_tipo = case when excluded.ultimo_mensaje_at >= coalesce(c.ultimo_mensaje_at, '-infinity') then excluded.ultimo_mensaje_tipo else c.ultimo_mensaje_tipo end,
    ultimo_mensaje_direccion = case when excluded.ultimo_mensaje_at >= coalesce(c.ultimo_mensaje_at, '-infinity') then excluded.ultimo_mensaje_direccion else c.ultimo_mensaje_direccion end,
    ultimo_entrante_at = greatest(c.ultimo_entrante_at, excluded.ultimo_entrante_at),
    updated_at = now()
  returning c.id into conv;
  new.conversacion_id := conv;
  return new;
end;
$$;

create trigger mensajes_a_conversacion
before insert on public.mensajes
for each row execute function public.mensajes_a_conversacion();

-- Charlas de los mensajes que ya existen.
insert into public.conversaciones (workspace_id, canal, cuenta, contacto_ref, contact_id, no_leidos,
  ultimo_mensaje_at, ultimo_mensaje_texto, ultimo_mensaje_tipo, ultimo_mensaje_direccion, ultimo_entrante_at)
select m.workspace_id,
       (array_agg(m.channel order by coalesce(m.sent_at, m.created_at) desc))[1],
       m.waba_phone, m.contact_phone,
       (array_agg(m.contact_id) filter (where m.contact_id is not null))[1],
       count(*) filter (where m.direction = 'inbound' and m.status = 'received'),
       max(coalesce(m.sent_at, m.created_at)),
       left((array_agg(coalesce(nullif(m.body, ''), '(' || m.type || ')') order by coalesce(m.sent_at, m.created_at) desc))[1], 280),
       (array_agg(m.type order by coalesce(m.sent_at, m.created_at) desc))[1],
       (array_agg(m.direction order by coalesce(m.sent_at, m.created_at) desc))[1],
       max(coalesce(m.sent_at, m.created_at)) filter (where m.direction = 'inbound')
from public.mensajes m
where m.deleted_at is null and m.waba_phone is not null and m.contact_phone is not null
group by m.workspace_id, m.waba_phone, m.contact_phone
on conflict (workspace_id, cuenta, contacto_ref) do nothing;

update public.mensajes m set conversacion_id = c.id
from public.conversaciones c
where c.workspace_id = m.workspace_id and c.cuenta = m.waba_phone and c.contacto_ref = m.contact_phone
  and m.conversacion_id is null;

-- El bot pausado y la derivación a humano pasan a la charla.
update public.conversaciones c set bot_pausado = true, bot_pausado_at = s.ai_paused_at, bot_pausado_por = s.ai_paused_by
from public.conversation_states s
where s.workspace_id = c.workspace_id and s.waba_phone = c.cuenta and s.contact_phone = c.contacto_ref and s.ai_paused;

update public.conversaciones c set derivada = true, derivada_motivo = s.handoff_reason, derivada_at = s.updated_at
from public.ai_whatsapp_conversation_state s
where s.workspace_id = c.workspace_id and s.waba_phone = c.cuenta and s.contact_phone = c.contacto_ref and s.handoff_to_human;

-- ── Empresas: cuenta de WhatsApp Business (para listar plantillas) ─────────
alter table public.workspaces add column kapso_waba_id text;
comment on column public.workspaces.kapso_waba_id is 'business_account_id de WhatsApp (Kapso): hace falta para listar las plantillas aprobadas.';

-- ── Storage: archivos de las charlas ───────────────────────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('medios', 'medios', false, 104857600, array[
  'image/jpeg', 'image/png', 'image/webp', 'image/gif',
  'audio/ogg', 'audio/mpeg', 'audio/mp4', 'audio/aac', 'audio/amr', 'audio/webm',
  'video/mp4', 'video/3gpp', 'video/quicktime',
  'application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'text/plain', 'text/csv', 'application/zip', 'application/octet-stream'
])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- ── Avisos en la app ───────────────────────────────────────────────────────
create table public.notificaciones (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  para uuid references public.team_members(id) on delete cascade,
  tipo text not null,
  titulo text not null,
  cuerpo text,
  link text,
  leida_at timestamptz,
  created_at timestamptz not null default now()
);
comment on table public.notificaciones is 'Avisos en la app. para = null: para todo el equipo. Ej: el bot agendó una reunión o alguien pidió hablar con una persona.';
create index notificaciones_idx on public.notificaciones (workspace_id, created_at desc);
alter table public.notificaciones enable row level security;
