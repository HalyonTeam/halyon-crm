-- 0014 · Un mensaje del proveedor se guarda una sola vez
-- Los webhooks (Kapso, Meta) y la casilla de mail pueden mandar el mismo
-- mensaje dos veces, a veces al mismo tiempo. La API ya revisa antes de
-- guardar; este índice lo garantiza en la base (el segundo insert falla con
-- 23505 y la API lo ignora).
-- En producción hay un mail de julio guardado dos veces (antes de esta obra):
-- no se borra acá; el índice cubre lo que entra de ahora en adelante.

create unique index if not exists mensajes_externo_unico
  on public.mensajes (workspace_id, channel, external_id)
  where external_id is not null and created_at >= '2026-09-20';
