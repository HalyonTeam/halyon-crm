-- 10/10 (Maxi): cada servicio (o clase) puede tener una foto, que se ve en la página
-- pública ("Lo más pedido"). El archivo va en el bucket privado "medios", en
-- <empresa>/servicios/<servicio>/, y se muestra con links firmados.
alter table public.services add column if not exists foto_path text;
