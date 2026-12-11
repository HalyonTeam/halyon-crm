-- 12/10 (CV-170, etapa 4): los extras de Pedidos.
-- 1) El stock: al confirmar un pedido se descuenta de cada producto que lleva
--    stock, y al cancelarlo vuelve. stock_descontado evita hacerlo dos veces.
-- 2) Las opciones del producto (tamaño, gustos, agregados con precio):
--    products.opciones = [{ nombre, tipo: 'una'|'varias', obligatoria, max?,
--    opciones: [{ nombre, precio }] }] y lo elegido en cada renglón,
--    pedido_items.opciones = [{ grupo, opcion, precio }].
-- 3) La zona de envío elegida (las zonas con su costo van en config.pedidos).
alter table public.pedidos add column if not exists stock_descontado boolean not null default false;
alter table public.pedidos add column if not exists zona_envio text check (zona_envio is null or char_length(zona_envio) <= 80);
alter table public.products add column if not exists opciones jsonb not null default '[]'::jsonb;
alter table public.pedido_items add column if not exists opciones jsonb not null default '[]'::jsonb;
comment on column public.products.opciones is 'Opciones para elegir al pedirlo (tamaño, gustos, agregados con precio): [{ nombre, tipo, obligatoria, max, opciones: [{ nombre, precio }] }] (CV-170, 0083).';
comment on column public.pedido_items.opciones is 'Lo elegido de las opciones del producto: [{ grupo, opcion, precio }] (CV-170, 0083).';

-- Mueve el stock de los productos de un pedido: signo -1 descuenta, +1 devuelve.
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
       where i.pedido_id = p_pedido and i.product_id is not null
       group by i.product_id
    ) x
   where pr.id = x.product_id
     and pr.stock is not null
     and pr.workspace_id = (select workspace_id from public.pedidos where id = p_pedido);
$$;
revoke all on function public.pedidos_mover_stock(uuid, integer) from public, anon, authenticated;
grant execute on function public.pedidos_mover_stock(uuid, integer) to service_role;
