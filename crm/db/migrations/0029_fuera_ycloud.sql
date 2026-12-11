-- 0029 · Fuera la compatibilidad con la API anterior (y con YCloud).
-- La API anterior se apagó el 2026-09-28 y la
-- lectura del mail info@ pasó a la API nueva, que guarda todo en external_id.
-- YCloud (el proveedor de WhatsApp de esa época) ya no se usa en ningún lado.
-- Esto deshace la 0003: el trigger que copiaba ycloud_id ↔ external_id, su
-- función y la columna. Con esto aplicado la API vieja ya no puede volver a
-- guardar mails: si alguna vez hubiera que prenderla, primero hay que revertir esto.
drop trigger if exists mensajes_sync_ycloud_id_compat on public.mensajes;
drop function if exists public.sync_ycloud_id_compat();
alter table public.mensajes drop column if exists ycloud_id;
