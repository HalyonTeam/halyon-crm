-- 12/10 (Maxi, CV-170, etapa 1): Pedidos, un gestor propio para quien vende
-- productos (comida con o sin local, tiendas). Hasta ahora un pedido era un
-- proyecto con otro nombre, sin renglones ni entrega. Cada pedido tiene su
-- número dentro de la empresa, sus renglones (producto, cantidad, precio), cómo
-- se entrega, cómo paga (sin cobrar: solo se anota) y un link de seguimiento.
-- Se prende por empresa en config.pedidos.usar.
--
-- estado: nuevo (espera que lo confirmen) → confirmado → preparando → listo →
-- en_camino (solo con envío) → entregado; o cancelado.
create table if not exists public.pedidos (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  numero integer not null,
  contact_id uuid references public.contacts(id) on delete set null,
  conversacion_id uuid references public.conversaciones(id) on delete set null,
  cliente_nombre text check (cliente_nombre is null or char_length(cliente_nombre) <= 200),
  cliente_telefono text check (cliente_telefono is null or char_length(cliente_telefono) <= 40),
  origen text not null default 'mostrador' check (origen in ('mostrador', 'whatsapp', 'instagram', 'facebook', 'web', 'telefono', 'otro')),
  tomado_por text not null default 'persona' check (tomado_por in ('persona', 'agente', 'pipo', 'web')),
  estado text not null default 'nuevo' check (estado in ('nuevo', 'confirmado', 'preparando', 'listo', 'en_camino', 'entregado', 'cancelado')),
  revisar_motivo text check (revisar_motivo is null or char_length(revisar_motivo) <= 300),
  entrega text not null default 'retiro' check (entrega in ('retiro', 'envio', 'mesa')),
  direccion text check (direccion is null or char_length(direccion) <= 300),
  entrega_nota text check (entrega_nota is null or char_length(entrega_nota) <= 300),
  costo_envio numeric(14, 2) not null default 0 check (costo_envio >= 0),
  para_cuando timestamptz,
  pago_forma text check (pago_forma is null or pago_forma in ('efectivo', 'transferencia', 'tarjeta', 'otro')),
  pagado boolean not null default false,
  subtotal numeric(14, 2) not null default 0 check (subtotal >= 0),
  descuento numeric(14, 2) not null default 0 check (descuento >= 0),
  total numeric(14, 2) not null default 0 check (total >= 0),
  moneda text not null default 'ARS' check (moneda ~ '^[A-Z]{3}$'),
  notas text check (notas is null or char_length(notas) <= 2000),
  token text not null unique default replace(gen_random_uuid()::text, '-', ''),
  assigned_to uuid references public.team_members(id) on delete set null,
  created_by uuid references public.team_members(id) on delete set null,
  avisos jsonb not null default '{}'::jsonb,
  estado_cambiado_at timestamptz not null default now(),
  confirmado_at timestamptz,
  entregado_at timestamptz,
  cancelado_at timestamptz,
  cancelado_motivo text check (cancelado_motivo is null or char_length(cancelado_motivo) <= 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (workspace_id, numero)
);
comment on table public.pedidos is 'Pedidos de quien vende productos (CV-170, 0081): renglones en pedido_items, entrega, forma de pago anotada y link de seguimiento (token).';
comment on column public.pedidos.avisos is 'Cuándo se le avisó al cliente de cada estado: { "confirmado": "2026-10-12T…" }.';
create index if not exists pedidos_tablero_idx on public.pedidos (workspace_id, estado, created_at desc) where deleted_at is null;
create index if not exists pedidos_contacto_idx on public.pedidos (contact_id) where contact_id is not null;
create index if not exists pedidos_charla_idx on public.pedidos (conversacion_id) where conversacion_id is not null;
create index if not exists pedidos_asignado_idx on public.pedidos (assigned_to) where assigned_to is not null;
create index if not exists pedidos_creado_por_idx on public.pedidos (created_by) where created_by is not null;

create table if not exists public.pedido_items (
  id uuid primary key default gen_random_uuid(),
  pedido_id uuid not null references public.pedidos(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  nombre text not null check (char_length(nombre) between 1 and 200),
  cantidad numeric(10, 2) not null check (cantidad > 0 and cantidad <= 10000),
  precio numeric(14, 2) not null default 0 check (precio >= 0),
  nota text check (nota is null or char_length(nota) <= 300),
  orden smallint not null default 0,
  created_at timestamptz not null default now()
);
comment on table public.pedido_items is 'Renglones de cada pedido (CV-170, 0081): el nombre y el precio quedan copiados aunque después cambie el producto.';
create index if not exists pedido_items_pedido_idx on public.pedido_items (pedido_id, orden);
create index if not exists pedido_items_ws_idx on public.pedido_items (workspace_id);
create index if not exists pedido_items_producto_idx on public.pedido_items (product_id) where product_id is not null;

-- El número sigue dentro de cada empresa (#1, #2…). El candado evita que dos
-- pedidos al mismo tiempo se lleven el mismo número.
create or replace function public.pedidos_numero()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.numero is null or new.numero <= 0 then
    perform pg_advisory_xact_lock(hashtext('pedidos:' || new.workspace_id::text));
    select coalesce(max(numero), 0) + 1 into new.numero from public.pedidos where workspace_id = new.workspace_id;
  end if;
  return new;
end;
$$;
alter table public.pedidos alter column numero set default 0;
drop trigger if exists trg_pedidos_numero on public.pedidos;
create trigger trg_pedidos_numero before insert on public.pedidos for each row execute function public.pedidos_numero();

drop trigger if exists trg_pedidos_touch on public.pedidos;
create trigger trg_pedidos_touch before update on public.pedidos for each row execute function public.touch_updated_at();

alter table public.pedidos enable row level security;
alter table public.pedido_items enable row level security;
revoke all on public.pedidos from anon, authenticated;
revoke all on public.pedido_items from anon, authenticated;
revoke all on function public.pedidos_numero() from public, anon, authenticated;
