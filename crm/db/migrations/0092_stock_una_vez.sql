-- 12/10 (repaso de Pedidos): el stock de un pedido se mueve una sola vez.
-- Antes la marca stock_descontado se leía en la API y se escribía después de
-- mover el stock: dos cambios de estado al mismo tiempo (la cocina y el
-- tablero, o "Cobrar" y "Entregado") descontaban dos veces. Ahora la base
-- cambia la marca y mueve el stock en el mismo paso: si la marca ya estaba
-- como se pide, no hace nada y devuelve false. Se puede correr más de una vez.

create or replace function public.pedidos_tomar_stock(p_pedido uuid, p_toma boolean)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  -- El update bloquea la fila: el segundo que llega ve la marca ya cambiada y no encuentra nada
  update public.pedidos
     set stock_descontado = p_toma
   where id = p_pedido and stock_descontado is distinct from p_toma
  returning id into v_id;
  if v_id is null then return false; end if;
  perform public.pedidos_mover_stock(p_pedido, case when p_toma then -1 else 1 end);
  return true;
end;
$$;
revoke all on function public.pedidos_tomar_stock(uuid, boolean) from public, anon, authenticated;
grant execute on function public.pedidos_tomar_stock(uuid, boolean) to service_role;
