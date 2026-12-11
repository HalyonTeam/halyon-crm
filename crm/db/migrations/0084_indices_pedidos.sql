-- 12/10 (Maxi: "que todo busque eficiente en la base, aunque haya muchas
-- empresas"): el historial de la ficha de un pedido busca en la actividad por
-- el id del pedido. Sin índice, recorría toda la actividad de la empresa (que
-- crece con cada nota, etapa y mensaje del agente). Este índice parcial solo
-- guarda las filas de pedidos, así que pesa poco.
-- Se puede correr más de una vez.
create index if not exists actividad_pedido_idx
  on public.actividad (workspace_id, (detalle ->> 'id'), created_at)
  where tipo in ('pedido', 'pedido_estado', 'pedido_horario', 'pedido_aviso');
