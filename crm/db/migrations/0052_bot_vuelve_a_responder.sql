-- 0052 · "Que vuelva a responder ya" (CV-09 y CV-20, 30/09).
--
-- Cuando alguien del equipo responde en una charla, el bot se queda callado
-- 30 minutos ahí (regla `respondio_una_persona` de services/bot.js). Desde
-- Chats ahora se puede levantar ese silencio: "Que vuelva a responder ya"
-- guarda la hora en `bot_reanudado_at`, y la regla de los 30 minutos ignora
-- las respuestas del equipo anteriores a esa marca (las nuevas vuelven a
-- callarlo, como siempre).
--
-- Se puede correr más de una vez. La API anterior no usa esta columna, y la
-- nueva lee la charla con `select *`: si la columna todavía no está, el bot
-- sigue andando como antes (solo falla el botón).

alter table public.conversaciones add column if not exists bot_reanudado_at timestamptz;
comment on column public.conversaciones.bot_reanudado_at is 'Última vez que alguien tocó "Que vuelva a responder ya": las respuestas del equipo anteriores no callan al bot (CV-09).';
