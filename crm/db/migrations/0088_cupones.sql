-- 12/10 (CV-186, la parte que faltaba): cupones de descuento para el POS y la
-- tienda web. De porcentaje o de monto fijo, con monto mínimo, vencimiento,
-- tope de usos y tope por cliente; para todos o para clientes elegidos.
-- El uso se marca en la misma transacción que le pone el descuento al pedido
-- (cupones_aplicar), y un pedido usa un cupón una sola vez: nunca se cuenta
-- dos veces. Se puede correr más de una vez.

create table if not exists public.cupones (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  codigo text not null check (codigo ~ '^[A-Z0-9_-]{3,30}$'),
  tipo text not null check (tipo in ('porcentaje', 'monto')),
  valor numeric(14, 2) not null check (valor > 0),
  minimo numeric(14, 2) check (minimo is null or minimo >= 0),
  vence_at timestamptz,
  tope_usos integer check (tope_usos is null or tope_usos > 0),
  tope_por_cliente integer check (tope_por_cliente is null or tope_por_cliente > 0),
  para text not null default 'todos' check (para in ('todos', 'elegidos')),
  activo boolean not null default true,
  usos integer not null default 0 check (usos >= 0),
  nota text check (nota is null or char_length(nota) <= 200),
  created_by uuid references public.team_members(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  check (tipo <> 'porcentaje' or valor <= 100)
);
comment on table public.cupones is 'Cupones de descuento del POS y la tienda web (CV-186, 0088).';
create unique index if not exists cupones_codigo_idx on public.cupones (workspace_id, codigo) where deleted_at is null;
create index if not exists cupones_lista_idx on public.cupones (workspace_id, created_at desc) where deleted_at is null;

create table if not exists public.cupon_clientes (
  cupon_id uuid not null references public.cupones(id) on delete cascade,
  contact_id uuid not null references public.contacts(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  primary key (cupon_id, contact_id)
);
comment on table public.cupon_clientes is 'Los clientes que pueden usar un cupón "para elegidos" (CV-186, 0088).';
create index if not exists cupon_clientes_contacto_idx on public.cupon_clientes (contact_id);

create table if not exists public.cupon_usos (
  id uuid primary key default gen_random_uuid(),
  cupon_id uuid not null references public.cupones(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  pedido_id uuid not null unique references public.pedidos(id) on delete cascade,
  contact_id uuid references public.contacts(id) on delete set null,
  monto numeric(14, 2) not null check (monto >= 0),
  created_at timestamptz not null default now()
);
comment on table public.cupon_usos is 'Cada uso de un cupón: uno por pedido (CV-186, 0088).';
create index if not exists cupon_usos_cliente_idx on public.cupon_usos (cupon_id, contact_id);
create index if not exists cupon_usos_ws_idx on public.cupon_usos (workspace_id, created_at desc);

alter table public.pedidos add column if not exists cupon_id uuid references public.cupones(id) on delete set null;
alter table public.pedidos add column if not exists cupon_codigo text;
alter table public.pedidos add column if not exists cupon_descuento numeric(14, 2) not null default 0 check (cupon_descuento >= 0);
comment on column public.pedidos.cupon_codigo is 'El código del cupón usado (queda aunque se borre el cupón) (CV-186, 0088).';
create index if not exists pedidos_cupon_idx on public.pedidos (cupon_id) where cupon_id is not null;

alter table public.cupones enable row level security;
alter table public.cupon_clientes enable row level security;
alter table public.cupon_usos enable row level security;
revoke all on public.cupones from anon, authenticated;
revoke all on public.cupon_clientes from anon, authenticated;
revoke all on public.cupon_usos from anon, authenticated;

-- Aplica un cupón a un pedido recién creado, todo junto: revisa que valga,
-- calcula el descuento sobre los productos (no el envío), lo suma al pedido,
-- anota el uso y cuenta uno más. Si algo no da, corta con un código
-- (cupon_no_existe, cupon_apagado, cupon_vencido, cupon_minimo, cupon_agotado,
-- cupon_no_es_para_vos, cupon_ya_usado, cupon_sin_cliente) y no cambia nada.
create or replace function public.cupones_aplicar(p_ws uuid, p_pedido uuid, p_codigo text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pedido public.pedidos%rowtype;
  v_cupon public.cupones%rowtype;
  v_usados integer;
  v_desc numeric(14, 2);
begin
  select * into v_pedido from public.pedidos where id = p_pedido and workspace_id = p_ws for update;
  if not found then raise exception 'pedido_no_existe'; end if;
  if v_pedido.cupon_id is not null then raise exception 'pedido_con_cupon'; end if;
  select * into v_cupon from public.cupones
   where workspace_id = p_ws and codigo = upper(trim(p_codigo)) and deleted_at is null
   for update;
  if not found then raise exception 'cupon_no_existe'; end if;
  if not v_cupon.activo then raise exception 'cupon_apagado'; end if;
  if v_cupon.vence_at is not null and v_cupon.vence_at < now() then raise exception 'cupon_vencido'; end if;
  if v_cupon.minimo is not null and v_pedido.subtotal < v_cupon.minimo then raise exception 'cupon_minimo'; end if;
  if v_cupon.tope_usos is not null and v_cupon.usos >= v_cupon.tope_usos then raise exception 'cupon_agotado'; end if;
  if v_cupon.para = 'elegidos' then
    if v_pedido.contact_id is null then raise exception 'cupon_sin_cliente'; end if;
    if not exists (select 1 from public.cupon_clientes where cupon_id = v_cupon.id and contact_id = v_pedido.contact_id) then
      raise exception 'cupon_no_es_para_vos';
    end if;
  end if;
  if v_cupon.tope_por_cliente is not null then
    if v_pedido.contact_id is null then raise exception 'cupon_sin_cliente'; end if;
    select count(*) into v_usados from public.cupon_usos where cupon_id = v_cupon.id and contact_id = v_pedido.contact_id;
    if v_usados >= v_cupon.tope_por_cliente then raise exception 'cupon_ya_usado'; end if;
  end if;
  v_desc := case when v_cupon.tipo = 'porcentaje' then round(v_pedido.subtotal * v_cupon.valor / 100, 2) else least(v_cupon.valor, v_pedido.subtotal) end;
  -- El descuento nunca deja el total en negativo (con una gift card ya descontada, por ejemplo)
  v_desc := least(v_desc, v_pedido.total);
  update public.pedidos
     set cupon_id = v_cupon.id,
         cupon_codigo = v_cupon.codigo,
         cupon_descuento = v_desc,
         descuento = descuento + v_desc,
         total = total - v_desc,
         updated_at = now()
   where id = p_pedido;
  insert into public.cupon_usos (cupon_id, workspace_id, pedido_id, contact_id, monto)
  values (v_cupon.id, p_ws, p_pedido, v_pedido.contact_id, v_desc);
  update public.cupones set usos = usos + 1, updated_at = now() where id = v_cupon.id;
  return jsonb_build_object('cupon_id', v_cupon.id, 'codigo', v_cupon.codigo, 'descuento', v_desc);
end;
$$;
revoke all on function public.cupones_aplicar(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.cupones_aplicar(uuid, uuid, text) to service_role;

-- Si el pedido se cancela, el cupón vuelve a estar disponible (el uso se borra
-- y se cuenta uno menos). Devuelve true si había un uso para liberar.
create or replace function public.cupones_liberar(p_ws uuid, p_pedido uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cupon uuid;
begin
  delete from public.cupon_usos where pedido_id = p_pedido and workspace_id = p_ws returning cupon_id into v_cupon;
  if v_cupon is null then return false; end if;
  update public.cupones set usos = greatest(usos - 1, 0), updated_at = now() where id = v_cupon;
  return true;
end;
$$;
revoke all on function public.cupones_liberar(uuid, uuid) from public, anon, authenticated;
grant execute on function public.cupones_liberar(uuid, uuid) to service_role;
