-- 0003 · Compatibilidad TEMPORAL con la API vieja de producción.
-- La API anterior (la que corría antes de este repositorio) sigue guardando los mails
-- de info@ en `mensajes.ycloud_id`. Esa API marca los mails como leídos en la
-- casilla antes de guardarlos: sin esta columna, los mails nuevos quedarían
-- leídos pero fuera del CRM. Se mantiene sincronizada con `external_id`.
-- BORRAR en la etapa 4, cuando la API nueva reemplace a la vieja.
alter table public.mensajes add column if not exists ycloud_id text;
update public.mensajes set ycloud_id = external_id where ycloud_id is null and external_id is not null;

create or replace function public.sync_ycloud_id_compat()
returns trigger
language plpgsql
set search_path to 'pg_catalog', 'public'
as $$
begin
  new.external_id := coalesce(new.external_id, new.ycloud_id);
  new.ycloud_id := coalesce(new.ycloud_id, new.external_id);
  return new;
end;
$$;

drop trigger if exists mensajes_sync_ycloud_id_compat on public.mensajes;
create trigger mensajes_sync_ycloud_id_compat
before insert or update on public.mensajes
for each row execute function public.sync_ycloud_id_compat();

comment on column public.mensajes.ycloud_id is
  'TEMPORAL (etapa 4 la borra): copia de external_id para la API vieja de producción.';
