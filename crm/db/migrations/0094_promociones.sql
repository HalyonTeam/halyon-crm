-- 0094 · Promos automáticas (CV-210, Maxi, 13/10/2026).
--
-- El negocio arma promos que se aplican solas, sin código, en el POS, la
-- tienda y los pedidos:
--   porcentaje  "20% en bebidas"            (valor = el porcentaje)
--   nxm         "2x1 en empanadas"          (lleva = 2, paga = 1)
--   precio      "Picada a $25.000"          (valor = el precio especial)
-- Para todo, para algunos productos o para algunas categorías; con días de la
-- semana, horario ("happy hour de 18 a 20") y fechas opcionales. A cada
-- producto le toca la promo que más le conviene al cliente (no se suman). La
-- cuenta la hace siempre la API; el pedido guarda cuánto descontó y cuáles.
--
-- Se puede correr más de una vez.

create table if not exists public.promociones (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  nombre text not null check (char_length(nombre) between 2 and 80),
  tipo text not null check (tipo in ('porcentaje', 'nxm', 'precio')),
  valor numeric(14, 2) check (valor is null or valor > 0),
  lleva smallint check (lleva is null or lleva between 2 and 20),
  paga smallint check (paga is null or paga between 1 and 19),
  alcance text not null default 'todo' check (alcance in ('todo', 'productos', 'categorias')),
  product_ids uuid[] not null default '{}',
  category_ids uuid[] not null default '{}',
  dias smallint[],
  hora_desde time,
  hora_hasta time,
  desde date,
  hasta date,
  canales text[] not null default '{pos,tienda,pedidos}',
  activa boolean not null default true,
  created_by uuid references public.team_members(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  check (tipo <> 'porcentaje' or (valor is not null and valor <= 100)),
  check (tipo <> 'precio' or valor is not null),
  check (tipo <> 'nxm' or (lleva is not null and paga is not null and paga < lleva))
);
comment on table public.promociones is 'Promos automáticas del POS, la tienda y los pedidos (CV-210, 0094).';
create index if not exists promociones_activas_idx on public.promociones (workspace_id) where deleted_at is null and activa;
create index if not exists promociones_lista_idx on public.promociones (workspace_id, created_at desc) where deleted_at is null;

alter table public.pedidos add column if not exists promo_descuento numeric(14, 2) not null default 0 check (promo_descuento >= 0);
alter table public.pedidos add column if not exists promos jsonb not null default '[]'::jsonb;
comment on column public.pedidos.promos is 'Las promos que se aplicaron: [{ id, nombre, descuento }] (CV-210, 0094).';

alter table public.promociones enable row level security;
revoke all on public.promociones from anon, authenticated;
