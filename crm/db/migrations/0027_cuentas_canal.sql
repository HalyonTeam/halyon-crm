-- 0027 · Cuentas de canal: cada WhatsApp, Instagram o casilla de una empresa
-- es una fila propia, con el proveedor que la conecta (docs/crm-plan-zernio.md, 3.1).
--
-- Hasta ahora el WhatsApp iba en columnas de workspaces (kapso_*: un solo
-- número por empresa) y Instagram y el mail en integrations. Con esto una
-- empresa puede tener varias cuentas del mismo canal y cambiar de proveedor
-- (Kapso → Zernio) sin que cambien sus charlas:
--
--   - clave: lo que guardan mensajes.waba_phone y conversaciones.cuenta.
--     Las cuentas que ya existían conservan la suya (kapso:…, ig:…, la
--     casilla), así no se reescribe ningún mensaje. Las nuevas usan cuenta:{id}.
--     Cuando un número pasa de Kapso a Zernio se cambia el proveedor de la
--     misma fila: la clave queda y la charla sigue siendo la misma.
--   - proveedor_*: los ids del proveedor (perfil y cuenta de Zernio, o el
--     customer y phone_number_id de Kapso).
--
-- Compatible con el código anterior: las columnas kapso_* y integrations
-- quedan como están (se dejan de usar cuando termine la migración a Zernio).

create table public.cuentas_canal (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  canal text not null check (canal in ('whatsapp', 'instagram', 'facebook', 'email')),
  nombre text not null,
  clave text not null,
  proveedor text not null check (proveedor in ('zernio', 'kapso', 'meta', 'email', 'simulado')),
  proveedor_perfil_id text,
  proveedor_cuenta_id text,
  estado text not null default 'conectando' check (estado in ('conectando', 'conectada', 'vencida', 'error', 'desconectada')),
  datos jsonb not null default '{}',
  modulo text,
  conectada_at timestamptz,
  desconectada_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint cuentas_canal_clave_unica unique (workspace_id, clave)
);
comment on table public.cuentas_canal is 'Cuentas conectadas de cada empresa (WhatsApp, Instagram, Facebook, mail) y su proveedor. clave = mensajes.waba_phone = conversaciones.cuenta.';
comment on column public.cuentas_canal.clave is 'Identidad de la cuenta en las charlas. No cambia aunque cambie el proveedor. Nuevas: cuenta:{id}.';
comment on column public.cuentas_canal.proveedor_perfil_id is 'Zernio: profileId (un WhatsApp por perfil). Kapso: customer_id.';
comment on column public.cuentas_canal.proveedor_cuenta_id is 'Zernio: accountId. Kapso: phone_number_id. Meta: id de la cuenta de Instagram.';
comment on column public.cuentas_canal.datos is 'Número visible, WABA, calidad, límite de mensajes, último error…';

-- Una cuenta de Zernio está viva en una sola empresa (así el webhook sabe de
-- quién es cada mensaje). Kapso sigue con su regla de siempre (la de workspaces).
create unique index cuentas_canal_proveedor_unica
  on public.cuentas_canal (proveedor, proveedor_cuenta_id)
  where proveedor = 'zernio' and proveedor_cuenta_id is not null and estado <> 'desconectada';
create index cuentas_canal_empresa_idx on public.cuentas_canal (workspace_id, canal);

create trigger trg_cuentas_canal_touch before update on public.cuentas_canal
  for each row execute function public.touch_updated_at();

alter table public.cuentas_canal enable row level security;

-- La charla guarda el id de la conversación en el proveedor (Zernio manda
-- todo por conversación: POST /v1/inbox/conversations/{id}/messages).
alter table public.conversaciones add column externa_id text;
comment on column public.conversaciones.externa_id is 'Id de la conversación en el proveedor (Zernio conversationId). Fijo por contacto y cuenta.';

-- ── Lo que ya había ─────────────────────────────────────────────────────────

-- WhatsApp por Kapso (columnas de workspaces)
insert into public.cuentas_canal (workspace_id, canal, nombre, clave, proveedor, proveedor_perfil_id, proveedor_cuenta_id, estado, datos, conectada_at)
select
  w.id,
  'whatsapp',
  'WhatsApp',
  'kapso:' || w.kapso_phone_number_id,
  'kapso',
  w.kapso_customer_id,
  w.kapso_phone_number_id,
  case when w.kapso_connected_at is not null then 'conectada' else 'conectando' end,
  jsonb_strip_nulls(jsonb_build_object('waba_id', w.kapso_waba_id) || coalesce(w.config -> 'whatsapp', '{}'::jsonb)),
  w.kapso_connected_at
from public.workspaces w
where w.kapso_phone_number_id is not null
on conflict (workspace_id, clave) do nothing;

-- Instagram directo con Meta (integrations)
insert into public.cuentas_canal (workspace_id, canal, nombre, clave, proveedor, proveedor_cuenta_id, estado, datos, modulo, conectada_at)
select distinct on (i.workspace_id, i.config ->> 'ig_username')
  i.workspace_id,
  'instagram',
  'Instagram @' || (i.config ->> 'ig_username'),
  'ig:' || (i.config ->> 'ig_username'),
  'meta',
  i.config ->> 'ig_user_id',
  case i.status when 'connected' then 'conectada' when 'error' then 'error' else 'desconectada' end,
  jsonb_build_object('integracion_id', i.id, 'usuario', i.config ->> 'ig_username'),
  i.module_key,
  i.created_at
from public.integrations i
where i.provider = 'instagram' and coalesce(i.config ->> 'ig_username', '') <> ''
order by i.workspace_id, i.config ->> 'ig_username', i.updated_at desc
on conflict (workspace_id, clave) do nothing;

-- Casillas de mail (integrations)
insert into public.cuentas_canal (workspace_id, canal, nombre, clave, proveedor, estado, datos, modulo, conectada_at)
select distinct on (i.workspace_id, lower(i.config ->> 'user'))
  i.workspace_id,
  'email',
  i.config ->> 'user',
  i.config ->> 'user',
  'email',
  case i.status when 'connected' then 'conectada' when 'error' then 'error' else 'desconectada' end,
  jsonb_build_object('integracion_id', i.id),
  i.module_key,
  i.created_at
from public.integrations i
where i.provider = 'email-imap' and coalesce(i.config ->> 'user', '') <> ''
order by i.workspace_id, lower(i.config ->> 'user'), i.updated_at desc
on conflict (workspace_id, clave) do nothing;

-- ── Mientras dure Kapso: las columnas kapso_* mandan ──────────────────────────
-- El código anterior (y el Super Admin de hoy) conecta y desconecta el número
-- escribiendo en workspaces.kapso_*. Este trigger deja cuentas_canal igual, así
-- las dos formas conviven durante el deploy y hasta que termine la migración.
-- Solo toca filas de Kapso: una cuenta que ya pasó a Zernio no se pisa.
create or replace function public.workspaces_a_cuenta_kapso()
returns trigger
language plpgsql
set search_path to 'pg_catalog', 'public'
as $$
begin
  if tg_op = 'UPDATE' and old.kapso_phone_number_id is not null
     and old.kapso_phone_number_id is distinct from new.kapso_phone_number_id then
    update public.cuentas_canal
    set estado = 'desconectada', desconectada_at = now()
    where workspace_id = new.id and proveedor = 'kapso'
      and clave = 'kapso:' || old.kapso_phone_number_id and estado <> 'desconectada';
  end if;

  if new.kapso_phone_number_id is not null then
    insert into public.cuentas_canal (workspace_id, canal, nombre, clave, proveedor, proveedor_perfil_id, proveedor_cuenta_id, estado, datos, conectada_at)
    values (
      new.id, 'whatsapp', 'WhatsApp', 'kapso:' || new.kapso_phone_number_id, 'kapso',
      new.kapso_customer_id, new.kapso_phone_number_id,
      case when new.kapso_connected_at is not null then 'conectada' else 'conectando' end,
      jsonb_strip_nulls(jsonb_build_object('waba_id', new.kapso_waba_id)),
      new.kapso_connected_at
    )
    on conflict (workspace_id, clave) do update set
      proveedor_perfil_id = excluded.proveedor_perfil_id,
      proveedor_cuenta_id = excluded.proveedor_cuenta_id,
      estado = excluded.estado,
      datos = public.cuentas_canal.datos || excluded.datos,
      conectada_at = excluded.conectada_at,
      desconectada_at = null
    where public.cuentas_canal.proveedor = 'kapso';
  end if;
  return new;
end;
$$;

create trigger trg_workspaces_cuenta_kapso
  after insert or update of kapso_phone_number_id, kapso_connected_at, kapso_customer_id, kapso_waba_id
  on public.workspaces
  for each row execute function public.workspaces_a_cuenta_kapso();
