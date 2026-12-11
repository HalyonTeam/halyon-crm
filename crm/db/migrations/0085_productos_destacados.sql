-- 12/10 (CV-200, la tienda nueva): los productos que el negocio quiere mostrar
-- primero en su tienda ("Destacados", arriba de todo). Se marcan en Productos.
-- Se puede correr más de una vez.
alter table public.products add column if not exists destacado boolean not null default false;
comment on column public.products.destacado is 'Se muestra en "Destacados", arriba de la tienda web (CV-200, 0085).';
