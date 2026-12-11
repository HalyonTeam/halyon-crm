-- 12/10 (CV-190): variantes del producto, para tiendas. Una remera en talle
-- S, M y L, o un perfume de 50 y de 100 ml: cada variante con su precio (o el
-- del producto), su stock y su código. Se eligen en el POS, la tienda, el
-- pedido y el agente, y el stock se descuenta por variante. Conviven con las
-- opciones (lo que se agrega): una variante es "cuál de estos llevás".
-- Se puede correr más de una vez.

alter table public.products add column if not exists variantes_titulo text check (variantes_titulo is null or char_length(variantes_titulo) <= 40);
comment on column public.products.variantes_titulo is 'Cómo se llaman sus variantes: "Talle", "Tamaño" (CV-190, 0090).';

create table if not exists public.product_variantes (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  nombre text not null check (char_length(nombre) between 1 and 60),
  -- null: el precio del producto
  precio numeric(14, 2) check (precio is null or precio >= 0),
  -- null: no lleva stock
  stock integer,
  sku text check (sku is null or char_length(sku) <= 60),
  orden smallint not null default 0,
  activa boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
comment on table public.product_variantes is 'Variantes de un producto con su precio, stock y código (CV-190, 0090).';
create index if not exists product_variantes_producto_idx on public.product_variantes (product_id, orden) where deleted_at is null;
create index if not exists product_variantes_ws_idx on public.product_variantes (workspace_id) where deleted_at is null;
create unique index if not exists product_variantes_sku_idx on public.product_variantes (workspace_id, sku) where sku is not null and deleted_at is null;

alter table public.product_variantes enable row level security;
revoke all on public.product_variantes from anon, authenticated;

alter table public.pedido_items add column if not exists variante_id uuid references public.product_variantes(id) on delete set null;
comment on column public.pedido_items.variante_id is 'La variante elegida (talle, tamaño); su nombre ya va en el del renglón (CV-190, 0090).';
create index if not exists pedido_items_variante_idx on public.pedido_items (variante_id) where variante_id is not null;

-- El stock sigue al pedido: los renglones con variante mueven el de su
-- variante; los demás, el del producto (como antes).
create or replace function public.pedidos_mover_stock(p_pedido uuid, p_signo integer)
returns void
language sql
security definer
set search_path = public
as $$
  update public.products pr
     set stock = pr.stock + p_signo * x.cantidad
    from (
      select i.product_id, sum(i.cantidad)::integer as cantidad
        from public.pedido_items i
       where i.pedido_id = p_pedido and i.product_id is not null and i.variante_id is null
       group by i.product_id
    ) x
   where pr.id = x.product_id
     and pr.stock is not null
     and pr.workspace_id = (select workspace_id from public.pedidos where id = p_pedido);
  update public.product_variantes v
     set stock = v.stock + p_signo * x.cantidad, updated_at = now()
    from (
      select i.variante_id, sum(i.cantidad)::integer as cantidad
        from public.pedido_items i
       where i.pedido_id = p_pedido and i.variante_id is not null
       group by i.variante_id
    ) x
   where v.id = x.variante_id
     and v.stock is not null
     and v.workspace_id = (select workspace_id from public.pedidos where id = p_pedido);
$$;
revoke all on function public.pedidos_mover_stock(uuid, integer) from public, anon, authenticated;
grant execute on function public.pedidos_mover_stock(uuid, integer) to service_role;
