-- 0098 · Teléfono y mail "dichos en el chat" (auditoría de seguridad del 14/10).
--
-- Por Instagram o Facebook, el agente le pide al cliente su WhatsApp (para el
-- recordatorio) y lo guarda en la ficha. Pero ese número no está comprobado:
-- cualquiera podía decir el WhatsApp de otra persona y, como el teléfono se
-- usa para reconocer a quien escribe, la charla y los turnos de esa persona
-- quedaban pegados a la ficha de quien lo dijo (y podía verlos o cancelarlos).
-- Ahora queda marcado: sirve para mandarle el recordatorio, pero nunca para
-- reconocer a nadie. Si alguien del equipo lo corrige a mano, deja de estar
-- marcado. Lo mismo con el mail.
--
-- Se puede correr más de una vez.

alter table public.contacts add column if not exists telefono_dicho boolean not null default false;
alter table public.contacts add column if not exists email_dicho boolean not null default false;
comment on column public.contacts.telefono_dicho is '14/10: el teléfono lo dijo el cliente en un chat (Instagram/Facebook) y no está comprobado; no se usa para reconocer a quien escribe.';
comment on column public.contacts.email_dicho is '14/10: el mail lo dijo el cliente en un chat y no está comprobado; no se usa para unir mails entrantes ni consultas.';
