-- 12/10 (CV-170, etapa 3): la caja de Pedidos. Un pedido puede ser de una
-- mesa (las mismas mesas del salón: resources type 'mesa') y se anota cuándo
-- se cobró, para el cierre del día por forma de pago.
alter table public.pedidos add column if not exists mesa_id uuid references public.resources(id) on delete set null;
alter table public.pedidos add column if not exists pagado_at timestamptz;
comment on column public.pedidos.mesa_id is 'La mesa del pedido (entrega = mesa), si la tiene (CV-170, 0082).';
comment on column public.pedidos.pagado_at is 'Cuándo se marcó como pagado (para el cierre de caja, CV-170, 0082).';
create index if not exists pedidos_mesa_idx on public.pedidos (mesa_id) where mesa_id is not null;
create index if not exists pedidos_pagados_idx on public.pedidos (workspace_id, pagado_at) where pagado_at is not null;
-- Los que ya estaban pagados cuentan desde que se cargaron
update public.pedidos set pagado_at = coalesce(pagado_at, updated_at) where pagado and pagado_at is null;
