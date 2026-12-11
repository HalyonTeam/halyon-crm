-- 0099 · Los avisos de turnos llevan el profesional (auditoría de seguridad del 14/10).
--
-- Con "solo lo suyo", un profesional ve en la agenda sus turnos y los sin
-- asignar, nunca los de un compañero. Pero los avisos de turnos (reserva por la
-- página, cancelación, el agente, un recordatorio que falló) no decían de qué
-- profesional eran, así que le llegaban a todos: con el nombre del cliente, el
-- servicio y el horario. Ahora el aviso guarda la ficha del profesional y la
-- campana y el celular aplican la misma regla que la agenda.
--
-- Se puede correr más de una vez.

alter table public.notificaciones add column if not exists staff_member_id uuid references public.staff_members(id) on delete set null;
comment on column public.notificaciones.staff_member_id is '14/10: el profesional del turno avisado (con "solo lo suyo", solo le llega a él y a quien no atiende).';
