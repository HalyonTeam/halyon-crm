-- 0000_base.sql · Halyon CRM
-- Estructura inicial de la base, reconstruida desde pg_catalog con
-- crm/db/scripts/dump-schema.mjs.
-- Quedan afuera las tablas wolf_copilot_* (copia vieja del proyecto Wolf):
-- en producción las borra 0001_fuera_wolf.sql.

set check_function_bodies = off;
set client_min_messages = warning;

-- Extensiones
create extension if not exists btree_gist with schema extensions;

-- Tipos
create type public.appointment_source as enum ('whatsapp', 'instagram', 'email', 'web', 'manual', 'imported');
create type public.appointment_status as enum ('requested', 'pending_confirmation', 'confirmed', 'reschedule_requested', 'cancelled', 'completed', 'no_show', 'human_required');
create type public.lead_source as enum ('landing', 'whatsapp', 'instagram', 'email', 'referido', 'directo', 'otro');
create type public.lead_temperature as enum ('frio', 'tibio', 'caliente');
create type public.service_type as enum ('landing', 'saas', 'app', 'web', 'bot_ia', 'automatizacion', 'consultoria', 'mantenimiento', 'personalizado');
create type public.task_priority as enum ('alta', 'media', 'baja');
create type public.task_status as enum ('pendiente', 'en_progreso', 'hecho');
create type public.user_role as enum ('owner', 'admin', 'vendedor', 'operador', 'viewer');

-- Funciones
CREATE OR REPLACE FUNCTION public.current_user_workspace_id()
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
    SELECT workspace_id FROM team_members
    WHERE firebase_uid = current_setting('app.current_uid', true)
    AND deleted_at IS NULL
    LIMIT 1
  $function$;

CREATE OR REPLACE FUNCTION public.rls_auto_enable()
 RETURNS event_trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE
  cmd record;
BEGIN
  FOR cmd IN
    SELECT *
    FROM pg_event_trigger_ddl_commands()
    WHERE command_tag IN ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
      AND object_type IN ('table','partitioned table')
  LOOP
     IF cmd.schema_name IS NOT NULL AND cmd.schema_name IN ('public') AND cmd.schema_name NOT IN ('pg_catalog','information_schema') AND cmd.schema_name NOT LIKE 'pg_toast%' AND cmd.schema_name NOT LIKE 'pg_temp%' THEN
      BEGIN
        EXECUTE format('alter table if exists %s enable row level security', cmd.object_identity);
        RAISE LOG 'rls_auto_enable: enabled RLS on %', cmd.object_identity;
      EXCEPTION
        WHEN OTHERS THEN
          RAISE LOG 'rls_auto_enable: failed to enable RLS on %', cmd.object_identity;
      END;
     ELSE
        RAISE LOG 'rls_auto_enable: skip % (either system schema or not in enforced list: %.)', cmd.object_identity, cmd.schema_name;
     END IF;
  END LOOP;
END;
$function$;

CREATE OR REPLACE FUNCTION public.set_snippets_updated_at()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.touch_updated_at()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN NEW.updated_at = now(); RETURN NEW; END;
$function$;

CREATE OR REPLACE FUNCTION public.update_updated_at()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.update_updated_at_column()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_temp'
AS $function$
BEGIN
    NEW.updated_at = timezone('utc'::text, now());
    RETURN NEW;
END;
$function$;

-- Tablas
create table public.agent_blackboard (
  id uuid default gen_random_uuid() not null,
  workspace_id uuid not null,
  contact_phone character varying(50) not null,
  waba_phone character varying(50) not null,
  active_agent character varying(50) default 'clasificador'::character varying not null,
  last_intent character varying(100),
  customer_sentiment character varying(50) default 'neutral'::character varying,
  budget_bracket character varying(50),
  detected_needs text[] default '{}'::text[],
  preferred_days text[] default '{}'::text[],
  variables jsonb default '{}'::jsonb,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null,
  constraint agent_blackboard_pkey PRIMARY KEY (id)
);
comment on table public.agent_blackboard is 'Pizarrón de memoria compartida para la colaboración multiagente y hand-off en Nexo CRM.';

create table public.agent_configs (
  id uuid default gen_random_uuid() not null,
  workspace_id uuid not null,
  module_key text not null,
  agent_mode text not null,
  system_prompt text,
  tone text,
  rules jsonb default '{}'::jsonb not null,
  allowed_tools text[] default '{}'::text[] not null,
  enabled boolean default true not null,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now(),
  constraint agent_configs_pkey PRIMARY KEY (id),
  constraint agent_configs_uniq UNIQUE (workspace_id, module_key, agent_mode)
);
comment on table public.agent_configs is 'Config del agente IA por (workspace, módulo, modo). Permite al mismo agente cambiar de personalidad según el módulo activo.';

create table public.agent_runs (
  id uuid default gen_random_uuid() not null,
  workspace_id uuid not null,
  module_key text,
  agent_mode text,
  use_case text not null,
  channel text,
  conversation_id text,
  waba_phone text,
  message_id uuid,
  provider text not null,
  model text,
  input_tokens integer,
  output_tokens integer,
  estimated_cost_usd numeric(10,6),
  latency_ms integer,
  success boolean default true not null,
  error_message text,
  fallback_used boolean default false not null,
  raw_response_excerpt text,
  created_at timestamp with time zone default now() not null,
  constraint agent_runs_pkey PRIMARY KEY (id)
);
comment on table public.agent_runs is 'Log de cada llamada al agente IA. Sirve para auditoría, medición de costos, debugging de respuestas y detección de patrones.';

create table public.ai_settings (
  workspace_id uuid not null,
  whatsapp_system_prompt text default 'Sos María, asistente del negocio. Respondés en castellano rioplatense de forma cálida, breve y profesional. Si te preguntan precios concretos, contestá con rangos generales y proponé agendar una llamada con Maxi.'::text not null,
  preferred_provider text default 'gemini'::text not null,
  auto_reply_per_waba jsonb default '{}'::jsonb not null,
  business_hours jsonb default '{}'::jsonb,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  whatsapp_cooldown_messages integer default 6 not null,
  whatsapp_cooldown_window_min integer default 60 not null,
  whatsapp_max_response_chars integer default 600 not null,
  internal_system_prompt text default 'Sos el asistente del CRM. Tenés acceso completo a contactos, leads, proyectos, tareas y mensajes. Ayudás a Maxi a gestionar el negocio: respondés preguntas sobre el estado de cada cliente, sugerís próximos pasos, identificás leads calientes que están sin contactar, etc. Sos directo y profesional. Cuando te pidan acciones (crear tarea, mover lead de etapa) confirmá antes de ejecutar.'::text not null,
  internal_provider_override text,
  internal_model_override text,
  provider_chain text[] default ARRAY['gemini'::text, 'anthropic'::text, 'openai'::text] not null,
  module_key text not null,
  constraint ai_settings_pkey PRIMARY KEY (workspace_id, module_key),
  constraint ai_settings_module_check CHECK ((module_key = ANY (ARRAY['sales'::text, 'appointments'::text, 'collections'::text, 'orders'::text, 'support'::text])))
);
comment on column public.ai_settings.provider_chain is 'Orden de prioridad de providers. El primer conectado se usa como principal; los siguientes son fallback si el principal falla por cuota/rate limit.';
comment on column public.ai_settings.module_key is 'Módulo al que pertenece esta configuración de IA. Cada modo del workspace tiene su propio prompt, provider chain y configuración.';

create table public.ai_whatsapp_conversation_state (
  workspace_id uuid not null,
  waba_phone text not null,
  contact_phone text not null,
  bot_messages_count integer default 0 not null,
  window_started_at timestamp with time zone,
  handoff_to_human boolean default false not null,
  handoff_reason text,
  last_inbound_at timestamp with time zone,
  last_bot_reply_at timestamp with time zone,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  constraint ai_whatsapp_conversation_state_pkey PRIMARY KEY (workspace_id, waba_phone, contact_phone)
);
comment on table public.ai_whatsapp_conversation_state is 'Estado por conversación del bot WhatsApp: contadores de cooldown y flag de handoff.';

create table public.appointments (
  id uuid default gen_random_uuid() not null,
  workspace_id uuid not null,
  contact_id uuid,
  service_id uuid,
  staff_member_id uuid,
  contact_name_snapshot text,
  contact_phone_snapshot text,
  start_at timestamp with time zone not null,
  end_at timestamp with time zone not null,
  status appointment_status default 'pending_confirmation'::appointment_status not null,
  source appointment_source default 'manual'::appointment_source not null,
  notes text,
  cancellation_reason text,
  external_calendar_event_id text,
  created_by_agent_run_id uuid,
  created_by uuid,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  deleted_at timestamp with time zone,
  constraint appointments_pkey PRIMARY KEY (id),
  constraint appointments_end_after_start CHECK ((end_at > start_at)),
  constraint appointments_no_overlap_per_staff EXCLUDE USING gist (staff_member_id WITH =, tstzrange(start_at, end_at, '[)'::text) WITH &&) WHERE (((deleted_at IS NULL) AND (staff_member_id IS NOT NULL) AND (status = ANY (ARRAY['requested'::appointment_status, 'pending_confirmation'::appointment_status, 'confirmed'::appointment_status, 'reschedule_requested'::appointment_status]))))
);
comment on table public.appointments is 'Turnos agendados. El exclusion constraint impide dobles reservas del mismo staff en horarios superpuestos.';

create table public.availability (
  id uuid default gen_random_uuid() not null,
  workspace_id uuid not null,
  event_type_id uuid,
  day_of_week integer not null,
  slots jsonb default '[]'::jsonb not null,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null,
  constraint availability_pkey PRIMARY KEY (id)
);
comment on table public.availability is 'Configuración de disponibilidad semanal para cada tipo de evento.';

create table public.contacts (
  id uuid default uuid_generate_v4() not null,
  workspace_id uuid not null,
  name text not null,
  email text,
  phone text,
  company text,
  avatar_url text,
  source lead_source,
  notes text,
  custom_fields jsonb default '[]'::jsonb not null,
  created_by uuid,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  deleted_at timestamp with time zone,
  instagram text,
  website text,
  pipeline_stage text,
  last_contacted_at timestamp with time zone,
  module_key text default 'sales'::text not null,
  constraint contacts_pkey PRIMARY KEY (id),
  constraint contacts_module_key_check CHECK ((module_key = ANY (ARRAY['sales'::text, 'appointments'::text, 'collections'::text, 'orders'::text, 'support'::text])))
);
comment on column public.contacts.module_key is 'Módulo al que pertenece este contacto. Cada módulo del workspace tiene su propio directorio de contactos.';

create table public.conversation_states (
  workspace_id uuid not null,
  waba_phone text not null,
  contact_phone text not null,
  ai_paused boolean default false not null,
  ai_paused_at timestamp with time zone,
  ai_paused_by text,
  updated_at timestamp with time zone default now() not null,
  constraint conversation_states_pkey PRIMARY KEY (workspace_id, waba_phone, contact_phone)
);

create table public.event_types (
  id uuid default gen_random_uuid() not null,
  workspace_id uuid not null,
  name character varying(255) not null,
  slug character varying(255) not null,
  description text,
  duration_minutes integer default 30 not null,
  price numeric(10,2),
  currency character varying(10) default 'ARS'::character varying,
  color character varying(50) default '#6366f1'::character varying,
  active boolean default true not null,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null,
  constraint event_types_pkey PRIMARY KEY (id)
);
comment on table public.event_types is 'Tipos de eventos/turnos disponibles para reserva pública (Cal.diy).';

create table public.integrations (
  id uuid default gen_random_uuid() not null,
  workspace_id uuid not null,
  provider text not null,
  api_key text,
  config jsonb default '{}'::jsonb not null,
  status text default 'connected'::text not null,
  last_error text,
  last_used_at timestamp with time zone,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  module_key text not null,
  constraint integrations_pkey PRIMARY KEY (id),
  constraint integrations_module_check CHECK ((module_key = ANY (ARRAY['sales'::text, 'appointments'::text, 'collections'::text, 'orders'::text, 'support'::text]))),
  constraint integrations_status_check CHECK ((status = ANY (ARRAY['connected'::text, 'disconnected'::text, 'error'::text]))),
  constraint integrations_ws_module_provider_uniq UNIQUE (workspace_id, module_key, provider)
);
comment on table public.integrations is 'API keys de servicios externos (Gemini, Anthropic, etc.). Nunca devolver api_key al frontend.';
comment on column public.integrations.api_key is 'Secret. Solo accesible desde el backend con service role key.';
comment on column public.integrations.module_key is 'Módulo al que pertenece esta conexión. Cada modo del workspace mantiene su propio set de integraciones; al cambiar de modo se ven solo las del modo actual.';

create table public.landing_chat_logs (
  id uuid default gen_random_uuid() not null,
  session_id text not null,
  ip text,
  role text not null,
  content text not null,
  model text,
  tokens_in integer,
  tokens_out integer,
  cost_usd numeric(10,6),
  pii_detected text[],
  lead_created_id uuid,
  created_at timestamp with time zone default now(),
  constraint landing_chat_logs_pkey PRIMARY KEY (id),
  constraint landing_chat_logs_role_check CHECK ((role = ANY (ARRAY['user'::text, 'assistant'::text, 'system'::text])))
);
comment on table public.landing_chat_logs is 'Sprint 134.X: turnos del chatbot del landing (OpenAI). Para auditoría + auto-lead + budget tracking.';
comment on column public.landing_chat_logs.session_id is 'ID generado por el browser para correlacionar turnos del mismo visitante.';
comment on column public.landing_chat_logs.pii_detected is 'Array de tipos de PII detectados en el mensaje user (email/phone). NULL si nada.';
comment on column public.landing_chat_logs.lead_created_id is 'Si este turno disparó la creación de un lead (Sprint Y), el id del lead.';

create table public.leads (
  id uuid default uuid_generate_v4() not null,
  workspace_id uuid not null,
  contact_id uuid,
  title text not null,
  company text,
  amount_usd numeric(12,2),
  stage text default 'nuevo'::text not null,
  temperature lead_temperature default 'frio'::lead_temperature,
  channel lead_source,
  service_type service_type,
  is_urgent boolean default false not null,
  notes text,
  created_by uuid,
  assigned_to uuid,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  deleted_at timestamp with time zone,
  contact_name text,
  contact_phone text,
  contact_email text,
  constraint leads_pkey PRIMARY KEY (id)
);

create table public.mensajes (
  id uuid default gen_random_uuid() not null,
  workspace_id uuid not null,
  ycloud_id text,
  wa_id text,
  direction text not null,
  waba_phone text not null,
  contact_phone text not null,
  contact_id uuid,
  type text not null,
  body text,
  media_url text,
  media_mime_type text,
  raw jsonb default '{}'::jsonb not null,
  status text default 'received'::text,
  error_code text,
  error_message text,
  sent_by text,
  sent_at timestamp with time zone,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  channel text default 'whatsapp'::text not null,
  deleted_at timestamp with time zone,
  constraint mensajes_pkey PRIMARY KEY (id),
  constraint mensajes_direction_check CHECK ((direction = ANY (ARRAY['inbound'::text, 'outbound'::text]))),
  constraint mensajes_status_check CHECK ((status = ANY (ARRAY['received'::text, 'sent'::text, 'delivered'::text, 'read'::text, 'failed'::text, 'pending'::text])))
);
comment on table public.mensajes is 'Mensajes de WhatsApp (in/out) recibidos via webhook YCloud o enviados via API.';
comment on column public.mensajes.ycloud_id is 'ID externo del mensaje según el canal. Reusado historicamente: YCloud message id (WA), wamid (Evolution), mid (Instagram), Message-ID (email IMAP). Usar para dedup. A normalizar como external_message_id en Fase 0.B.';
comment on column public.mensajes.wa_id is 'wamid de WhatsApp YCloud. Histórico — duplica función de ycloud_id. A consolidar en external_message_id en Fase 0.B.';
comment on column public.mensajes.direction is 'inbound = cliente nos escribió; outbound = nosotros mandamos';
comment on column public.mensajes.waba_phone is 'Identificador del canal nuestro: número WA (E.164), o prefijo "evo:<instanceName>" para Evolution Go, o prefijo "ig:<page_id>" para Instagram, o el email destino para channel=email. A normalizar como channel_id en Fase 0.B.';
comment on column public.mensajes.contact_phone is 'Identificador del contacto externo: teléfono E.164 para WA, prefijo "ig:<psid>" para IG, email para canal email. A normalizar como external_contact_id.';
comment on column public.mensajes.raw is 'Payload original de YCloud por si necesitamos campos no mapeados';
comment on column public.mensajes.channel is 'whatsapp | instagram | email — origen del canal';

create table public.pending_signups (
  id uuid default gen_random_uuid() not null,
  workspace_id uuid not null,
  firebase_uid text not null,
  email text,
  display_name text,
  status text default 'pending'::text not null,
  attempted_at timestamp with time zone default now() not null,
  last_attempt_at timestamp with time zone default now() not null,
  attempts integer default 1 not null,
  decided_at timestamp with time zone,
  decided_by uuid,
  created_at timestamp with time zone default now() not null,
  constraint pending_signups_pkey PRIMARY KEY (id),
  constraint pending_signups_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text])))
);
comment on table public.pending_signups is 'Usuarios que se loguearon con Firebase pero no están en team_members. El owner aprueba/rechaza desde Settings → Equipo.';

create table public.product_categories (
  id uuid default gen_random_uuid() not null,
  workspace_id uuid not null,
  name text not null,
  color text default '#6366f1'::text,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  deleted_at timestamp with time zone,
  constraint product_categories_pkey PRIMARY KEY (id)
);

create table public.products (
  id uuid default gen_random_uuid() not null,
  workspace_id uuid not null,
  name text not null,
  sku text,
  description text,
  kind text default 'fisico'::text not null,
  category_id uuid,
  price_usd numeric(12,2) default 0 not null,
  stock integer,
  stock_alert integer,
  image_url text,
  active boolean default true not null,
  tags text[] default ARRAY[]::text[] not null,
  created_by uuid,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  deleted_at timestamp with time zone,
  constraint products_pkey PRIMARY KEY (id),
  constraint products_kind_check CHECK ((kind = ANY (ARRAY['fisico'::text, 'digital'::text, 'servicio'::text])))
);
comment on table public.products is 'Sprint 82 + 104 — Catálogo de productos físicos / digitales / servicios. Stock opcional según kind.';

create table public.projects (
  id uuid default uuid_generate_v4() not null,
  workspace_id uuid not null,
  contact_id uuid,
  lead_id uuid,
  name text not null,
  type service_type,
  stage text default 'discovery'::text not null,
  amount_usd numeric(12,2),
  progress_pct integer default 0 not null,
  delivery_date date,
  invoice_pending boolean default false not null,
  notes text,
  created_by uuid,
  assigned_to uuid,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  deleted_at timestamp with time zone,
  client_name text,
  share_token text,
  share_enabled boolean default false not null,
  rubro_data jsonb default '{}'::jsonb not null,
  constraint projects_pkey PRIMARY KEY (id),
  constraint projects_progress_pct_check CHECK (((progress_pct >= 0) AND (progress_pct <= 100))),
  constraint projects_share_token_key UNIQUE (share_token)
);
comment on column public.projects.share_token is 'UUID público para acceder al proyecto desde /p/:token sin auth (read-only). NULL hasta que el dueño lo habilite.';
comment on column public.projects.share_enabled is 'Si false, el endpoint público devuelve 404 aunque el token exista. Permite revocar sin perder el token.';
comment on column public.projects.rubro_data is 'Campos extra dependientes del rubro del workspace. Ej. inmobiliaria: { tipo, operacion, m2, ambientes, direccion, external_listings: [...] }. Digital: { gallery, figma_url, repo_url, milestones }. Productos: { stock, sku, ... }.';

create table public.reservations (
  id uuid default gen_random_uuid() not null,
  workspace_id uuid not null,
  resource_id uuid,
  contact_id uuid,
  contact_name text,
  contact_phone text,
  contact_email text,
  guests integer default 1,
  start_at timestamp with time zone not null,
  end_at timestamp with time zone not null,
  status text default 'confirmed'::text not null,
  source text default 'manual'::text,
  amount numeric(12,2),
  currency text default 'ARS'::text,
  paid boolean default false,
  notes text,
  metadata jsonb default '{}'::jsonb not null,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  deleted_at timestamp with time zone,
  constraint reservations_pkey PRIMARY KEY (id),
  constraint reservations_check CHECK ((end_at > start_at)),
  constraint reservations_status_check CHECK ((status = ANY (ARRAY['requested'::text, 'confirmed'::text, 'in_progress'::text, 'completed'::text, 'cancelled'::text, 'no_show'::text])))
);

create table public.resources (
  id uuid default gen_random_uuid() not null,
  workspace_id uuid not null,
  name text not null,
  type text,
  capacity integer default 1,
  color text,
  description text,
  active boolean default true not null,
  display_order integer default 0 not null,
  metadata jsonb default '{}'::jsonb not null,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  deleted_at timestamp with time zone,
  constraint resources_pkey PRIMARY KEY (id)
);

create table public.services (
  id uuid default gen_random_uuid() not null,
  workspace_id uuid not null,
  name text not null,
  description text,
  duration_minutes integer not null,
  price numeric(12,2),
  currency text default 'ARS'::text,
  color text,
  active boolean default true not null,
  display_order integer default 0 not null,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  deleted_at timestamp with time zone,
  constraint services_pkey PRIMARY KEY (id),
  constraint services_currency_check CHECK ((currency ~ '^[A-Z]{3}$'::text)),
  constraint services_duration_minutes_check CHECK (((duration_minutes > 0) AND (duration_minutes <= 1440)))
);
comment on table public.services is 'Catálogo de servicios ofrecidos. Cada appointment apunta a uno. La duración define el slot por default.';

create table public.snippets (
  id uuid default gen_random_uuid() not null,
  workspace_id uuid not null,
  shortcut text not null,
  label text not null,
  body text not null,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  deleted_at timestamp with time zone,
  constraint snippets_pkey PRIMARY KEY (id)
);

create table public.staff_members (
  id uuid default gen_random_uuid() not null,
  workspace_id uuid not null,
  name text not null,
  email text,
  phone text,
  avatar_url text,
  color text,
  team_member_id uuid,
  external_calendar_id text,
  working_hours jsonb default '{}'::jsonb not null,
  active boolean default true not null,
  display_order integer default 0 not null,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  deleted_at timestamp with time zone,
  constraint staff_members_pkey PRIMARY KEY (id)
);
comment on table public.staff_members is 'Personal que atiende turnos. Pueden o no estar linkeados con team_members (usuarios del CRM).';

create table public.tasks (
  id uuid default uuid_generate_v4() not null,
  workspace_id uuid not null,
  title text not null,
  description text,
  priority task_priority default 'media'::task_priority not null,
  status task_status default 'pendiente'::task_status not null,
  due_date timestamp with time zone,
  contact_id uuid,
  lead_id uuid,
  project_id uuid,
  assigned_to uuid,
  created_by uuid,
  completed_at timestamp with time zone,
  completed_by uuid,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  deleted_at timestamp with time zone,
  constraint tasks_pkey PRIMARY KEY (id)
);

create table public.team_members (
  id uuid default gen_random_uuid() not null,
  workspace_id uuid not null,
  email text not null,
  name text,
  role text default 'viewer'::text not null,
  status text default 'pendiente'::text not null,
  firebase_uid text,
  invited_by text,
  invited_at timestamp with time zone default now() not null,
  accepted_at timestamp with time zone,
  last_active_at timestamp with time zone,
  deleted_at timestamp with time zone,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  constraint team_members_pkey PRIMARY KEY (id),
  constraint team_members_role_check CHECK ((role = ANY (ARRAY['owner'::text, 'admin'::text, 'vendedor'::text, 'operador'::text, 'viewer'::text]))),
  constraint team_members_status_check CHECK ((status = ANY (ARRAY['pendiente'::text, 'activo'::text, 'inactivo'::text]))),
  constraint team_members_workspace_id_email_key UNIQUE (workspace_id, email)
);
comment on table public.team_members is 'Miembros del workspace. Reemplaza a la tabla `users` (eliminada). Cada fila linkea un firebase_uid (Google login) con un workspace y un rol.';

create table public.tenant_modules (
  id uuid default gen_random_uuid() not null,
  workspace_id uuid not null,
  module_key text not null,
  enabled boolean default true not null,
  config jsonb default '{}'::jsonb not null,
  enabled_at timestamp with time zone default now(),
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now(),
  constraint tenant_modules_pkey PRIMARY KEY (id),
  constraint tenant_modules_workspace_module_uniq UNIQUE (workspace_id, module_key)
);
comment on table public.tenant_modules is 'Módulos activos por workspace. El sidebar dinámico y el backend filtran funcionalidad según las filas con enabled=true.';
comment on column public.tenant_modules.module_key is 'Identificador del módulo: sales | appointments | collections | orders | support | reviews.';
comment on column public.tenant_modules.config is 'Config por-módulo (ej: límites, horarios, integraciones). Estructura libre por módulo.';

create table public.usage_events (
  id uuid default gen_random_uuid() not null,
  workspace_id uuid not null,
  event_type text not null,
  quantity numeric default 1 not null,
  estimated_cost_usd numeric(10,6),
  module_key text,
  provider text,
  agent_run_id uuid,
  metadata jsonb default '{}'::jsonb not null,
  created_at timestamp with time zone default now() not null,
  constraint usage_events_pkey PRIMARY KEY (id)
);
comment on table public.usage_events is 'Eventos granulares para facturación, circuit breakers de costo y reportes. Cada mensaje, cada token, cada acción cuenta.';

create table public.workspaces (
  id uuid default uuid_generate_v4() not null,
  name text not null,
  slug text not null,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  deleted_at timestamp with time zone,
  commercial_name text,
  logo_url text,
  brand_color text,
  primary_module text default 'sales'::text not null,
  sales_enabled boolean default true,
  appointments_enabled boolean default true,
  ai_features_enabled boolean default true,
  business_type text default 'Servicios y Turnos'::text,
  plan text default 'Básico'::text,
  plan_expires_at timestamp with time zone,
  reservations_enabled boolean default false not null,
  products_enabled boolean default false not null,
  kapso_customer_id text,
  kapso_phone_number_id text,
  kapso_connected_at timestamp with time zone,
  kapso_setup_url text,
  constraint workspaces_pkey PRIMARY KEY (id),
  constraint workspaces_primary_module_check CHECK ((primary_module = ANY (ARRAY['sales'::text, 'appointments'::text, 'reservations'::text, 'collections'::text, 'orders'::text, 'support'::text]))),
  constraint workspaces_slug_key UNIQUE (slug)
);
comment on column public.workspaces.commercial_name is 'Nombre comercial mostrado en login/sidebar/footer. Si null, se usa workspaces.name.';
comment on column public.workspaces.logo_url is 'URL o data URL (data:image/png;base64,...) del logo del workspace.';
comment on column public.workspaces.brand_color is 'Color principal de marca en formato hex (#RRGGBB).';
comment on column public.workspaces.primary_module is 'Módulo cuyo dashboard se muestra al entrar al CRM. Default: sales. El sidebar respeta tenant_modules para mostrar/ocultar páginas secundarias.';
comment on column public.workspaces.plan is 'Plan del workspace (placeholder para futuro sistema SaaS). Valores futuros: free|pro|business|enterprise.';
comment on column public.workspaces.plan_expires_at is 'Fecha de vencimiento del plan (placeholder para futuro). NULL = no vence.';
comment on column public.workspaces.reservations_enabled is 'Si true, el workspace tiene activado el módulo de reservas (mesas/recursos), independiente de appointments_enabled (turnos con staff).';
comment on column public.workspaces.products_enabled is 'Si true, el módulo /crm/productos aparece en sidebar y la UI relacionada se habilita.';
comment on column public.workspaces.kapso_customer_id is 'ID del customer en Kapso. 1:1 con workspace.';
comment on column public.workspaces.kapso_phone_number_id is 'ID del número WA conectado en Kapso. null si pendiente.';
comment on column public.workspaces.kapso_connected_at is 'Timestamp del setup completado por el cliente.';
comment on column public.workspaces.kapso_setup_url is 'URL hosteada por Kapso para que el cliente conecte su número. Reusable hasta que conecta.';

-- Claves foráneas
alter table public.agent_configs add constraint agent_configs_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE;
alter table public.agent_runs add constraint agent_runs_message_id_fkey FOREIGN KEY (message_id) REFERENCES mensajes(id) ON DELETE SET NULL;
alter table public.agent_runs add constraint agent_runs_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE;
alter table public.ai_settings add constraint ai_settings_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE;
alter table public.ai_whatsapp_conversation_state add constraint ai_whatsapp_conversation_state_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE;
alter table public.appointments add constraint appointments_contact_id_fkey FOREIGN KEY (contact_id) REFERENCES contacts(id) ON DELETE SET NULL;
alter table public.appointments add constraint appointments_created_by_agent_run_id_fkey FOREIGN KEY (created_by_agent_run_id) REFERENCES agent_runs(id) ON DELETE SET NULL;
alter table public.appointments add constraint appointments_created_by_fkey FOREIGN KEY (created_by) REFERENCES team_members(id) ON DELETE SET NULL;
alter table public.appointments add constraint appointments_service_id_fkey FOREIGN KEY (service_id) REFERENCES services(id) ON DELETE SET NULL;
alter table public.appointments add constraint appointments_staff_member_id_fkey FOREIGN KEY (staff_member_id) REFERENCES staff_members(id) ON DELETE SET NULL;
alter table public.appointments add constraint appointments_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE;
alter table public.availability add constraint availability_event_type_id_fkey FOREIGN KEY (event_type_id) REFERENCES event_types(id) ON DELETE CASCADE;
alter table public.contacts add constraint contacts_created_by_fkey FOREIGN KEY (created_by) REFERENCES team_members(id) ON DELETE SET NULL;
alter table public.contacts add constraint contacts_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE RESTRICT;
alter table public.conversation_states add constraint conversation_states_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE;
alter table public.integrations add constraint integrations_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE;
alter table public.leads add constraint leads_assigned_to_fkey FOREIGN KEY (assigned_to) REFERENCES team_members(id) ON DELETE SET NULL;
alter table public.leads add constraint leads_contact_id_fkey FOREIGN KEY (contact_id) REFERENCES contacts(id) ON DELETE SET NULL;
alter table public.leads add constraint leads_created_by_fkey FOREIGN KEY (created_by) REFERENCES team_members(id) ON DELETE SET NULL;
alter table public.leads add constraint leads_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE RESTRICT;
alter table public.mensajes add constraint mensajes_contact_id_fkey FOREIGN KEY (contact_id) REFERENCES contacts(id) ON DELETE SET NULL;
alter table public.mensajes add constraint mensajes_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE;
alter table public.pending_signups add constraint pending_signups_decided_by_fkey FOREIGN KEY (decided_by) REFERENCES team_members(id) ON DELETE SET NULL;
alter table public.pending_signups add constraint pending_signups_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE;
alter table public.product_categories add constraint product_categories_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE;
alter table public.products add constraint products_category_id_fkey FOREIGN KEY (category_id) REFERENCES product_categories(id) ON DELETE SET NULL;
alter table public.products add constraint products_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE;
alter table public.projects add constraint projects_assigned_to_fkey FOREIGN KEY (assigned_to) REFERENCES team_members(id) ON DELETE SET NULL;
alter table public.projects add constraint projects_contact_id_fkey FOREIGN KEY (contact_id) REFERENCES contacts(id) ON DELETE SET NULL;
alter table public.projects add constraint projects_created_by_fkey FOREIGN KEY (created_by) REFERENCES team_members(id) ON DELETE SET NULL;
alter table public.projects add constraint projects_lead_id_fkey FOREIGN KEY (lead_id) REFERENCES leads(id) ON DELETE SET NULL;
alter table public.projects add constraint projects_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE RESTRICT;
alter table public.reservations add constraint reservations_contact_id_fkey FOREIGN KEY (contact_id) REFERENCES contacts(id) ON DELETE SET NULL;
alter table public.reservations add constraint reservations_resource_id_fkey FOREIGN KEY (resource_id) REFERENCES resources(id) ON DELETE SET NULL;
alter table public.reservations add constraint reservations_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE;
alter table public.resources add constraint resources_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE;
alter table public.services add constraint services_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE;
alter table public.snippets add constraint snippets_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE;
alter table public.staff_members add constraint staff_members_team_member_id_fkey FOREIGN KEY (team_member_id) REFERENCES team_members(id) ON DELETE SET NULL;
alter table public.staff_members add constraint staff_members_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE;
alter table public.tasks add constraint tasks_assigned_to_fkey FOREIGN KEY (assigned_to) REFERENCES team_members(id) ON DELETE SET NULL;
alter table public.tasks add constraint tasks_completed_by_fkey FOREIGN KEY (completed_by) REFERENCES team_members(id) ON DELETE SET NULL;
alter table public.tasks add constraint tasks_contact_id_fkey FOREIGN KEY (contact_id) REFERENCES contacts(id) ON DELETE SET NULL;
alter table public.tasks add constraint tasks_created_by_fkey FOREIGN KEY (created_by) REFERENCES team_members(id) ON DELETE SET NULL;
alter table public.tasks add constraint tasks_lead_id_fkey FOREIGN KEY (lead_id) REFERENCES leads(id) ON DELETE SET NULL;
alter table public.tasks add constraint tasks_project_id_fkey FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE SET NULL;
alter table public.tasks add constraint tasks_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE RESTRICT;
alter table public.team_members add constraint team_members_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE;
alter table public.tenant_modules add constraint tenant_modules_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE;
alter table public.usage_events add constraint usage_events_agent_run_id_fkey FOREIGN KEY (agent_run_id) REFERENCES agent_runs(id) ON DELETE SET NULL;
alter table public.usage_events add constraint usage_events_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE;

-- Índices
CREATE UNIQUE INDEX idx_blackboard_conversation ON public.agent_blackboard USING btree (workspace_id, contact_phone, waba_phone);
CREATE INDEX idx_agent_configs_workspace ON public.agent_configs USING btree (workspace_id) WHERE (enabled = true);
CREATE INDEX idx_agent_runs_message ON public.agent_runs USING btree (message_id) WHERE (message_id IS NOT NULL);
CREATE INDEX idx_agent_runs_workspace_created ON public.agent_runs USING btree (workspace_id, created_at DESC);
CREATE INDEX idx_agent_runs_workspace_provider ON public.agent_runs USING btree (workspace_id, provider, created_at DESC);
CREATE INDEX idx_appointments_contact ON public.appointments USING btree (contact_id) WHERE ((deleted_at IS NULL) AND (contact_id IS NOT NULL));
CREATE INDEX idx_appointments_staff_start ON public.appointments USING btree (staff_member_id, start_at) WHERE ((deleted_at IS NULL) AND (staff_member_id IS NOT NULL));
CREATE INDEX idx_appointments_status ON public.appointments USING btree (workspace_id, status, start_at) WHERE (deleted_at IS NULL);
CREATE INDEX idx_appointments_workspace_start ON public.appointments USING btree (workspace_id, start_at) WHERE (deleted_at IS NULL);
CREATE UNIQUE INDEX idx_availability_event_day ON public.availability USING btree (event_type_id, day_of_week);
CREATE INDEX contacts_workspace_module_idx ON public.contacts USING btree (workspace_id, module_key) WHERE (deleted_at IS NULL);
CREATE INDEX idx_contacts_created_by ON public.contacts USING btree (created_by) WHERE (deleted_at IS NULL);
CREATE INDEX idx_contacts_workspace ON public.contacts USING btree (workspace_id) WHERE (deleted_at IS NULL);
CREATE INDEX conversation_states_workspace_idx ON public.conversation_states USING btree (workspace_id);
CREATE UNIQUE INDEX idx_event_types_workspace_slug ON public.event_types USING btree (workspace_id, slug);
CREATE INDEX idx_integrations_workspace ON public.integrations USING btree (workspace_id);
CREATE INDEX idx_integrations_ws_module ON public.integrations USING btree (workspace_id, module_key);
CREATE INDEX idx_landing_chat_logs_ip ON public.landing_chat_logs USING btree (ip, created_at);
CREATE INDEX idx_landing_chat_logs_pii ON public.landing_chat_logs USING btree (created_at) WHERE (pii_detected IS NOT NULL);
CREATE INDEX idx_landing_chat_logs_session ON public.landing_chat_logs USING btree (session_id, created_at);
CREATE INDEX idx_leads_assigned_to ON public.leads USING btree (assigned_to) WHERE (deleted_at IS NULL);
CREATE INDEX idx_leads_contact ON public.leads USING btree (contact_id) WHERE (deleted_at IS NULL);
CREATE INDEX idx_leads_created_by ON public.leads USING btree (created_by) WHERE (deleted_at IS NULL);
CREATE INDEX idx_leads_stage ON public.leads USING btree (workspace_id, stage) WHERE (deleted_at IS NULL);
CREATE INDEX idx_leads_workspace ON public.leads USING btree (workspace_id) WHERE (deleted_at IS NULL);
CREATE INDEX idx_mensajes_channel ON public.mensajes USING btree (workspace_id, channel, created_at DESC);
CREATE INDEX idx_mensajes_contact_id ON public.mensajes USING btree (contact_id) WHERE (contact_id IS NOT NULL);
CREATE INDEX idx_mensajes_deleted_at ON public.mensajes USING btree (workspace_id, deleted_at) WHERE (deleted_at IS NULL);
CREATE INDEX idx_mensajes_workspace_contact_phone ON public.mensajes USING btree (workspace_id, contact_phone, sent_at DESC);
CREATE INDEX idx_mensajes_workspace_waba_phone ON public.mensajes USING btree (workspace_id, waba_phone, sent_at DESC);
CREATE INDEX idx_mensajes_ycloud_id ON public.mensajes USING btree (ycloud_id) WHERE (ycloud_id IS NOT NULL);
CREATE INDEX pending_signups_workspace_status_idx ON public.pending_signups USING btree (workspace_id, status);
CREATE UNIQUE INDEX pending_signups_workspace_uid_idx ON public.pending_signups USING btree (workspace_id, firebase_uid);
CREATE INDEX idx_product_categories_workspace ON public.product_categories USING btree (workspace_id) WHERE (deleted_at IS NULL);
CREATE INDEX idx_products_category ON public.products USING btree (category_id) WHERE (deleted_at IS NULL);
CREATE INDEX idx_products_sku ON public.products USING btree (workspace_id, sku) WHERE ((deleted_at IS NULL) AND (sku IS NOT NULL));
CREATE INDEX idx_products_workspace ON public.products USING btree (workspace_id) WHERE (deleted_at IS NULL);
CREATE INDEX idx_projects_assigned_to ON public.projects USING btree (assigned_to) WHERE (deleted_at IS NULL);
CREATE INDEX idx_projects_contact ON public.projects USING btree (contact_id) WHERE (deleted_at IS NULL);
CREATE INDEX idx_projects_created_by ON public.projects USING btree (created_by) WHERE (deleted_at IS NULL);
CREATE INDEX idx_projects_lead ON public.projects USING btree (lead_id) WHERE (deleted_at IS NULL);
CREATE INDEX idx_projects_rubro_data ON public.projects USING gin (rubro_data);
CREATE INDEX idx_projects_share_token ON public.projects USING btree (share_token) WHERE (share_token IS NOT NULL);
CREATE INDEX idx_projects_workspace ON public.projects USING btree (workspace_id) WHERE (deleted_at IS NULL);
CREATE INDEX reservations_resource_idx ON public.reservations USING btree (resource_id) WHERE (deleted_at IS NULL);
CREATE INDEX reservations_start_at_idx ON public.reservations USING btree (start_at) WHERE (deleted_at IS NULL);
CREATE INDEX reservations_workspace_idx ON public.reservations USING btree (workspace_id) WHERE (deleted_at IS NULL);
CREATE INDEX resources_workspace_idx ON public.resources USING btree (workspace_id) WHERE (deleted_at IS NULL);
CREATE INDEX idx_services_workspace_active ON public.services USING btree (workspace_id, display_order) WHERE ((deleted_at IS NULL) AND (active = true));
CREATE INDEX snippets_workspace_idx ON public.snippets USING btree (workspace_id) WHERE (deleted_at IS NULL);
CREATE UNIQUE INDEX snippets_workspace_shortcut_unique ON public.snippets USING btree (workspace_id, shortcut) WHERE (deleted_at IS NULL);
CREATE INDEX idx_staff_members_workspace_active ON public.staff_members USING btree (workspace_id, display_order) WHERE ((deleted_at IS NULL) AND (active = true));
CREATE INDEX idx_tasks_assigned ON public.tasks USING btree (assigned_to) WHERE (deleted_at IS NULL);
CREATE INDEX idx_tasks_completed_by ON public.tasks USING btree (completed_by) WHERE (deleted_at IS NULL);
CREATE INDEX idx_tasks_contact_id ON public.tasks USING btree (contact_id) WHERE (deleted_at IS NULL);
CREATE INDEX idx_tasks_created_by ON public.tasks USING btree (created_by) WHERE (deleted_at IS NULL);
CREATE INDEX idx_tasks_lead ON public.tasks USING btree (lead_id) WHERE (deleted_at IS NULL);
CREATE INDEX idx_tasks_project ON public.tasks USING btree (project_id) WHERE (deleted_at IS NULL);
CREATE INDEX idx_tasks_workspace ON public.tasks USING btree (workspace_id) WHERE (deleted_at IS NULL);
CREATE INDEX idx_team_members_firebase_uid ON public.team_members USING btree (firebase_uid) WHERE ((firebase_uid IS NOT NULL) AND (deleted_at IS NULL));
CREATE INDEX idx_team_members_workspace_active ON public.team_members USING btree (workspace_id) WHERE (deleted_at IS NULL);
CREATE INDEX idx_tenant_modules_workspace_enabled ON public.tenant_modules USING btree (workspace_id) WHERE (enabled = true);
CREATE INDEX idx_usage_events_workspace_created ON public.usage_events USING btree (workspace_id, created_at DESC);
CREATE INDEX idx_usage_events_workspace_type_created ON public.usage_events USING btree (workspace_id, event_type, created_at DESC);
CREATE INDEX idx_workspaces_kapso_customer ON public.workspaces USING btree (kapso_customer_id) WHERE (kapso_customer_id IS NOT NULL);

-- Triggers
CREATE TRIGGER update_agent_blackboard_updated_at BEFORE UPDATE ON public.agent_blackboard FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER trg_agent_configs_touch BEFORE UPDATE ON public.agent_configs FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE TRIGGER tr_ai_settings_updated_at BEFORE UPDATE ON public.ai_settings FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE TRIGGER tr_ai_wa_state_updated_at BEFORE UPDATE ON public.ai_whatsapp_conversation_state FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE TRIGGER trg_appointments_touch BEFORE UPDATE ON public.appointments FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE TRIGGER update_availability_updated_at BEFORE UPDATE ON public.availability FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER trg_contacts_updated_at BEFORE UPDATE ON public.contacts FOR EACH ROW EXECUTE FUNCTION update_updated_at();
CREATE TRIGGER conversation_states_touch BEFORE UPDATE ON public.conversation_states FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE TRIGGER update_event_types_updated_at BEFORE UPDATE ON public.event_types FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER tr_integrations_updated_at BEFORE UPDATE ON public.integrations FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE TRIGGER trg_leads_updated_at BEFORE UPDATE ON public.leads FOR EACH ROW EXECUTE FUNCTION update_updated_at();
CREATE TRIGGER tr_mensajes_updated_at BEFORE UPDATE ON public.mensajes FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE TRIGGER trg_projects_updated_at BEFORE UPDATE ON public.projects FOR EACH ROW EXECUTE FUNCTION update_updated_at();
CREATE TRIGGER reservations_touch_updated_at BEFORE UPDATE ON public.reservations FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE TRIGGER resources_touch_updated_at BEFORE UPDATE ON public.resources FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE TRIGGER trg_services_touch BEFORE UPDATE ON public.services FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE TRIGGER snippets_updated_at_trigger BEFORE UPDATE ON public.snippets FOR EACH ROW EXECUTE FUNCTION set_snippets_updated_at();
CREATE TRIGGER trg_staff_members_touch BEFORE UPDATE ON public.staff_members FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE TRIGGER trg_tasks_updated_at BEFORE UPDATE ON public.tasks FOR EACH ROW EXECUTE FUNCTION update_updated_at();
CREATE TRIGGER team_members_touch BEFORE UPDATE ON public.team_members FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE TRIGGER trg_tenant_modules_touch BEFORE UPDATE ON public.tenant_modules FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE TRIGGER trg_workspaces_updated_at BEFORE UPDATE ON public.workspaces FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- Event triggers
drop event trigger if exists ensure_rls;
create event trigger ensure_rls on ddl_command_end when tag in ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO') execute function public.rls_auto_enable();

-- Seguridad por filas (RLS)
alter table public.agent_blackboard enable row level security;
alter table public.agent_configs enable row level security;
alter table public.agent_runs enable row level security;
alter table public.ai_settings enable row level security;
alter table public.ai_whatsapp_conversation_state enable row level security;
alter table public.appointments enable row level security;
alter table public.availability enable row level security;
alter table public.contacts enable row level security;
alter table public.conversation_states enable row level security;
alter table public.event_types enable row level security;
alter table public.integrations enable row level security;
alter table public.landing_chat_logs enable row level security;
alter table public.leads enable row level security;
alter table public.mensajes enable row level security;
alter table public.pending_signups enable row level security;
alter table public.product_categories enable row level security;
alter table public.products enable row level security;
alter table public.projects enable row level security;
alter table public.reservations enable row level security;
alter table public.resources enable row level security;
alter table public.services enable row level security;
alter table public.snippets enable row level security;
alter table public.staff_members enable row level security;
alter table public.tasks enable row level security;
alter table public.team_members enable row level security;
alter table public.tenant_modules enable row level security;
alter table public.usage_events enable row level security;
alter table public.workspaces enable row level security;
create policy "Users can insert blackboard of their workspace" on public.agent_blackboard for insert to authenticated with check ((workspace_id = current_user_workspace_id()));
create policy "Users can update blackboard of their workspace" on public.agent_blackboard for update to authenticated using ((workspace_id = current_user_workspace_id())) with check ((workspace_id = current_user_workspace_id()));
create policy "Users can view blackboard of their workspace" on public.agent_blackboard for select to authenticated using ((workspace_id = current_user_workspace_id()));
create policy "workspace isolation" on public.agent_configs for all to public using ((workspace_id = current_user_workspace_id())) with check ((workspace_id = current_user_workspace_id()));
create policy "workspace isolation" on public.agent_runs for all to public using ((workspace_id = current_user_workspace_id())) with check ((workspace_id = current_user_workspace_id()));
create policy "workspace isolation" on public.ai_settings for all to public using ((workspace_id = current_user_workspace_id())) with check ((workspace_id = current_user_workspace_id()));
create policy "workspace isolation" on public.ai_whatsapp_conversation_state for all to public using ((workspace_id = current_user_workspace_id())) with check ((workspace_id = current_user_workspace_id()));
create policy "workspace isolation" on public.appointments for all to public using ((workspace_id = current_user_workspace_id())) with check ((workspace_id = current_user_workspace_id()));
create policy "Public can view availability slots" on public.availability for select to anon using ((EXISTS ( SELECT 1
   FROM event_types
  WHERE ((event_types.id = availability.event_type_id) AND (event_types.active = true)))));
create policy "Users can manage availability of their workspace" on public.availability for all to authenticated using ((workspace_id = current_user_workspace_id())) with check ((workspace_id = current_user_workspace_id()));
create policy "workspace isolation" on public.contacts for all to public using ((workspace_id = current_user_workspace_id())) with check ((workspace_id = current_user_workspace_id()));
create policy conversation_states_ws_isolation on public.conversation_states for all to public using ((workspace_id = current_user_workspace_id()));
create policy "Public can view active event_types" on public.event_types for select to anon using ((active = true));
create policy "Users can manage event_types of their workspace" on public.event_types for all to authenticated using ((workspace_id = current_user_workspace_id())) with check ((workspace_id = current_user_workspace_id()));
create policy "workspace isolation" on public.integrations for all to public using ((workspace_id = current_user_workspace_id())) with check ((workspace_id = current_user_workspace_id()));
create policy "workspace isolation" on public.leads for all to public using ((workspace_id = current_user_workspace_id())) with check ((workspace_id = current_user_workspace_id()));
create policy "workspace isolation" on public.mensajes for all to public using ((workspace_id = current_user_workspace_id())) with check ((workspace_id = current_user_workspace_id()));
create policy product_categories_workspace_isolation on public.product_categories for all to public using ((workspace_id IN ( SELECT team_members.workspace_id
   FROM team_members
  WHERE (team_members.firebase_uid = (auth.jwt() ->> 'sub'::text)))));
create policy products_workspace_isolation on public.products for all to public using ((workspace_id IN ( SELECT team_members.workspace_id
   FROM team_members
  WHERE (team_members.firebase_uid = (auth.jwt() ->> 'sub'::text)))));
create policy "workspace isolation" on public.projects for all to public using ((workspace_id = current_user_workspace_id())) with check ((workspace_id = current_user_workspace_id()));
create policy reservations_ws_isolation on public.reservations for all to public using ((workspace_id = current_user_workspace_id()));
create policy resources_ws_isolation on public.resources for all to public using ((workspace_id = current_user_workspace_id()));
create policy "workspace isolation" on public.services for all to public using ((workspace_id = current_user_workspace_id())) with check ((workspace_id = current_user_workspace_id()));
create policy "workspace isolation" on public.snippets for all to public using ((workspace_id = current_user_workspace_id())) with check ((workspace_id = current_user_workspace_id()));
create policy "workspace isolation" on public.staff_members for all to public using ((workspace_id = current_user_workspace_id())) with check ((workspace_id = current_user_workspace_id()));
create policy "workspace isolation" on public.tasks for all to public using ((workspace_id = current_user_workspace_id())) with check ((workspace_id = current_user_workspace_id()));
create policy "workspace isolation" on public.team_members for all to public using ((workspace_id = current_user_workspace_id())) with check ((workspace_id = current_user_workspace_id()));
create policy "workspace isolation" on public.tenant_modules for all to public using ((workspace_id = current_user_workspace_id())) with check ((workspace_id = current_user_workspace_id()));
create policy "workspace isolation" on public.usage_events for all to public using ((workspace_id = current_user_workspace_id())) with check ((workspace_id = current_user_workspace_id()));
create policy "workspace isolation" on public.workspaces for all to public using ((id = current_user_workspace_id())) with check ((id = current_user_workspace_id()));

