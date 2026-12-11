-- 12/10 (CV-189, plan Pro): cuenta corriente de clientes. Un cliente puede
-- comprar a cuenta (con un límite opcional): la venta suma a lo que debe y un
-- pago resta (parcial o adelantado). El saldo es la suma de los movimientos.
-- Cargar una venta y registrar un pago se hacen en la base, de una sola vez:
-- el límite se revisa con el cliente bloqueado (dos ventas a la vez no lo
-- pasan) y un pago con su número de operación nunca se cuenta dos veces.
-- Se puede correr más de una vez.

alter table public.contacts add column if not exists cuenta_habilitada boolean not null default false;
alter table public.contacts add column if not exists cuenta_limite numeric(14, 2) check (cuenta_limite is null or cuenta_limite >= 0);
comment on column public.contacts.cuenta_habilitada is 'Puede comprar a cuenta (CV-189, 0089).';
comment on column public.contacts.cuenta_limite is 'Hasta cuánto puede deber (null = sin límite) (CV-189, 0089).';

create table if not exists public.cuenta_movimientos (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  contact_id uuid not null references public.contacts(id) on delete cascade,
  tipo text not null check (tipo in ('cargo', 'pago', 'ajuste')),
  -- Lo que suma a la deuda (positivo) o la baja (negativo)
  importe numeric(14, 2) not null check (importe <> 0),
  pedido_id uuid references public.pedidos(id) on delete set null,
  forma_pago text check (forma_pago is null or forma_pago in ('efectivo', 'transferencia', 'tarjeta', 'otro')),
  nota text check (nota is null or char_length(nota) <= 300),
  operacion text check (operacion is null or char_length(operacion) <= 80),
  created_by uuid references public.team_members(id) on delete set null,
  created_at timestamptz not null default now(),
  anulado_at timestamptz,
  check (tipo <> 'cargo' or importe > 0),
  check (tipo <> 'pago' or importe < 0)
);
comment on table public.cuenta_movimientos is 'Cuenta corriente de los clientes: ventas a cuenta, pagos y ajustes (CV-189, 0089).';
create index if not exists cuenta_mov_cliente_idx on public.cuenta_movimientos (workspace_id, contact_id, created_at desc);
create index if not exists cuenta_mov_pagos_idx on public.cuenta_movimientos (workspace_id, created_at) where tipo = 'pago' and anulado_at is null;
-- Un pedido se carga a cuenta una sola vez; un pago con su operación, una sola vez
create unique index if not exists cuenta_mov_pedido_idx on public.cuenta_movimientos (pedido_id) where pedido_id is not null and anulado_at is null;
create unique index if not exists cuenta_mov_operacion_idx on public.cuenta_movimientos (workspace_id, operacion) where operacion is not null;
create index if not exists contacts_a_cuenta_idx on public.contacts (workspace_id) where cuenta_habilitada;

alter table public.cuenta_movimientos enable row level security;
revoke all on public.cuenta_movimientos from anon, authenticated;

-- Una venta "a cuenta" se anota así en el pedido
alter table public.pedidos drop constraint if exists pedidos_pago_forma_check;
alter table public.pedidos add constraint pedidos_pago_forma_check check (pago_forma is null or pago_forma in ('efectivo', 'transferencia', 'tarjeta', 'otro', 'cuenta'));

-- El saldo de un cliente (lo que debe; negativo si pagó de más)
create or replace function public.cuenta_saldo(p_ws uuid, p_contact uuid)
returns numeric
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(sum(importe), 0)::numeric(14, 2)
    from public.cuenta_movimientos
   where workspace_id = p_ws and contact_id = p_contact and anulado_at is null;
$$;

-- Carga a cuenta un pedido recién creado: revisa que el cliente pueda y el
-- límite (salvo p_forzar), anota el cargo y deja el pedido como "a cuenta".
-- Corta con cuenta_sin_cliente, cuenta_no_habilitada o cuenta_limite.
create or replace function public.cuenta_cargar_pedido(p_ws uuid, p_pedido uuid, p_forzar boolean default false, p_por uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pedido public.pedidos%rowtype;
  v_contacto public.contacts%rowtype;
  v_saldo numeric(14, 2);
begin
  select * into v_pedido from public.pedidos where id = p_pedido and workspace_id = p_ws for update;
  if not found then raise exception 'pedido_no_existe'; end if;
  if v_pedido.contact_id is null then raise exception 'cuenta_sin_cliente'; end if;
  -- El cliente bloqueado: dos ventas a cuenta al mismo tiempo se anotan de a una
  select * into v_contacto from public.contacts where id = v_pedido.contact_id and workspace_id = p_ws for update;
  if not found or not v_contacto.cuenta_habilitada then raise exception 'cuenta_no_habilitada'; end if;
  v_saldo := public.cuenta_saldo(p_ws, v_pedido.contact_id);
  if not p_forzar and v_contacto.cuenta_limite is not null and v_saldo + v_pedido.total > v_contacto.cuenta_limite then
    raise exception 'cuenta_limite';
  end if;
  if v_pedido.total > 0 then
    insert into public.cuenta_movimientos (workspace_id, contact_id, tipo, importe, pedido_id, nota, created_by)
    values (p_ws, v_pedido.contact_id, 'cargo', v_pedido.total, p_pedido, 'Pedido #' || v_pedido.numero, p_por);
  end if;
  update public.pedidos set pago_forma = 'cuenta', pagado = false, pagado_at = null, updated_at = now() where id = p_pedido;
  return jsonb_build_object('saldo', v_saldo + v_pedido.total, 'limite', v_contacto.cuenta_limite);
end;
$$;

-- Registra un pago (o un ajuste) en la cuenta. Con la misma operación no se
-- anota dos veces: devuelve el saldo igual.
create or replace function public.cuenta_registrar(p_ws uuid, p_contact uuid, p_tipo text, p_importe numeric, p_forma text, p_nota text, p_operacion text, p_por uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  if not exists (select 1 from public.contacts where id = p_contact and workspace_id = p_ws and deleted_at is null) then
    raise exception 'contacto_no_existe';
  end if;
  insert into public.cuenta_movimientos (workspace_id, contact_id, tipo, importe, forma_pago, nota, operacion, created_by)
  values (p_ws, p_contact, p_tipo, p_importe, p_forma, p_nota, p_operacion, p_por)
  on conflict (workspace_id, operacion) where operacion is not null do nothing
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'repetido', v_id is null, 'saldo', public.cuenta_saldo(p_ws, p_contact));
end;
$$;

-- Los que más deben (para "¿quién me debe más?"): solo saldos positivos, los primeros p_limite
create or replace function public.cuenta_deudores(p_ws uuid, p_limite integer default 20)
returns table (contact_id uuid, saldo numeric, ultimo_at timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select m.contact_id, sum(m.importe)::numeric(14, 2) as saldo, max(m.created_at) as ultimo_at
    from public.cuenta_movimientos m
   where m.workspace_id = p_ws and m.anulado_at is null
   group by m.contact_id
  having sum(m.importe) > 0
   order by saldo desc
   limit least(greatest(p_limite, 1), 200);
$$;

revoke all on function public.cuenta_saldo(uuid, uuid) from public, anon, authenticated;
revoke all on function public.cuenta_cargar_pedido(uuid, uuid, boolean, uuid) from public, anon, authenticated;
revoke all on function public.cuenta_registrar(uuid, uuid, text, numeric, text, text, text, uuid) from public, anon, authenticated;
revoke all on function public.cuenta_deudores(uuid, integer) from public, anon, authenticated;
grant execute on function public.cuenta_saldo(uuid, uuid) to service_role;
grant execute on function public.cuenta_cargar_pedido(uuid, uuid, boolean, uuid) to service_role;
grant execute on function public.cuenta_registrar(uuid, uuid, text, numeric, text, text, text, uuid) to service_role;
grant execute on function public.cuenta_deudores(uuid, integer) to service_role;
