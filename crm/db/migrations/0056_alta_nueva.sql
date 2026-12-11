-- 0056 · Alta nueva en pasos (CV-68, decisión de Maxi del 03/10/2026).
--
-- El alta arranca por la cuenta (el mail o Google) y después pide, en pasos,
-- los datos de la persona y del negocio. Por eso el registro pendiente se
-- guarda con el mail solo al principio (nombre, negocio y rubro llegan
-- después) y suma las respuestas de "Cómo trabajás" y "Dónde estás".
--
-- Se puede correr más de una vez. La API anterior sigue andando: siempre
-- mandaba nombre, negocio y rubro.

alter table public.registros alter column nombre drop not null;
alter table public.registros alter column negocio drop not null;
alter table public.registros alter column plantilla drop not null;
alter table public.registros add column if not exists respuestas jsonb not null default '{}'::jsonb;
comment on column public.registros.respuestas is 'CV-68: lo que contestó en el alta (equipo, canales, objetivo, país, ciudad). Lo mismo queda en workspaces.config.registro.';
