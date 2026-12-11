-- 0044 · Campana: cada aviso guarda de quién es lo avisado (arreglo AU-05, Bloque 15 bis).
--
-- Un aviso "para todo el equipo" (para = null) puede ser de algo que tiene
-- responsable: una charla asignada, una oportunidad, una tarea. Antes eso no
-- se guardaba y la campana le mostraba a un vendedor que ve "solo lo suyo"
-- los avisos de las charlas de otra persona. El aviso al celular y el mail ya
-- lo respetaban; ahora la campana también.
-- Se puede correr más de una vez.

alter table public.notificaciones add column if not exists responsable uuid;

comment on column public.notificaciones.responsable is 'De quién es lo avisado (team_members.id): la charla asignada, la oportunidad o la tarea. null = de nadie en particular. Quien ve solo lo suyo no ve los avisos de otra persona.';
