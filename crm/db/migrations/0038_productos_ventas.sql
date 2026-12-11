-- 0038 · Productos dentro de Ventas (Bloque 11 de la etapa 4, V1).
-- La pantalla vieja de Productos (Nexo) se reusa: catálogo con nombre,
-- precio, foto, descripción y stock opcional, y se puede mandar un producto
-- desde el chat como link (página pública) o tarjeta (foto + texto).
--  - precio / moneda: en pesos (o dólares). price_usd queda por compatibilidad.
--  - image_path: la foto subida al bucket privado "medios" (link firmado);
--    image_url sigue sirviendo para una foto por link.
--  - share_token: la dirección pública del producto (/producto/<token>).
alter table public.products add column if not exists precio numeric(14,2);
alter table public.products add column if not exists moneda text not null default 'ARS' check (moneda in ('ARS', 'USD'));
alter table public.products add column if not exists image_path text;
alter table public.products add column if not exists share_token text not null default md5(gen_random_uuid()::text || clock_timestamp()::text);
create unique index if not exists products_share_token_idx on public.products (share_token);
comment on column public.products.precio is 'Precio en la moneda de `moneda`. null = a consultar.';
comment on column public.products.share_token is 'Dirección pública del producto: /producto/<token>. Se manda desde el chat.';
-- Lo viejo en dólares pasa a precio + moneda USD
update public.products set precio = price_usd, moneda = 'USD' where precio is null and price_usd > 0;
