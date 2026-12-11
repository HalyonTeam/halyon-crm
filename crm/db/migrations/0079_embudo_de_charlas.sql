-- 11/10 (Maxi, CV-129): el embudo también con las charlas de WhatsApp,
-- Instagram y Facebook. Cada charla puede estar en una etapa (las mismas del
-- embudo de oportunidades o unas propias, se elige en Configurar embudo).
-- Sin etapa = la primera. Las etapas viven en workspaces.config.embudo_charlas.
alter table public.conversaciones add column if not exists etapa text check (etapa is null or etapa ~ '^[a-z0-9_-]{1,40}$');
alter table public.conversaciones add column if not exists etapa_at timestamptz;
comment on column public.conversaciones.etapa is 'Etapa de la charla en el embudo de charlas (CV-129, 0079). null = la primera.';
create index if not exists conversaciones_etapa_idx on public.conversaciones (workspace_id, etapa) where estado = 'abierta';
