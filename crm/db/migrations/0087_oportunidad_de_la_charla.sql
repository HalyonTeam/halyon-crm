-- 12/10 (CV-175, un solo embudo): la oportunidad sabe de qué charla vino, para
-- el botón "Ver chat" de la tarjeta y para no crear otra si la charla ya tiene
-- una abierta. Sale el tablero de charlas (conversaciones.etapa queda sin uso).
-- Se puede correr más de una vez.
alter table public.leads add column if not exists conversacion_id uuid references public.conversaciones(id) on delete set null;
comment on column public.leads.conversacion_id is 'La charla de donde vino la consulta (CV-175, 0087). Null si se cargó a mano.';
create index if not exists leads_conversacion_idx on public.leads (workspace_id, conversacion_id) where conversacion_id is not null and deleted_at is null;
