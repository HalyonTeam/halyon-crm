-- 0069 · Intentos sospechosos contra la API (pedido de Maxi, 08/10/2026).
--
-- La API anota, agrupados, los pedidos que parecen un intento de abuso: una
-- cuenta que pide datos de otra empresa, que quiere entrar a Super Admin o
-- como soporte, que insiste con lo que su rol no permite, que prueba ids que
-- no son de su empresa, que hace demasiados pedidos seguidos o que borra
-- muchas cosas en poco tiempo. Solo los ve el Super Admin
-- (Super Admin → Sistema → Intentos).
--
-- Solo metadatos: quién (uid, mail, empresa), IP, ruta (el patrón, sin ids ni
-- tokens), método, código, cuántas veces y cuándo. Nunca el cuerpo de los
-- pedidos ni contenido de los clientes. Una fila por día y por
-- tipo + cuenta (o IP) + ruta + código: no una por pedido. Se borran solas a
-- los 90 días (SEGURIDAD_RETENCION_DIAS).
--
-- Aditiva. Se puede correr más de una vez.

create table if not exists public.seguridad_intentos (
  id uuid primary key default gen_random_uuid(),
  clave text not null unique,
  tipo text not null,
  uid text,
  email text,
  workspace_id uuid,
  empresa_pedida uuid,
  ip text,
  metodo text,
  ruta text,
  codigo integer,
  veces integer not null default 1,
  rechazados integer not null default 0,
  primera_at timestamptz not null default now(),
  ultima_at timestamptz not null default now(),
  avisado_at timestamptz,
  revisado_at timestamptz,
  revisado_por text
);

alter table public.seguridad_intentos drop constraint if exists seguridad_intentos_tipo_check;
alter table public.seguridad_intentos add constraint seguridad_intentos_tipo_check
  check (tipo in ('empresa_ajena', 'super_admin', 'soporte', 'sin_permiso', 'id_ajeno', 'rafaga', 'borrado_masivo'));

comment on table public.seguridad_intentos is 'Intentos sospechosos contra la API, agrupados por día (solo metadatos: quién, IP, ruta, método, código, cuántas veces). Solo Super Admin.';
comment on column public.seguridad_intentos.ruta is 'El patrón de la ruta (por ejemplo /api/contacts/:id): nunca ids, tokens ni datos del pedido.';
comment on column public.seguridad_intentos.empresa_pedida is 'La empresa que pidió y no era suya (encabezado X-Halyon-Empresa), si aplica.';

create index if not exists seguridad_intentos_ultima_idx on public.seguridad_intentos (ultima_at desc);
create index if not exists seguridad_intentos_sin_revisar_idx on public.seguridad_intentos (ultima_at desc) where revisado_at is null;
create index if not exists seguridad_intentos_uid_idx on public.seguridad_intentos (uid) where uid is not null;

alter table public.seguridad_intentos enable row level security;
revoke all on public.seguridad_intentos from anon, authenticated;

-- Suma de a tandas (la API junta los intentos en memoria y los guarda cada 15 s):
-- si la fila del día ya existe, se suman las veces y vuelve a quedar sin revisar.
create or replace function public.seguridad_registrar(filas jsonb)
returns void
language sql
security invoker
set search_path = public
as $$
  insert into public.seguridad_intentos as s
    (clave, tipo, uid, email, workspace_id, empresa_pedida, ip, metodo, ruta, codigo, veces, rechazados, primera_at, ultima_at)
  select f.clave, f.tipo, f.uid, f.email, f.workspace_id, f.empresa_pedida, f.ip, f.metodo, f.ruta, f.codigo,
         greatest(coalesce(f.veces, 1), 1), greatest(coalesce(f.rechazados, 0), 0),
         coalesce(f.primera_at, now()), coalesce(f.ultima_at, now())
  from jsonb_to_recordset(filas) as f(
    clave text, tipo text, uid text, email text, workspace_id uuid, empresa_pedida uuid, ip text,
    metodo text, ruta text, codigo integer, veces integer, rechazados integer, primera_at timestamptz, ultima_at timestamptz
  )
  on conflict (clave) do update set
    veces = s.veces + excluded.veces,
    rechazados = s.rechazados + excluded.rechazados,
    ultima_at = greatest(s.ultima_at, excluded.ultima_at),
    email = coalesce(excluded.email, s.email),
    workspace_id = coalesce(excluded.workspace_id, s.workspace_id),
    revisado_at = null,
    revisado_por = null;
$$;

revoke execute on function public.seguridad_registrar(jsonb) from public, anon, authenticated;
grant execute on function public.seguridad_registrar(jsonb) to service_role;
