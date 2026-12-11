-- 0023 · Agenda del CRM en el calendario del celular, sin Google (P6).
-- Cada persona puede sacar un link privado (.ics) para suscribirse desde el
-- calendario del iPhone, Outlook o Google. El token es el secreto del link:
-- se puede cortar o cambiar cuando quiera.
alter table public.team_members add column if not exists calendario_token text;
create unique index if not exists team_members_calendario_token_idx on public.team_members (calendario_token) where calendario_token is not null;
