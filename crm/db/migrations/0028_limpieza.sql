-- 0028 · Limpieza y orden de la base (pasada de seguridad y eficiencia del 2026-09-28).
--
-- 1. Tablas de Nexo que el CRM nuevo no usa. Sus datos ya se pasaron a las
--    tablas nuevas en migraciones anteriores (0006: estados del bot a
--    conversaciones; 0011: tipos de turno a servicios) y quedan en los backups:
--      - ai_whatsapp_conversation_state, conversation_states: estados del bot viejo
--      - event_types, availability: turnos del sistema anterior (Cal.diy)
--      - landing_chat_logs: charlas del chat viejo de la landing (datos personales
--        que ya no hace falta guardar; el chat se sacó el 2026-09-26)
--    migrate.mjs prod hace un backup completo antes de aplicar esto.
-- 2. Índices repetidos (aviso de Supabase "duplicate_index").
-- 3. Índices para las relaciones sin índice (aviso "unindexed_foreign_keys"):
--    borrar un contacto, una oportunidad o una persona del equipo tiene que
--    revisar estas columnas; sin índice recorre la tabla entera.
-- 4. Nadie de afuera puede ejecutar la función del trigger que prende RLS.

-- ── 1. Tablas viejas ────────────────────────────────────────────────────────
drop table if exists public.availability;
drop table if exists public.event_types;
drop table if exists public.conversation_states;
drop table if exists public.ai_whatsapp_conversation_state;
drop table if exists public.landing_chat_logs;

-- ── 2. Índices repetidos ────────────────────────────────────────────────────
drop index if exists public.appointments_ws_inicio;   -- igual a idx_appointments_workspace_start
drop index if exists public.leads_etapa_idx;          -- igual a idx_leads_stage

-- ── 3. Relaciones sin índice ────────────────────────────────────────────────
create index if not exists actividad_autor_idx on public.actividad (autor_id);
create index if not exists actividad_contact_idx on public.actividad (contact_id);
create index if not exists actividad_lead_idx on public.actividad (lead_id);
create index if not exists appointments_agent_run_idx on public.appointments (created_by_agent_run_id);
create index if not exists appointments_created_by_idx on public.appointments (created_by);
create index if not exists appointments_service_idx on public.appointments (service_id);
create index if not exists conversaciones_asignada_idx on public.conversaciones (asignada_a);
create index if not exists conversaciones_contact_idx on public.conversaciones (contact_id);
create index if not exists notas_autor_idx on public.notas (autor_id);
create index if not exists notas_contact_idx on public.notas (contact_id);
create index if not exists notas_lead_fk_idx on public.notas (lead_id);
create index if not exists notificaciones_para_idx on public.notificaciones (para);
create index if not exists pending_signups_decided_by_idx on public.pending_signups (decided_by);
create index if not exists reservations_contact_idx on public.reservations (contact_id);
create index if not exists reuniones_contact_idx on public.reuniones (contact_id);
create index if not exists reuniones_creada_por_idx on public.reuniones (creada_por);
create index if not exists reuniones_lead_idx on public.reuniones (lead_id);
create index if not exists staff_members_team_member_idx on public.staff_members (team_member_id);
create index if not exists trabajos_workspace_idx on public.trabajos (workspace_id);
create index if not exists usage_events_agent_run_idx on public.usage_events (agent_run_id);

-- ── 4. Permisos ─────────────────────────────────────────────────────────────
-- Es una función de trigger de eventos: Postgres no deja llamarla directo,
-- pero no tiene por qué figurar como ejecutable por anon o authenticated.
revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
