-- 0002 · Fuera Evolution y YCloud: WhatsApp va solo por Kapso.
-- Backup previo: (copia local del 24/09/2026) (mensajes,
-- integrations y ai_settings completos).

-- Mensajes de WhatsApp que no son de Kapso (Evolution 'evo:*' y el número de
-- YCloud): eran pruebas de mayo y junio de 2026.
delete from public.mensajes
where channel = 'whatsapp' and waba_phone not like 'kapso:%';

-- Integraciones de proveedores que ya no existen.
delete from public.integrations where provider in ('whatsapp-evolution', 'ycloud');

-- Respuesta automática: solo quedan las cuentas de Kapso.
update public.ai_settings
set auto_reply_per_waba = coalesce(
  (select jsonb_object_agg(k, v) from jsonb_each(auto_reply_per_waba) as e(k, v) where k like 'kapso:%'),
  '{}'::jsonb
);

-- El ID del proveedor deja de llamarse como YCloud.
alter table public.mensajes rename column ycloud_id to external_id;
alter table public.mensajes drop column if exists wa_id;
comment on table public.mensajes is
  'Mensajes de WhatsApp (Kapso), Instagram y mail, entrantes y salientes.';
comment on column public.mensajes.external_id is
  'ID del mensaje en el proveedor (wamid de WhatsApp, Message-ID del mail, mid de Instagram). Evita duplicados.';

-- Tablas de una idea vieja de "multiagente" que nunca se usó (vacías).
drop table if exists public.agent_blackboard;
drop table if exists public.agent_configs;
