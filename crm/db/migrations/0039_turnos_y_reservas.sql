-- 0039 · Rubro Turnos y reservas (Bloque 12 de la etapa 4).
--
--  T1 Clases con cupo: un servicio con `cupo` mayor a 1 es una clase. Se
--     anotan varias personas en el mismo horario, hasta el cupo, y puede
--     tener días y horas fijas (`horarios_fijos`). Las clases no le sacan
--     lugar a los turnos de uno en uno, ni al revés.
--  T2 Reserva de mesas: se reusan `resources` (las mesas) y `reservations`
--     (las reservas) del sistema anterior. La base no deja dos reservas
--     vivas de la misma mesa en el mismo horario. Cada reserva tiene su
--     código para que el cliente la vea o la cancele.
--  T4 Fidelización: la tarjeta de cada cliente (sellos o puntos), sus
--     movimientos y las gift cards. Sumar, canjear y usar se hace en una
--     sola sentencia, para que dos pedidos a la vez no dejen saldo de más.
--  T5 Preferencias del cliente: lo que la persona confirmó (con quién se
--     atiende, qué servicio, qué mesa).

-- ── T1 · Clases ─────────────────────────────────────────────────────────────
alter table public.services add column if not exists cupo integer;
alter table public.services add column if not exists horarios_fijos jsonb;
alter table public.services drop constraint if exists services_cupo_check;
alter table public.services add constraint services_cupo_check check (cupo is null or (cupo >= 1 and cupo <= 500));
comment on column public.services.cupo is 'Lugares por clase. null o 1 = turno de una persona; más de 1 = clase con cupo.';
comment on column public.services.horarios_fijos is 'Días y horas en que se da la clase: { "1": ["18:00", "19:30"], "3": ["18:00"] } (0 = domingo). null = cualquier horario de atención.';

create or replace function public.halyon_turno_sin_choque()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  ocupa constant appointment_status[] := array['requested', 'pending_confirmation', 'confirmed', 'reschedule_requested', 'human_required']::appointment_status[];
  choca uuid;
  cupo_clase integer;
  anotados integer;
begin
  if new.deleted_at is not null or new.sobreturno or not (new.status = any (ocupa)) then
    return new;
  end if;
  if tg_op = 'UPDATE'
     and old.deleted_at is null
     and old.status = any (ocupa)
     and old.start_at = new.start_at and old.end_at = new.end_at
     and old.staff_member_id is not distinct from new.staff_member_id
     and old.service_id is not distinct from new.service_id
     and not old.sobreturno then
    return new; -- no cambió nada que pueda chocar
  end if;

  perform pg_advisory_xact_lock(hashtext('halyon-turnos:' || new.workspace_id::text));

  select s.cupo into cupo_clase from public.services s where s.id = new.service_id;

  -- Clase: entran hasta `cupo` personas en el mismo horario
  if coalesce(cupo_clase, 1) > 1 then
    select count(*) into anotados
    from public.appointments a
    where a.workspace_id = new.workspace_id
      and a.id <> new.id
      and a.deleted_at is null
      and a.status = any (ocupa)
      and a.service_id = new.service_id
      and tstzrange(a.start_at, a.end_at, '[)') && tstzrange(new.start_at, new.end_at, '[)');
    if anotados >= cupo_clase then
      raise exception 'Esa clase ya está completa (% de %)', anotados, cupo_clase
        using errcode = '23P01';
    end if;
    return new;
  end if;

  -- Turno de una persona: choca con los otros turnos de uno (las clases no ocupan)
  select a.id into choca
  from public.appointments a
  left join public.services s on s.id = a.service_id
  where a.workspace_id = new.workspace_id
    and a.id <> new.id
    and a.deleted_at is null
    and a.status = any (ocupa)
    and coalesce(s.cupo, 1) <= 1
    and tstzrange(a.start_at, a.end_at, '[)') && tstzrange(new.start_at, new.end_at, '[)')
    and (new.staff_member_id is null or a.staff_member_id is null or a.staff_member_id = new.staff_member_id)
  limit 1;

  if choca is not null then
    raise exception 'Ese horario ya está ocupado (turno %)', choca
      using errcode = '23P01';
  end if;
  return new;
end;
$$;

revoke all on function public.halyon_turno_sin_choque() from public, anon, authenticated;

-- ── T2 · Mesas y reservas ───────────────────────────────────────────────────
alter table public.reservations add column if not exists token text;
create unique index if not exists reservations_token_unico on public.reservations (token) where token is not null;
create index if not exists reservations_ws_inicio_idx on public.reservations (workspace_id, start_at) where deleted_at is null;
comment on column public.reservations.token is 'Código del link /reserva/<token> para que el cliente vea o cancele su reserva.';

create or replace function public.halyon_reserva_sin_choque()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  ocupa constant text[] := array['requested', 'confirmed', 'in_progress'];
  choca uuid;
begin
  if new.deleted_at is not null or new.resource_id is null or not (new.status = any (ocupa)) then
    return new;
  end if;
  if tg_op = 'UPDATE'
     and old.deleted_at is null
     and old.status = any (ocupa)
     and old.start_at = new.start_at and old.end_at = new.end_at
     and old.resource_id is not distinct from new.resource_id then
    return new; -- no cambió nada que pueda chocar
  end if;

  perform pg_advisory_xact_lock(hashtext('halyon-reservas:' || new.workspace_id::text));

  select r.id into choca
  from public.reservations r
  where r.workspace_id = new.workspace_id
    and r.id <> new.id
    and r.deleted_at is null
    and r.status = any (ocupa)
    and r.resource_id = new.resource_id
    and tstzrange(r.start_at, r.end_at, '[)') && tstzrange(new.start_at, new.end_at, '[)')
  limit 1;

  if choca is not null then
    raise exception 'Esa mesa ya está reservada en ese horario (reserva %)', choca
      using errcode = '23P01';
  end if;
  return new;
end;
$$;

revoke all on function public.halyon_reserva_sin_choque() from public, anon, authenticated;

drop trigger if exists reserva_sin_choque on public.reservations;
create trigger reserva_sin_choque before insert or update on public.reservations
  for each row execute function public.halyon_reserva_sin_choque();

-- ── T4 · Fidelización ───────────────────────────────────────────────────────
create table if not exists public.fidelidad_tarjetas (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  contact_id uuid not null references public.contacts(id) on delete cascade,
  token text not null default md5(gen_random_uuid()::text || clock_timestamp()::text),
  saldo integer not null default 0 check (saldo >= 0),
  ganado integer not null default 0,
  canjes integer not null default 0,
  ultima_visita_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, contact_id)
);
create unique index if not exists fidelidad_tarjetas_token_idx on public.fidelidad_tarjetas (token);
create index if not exists fidelidad_tarjetas_contact_idx on public.fidelidad_tarjetas (contact_id);
alter table public.fidelidad_tarjetas enable row level security;
comment on table public.fidelidad_tarjetas is 'Tarjeta de fidelidad de cada cliente (sellos o puntos). token: la dirección pública /tarjeta/<token>.';

create table if not exists public.fidelidad_movimientos (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  tarjeta_id uuid not null references public.fidelidad_tarjetas(id) on delete cascade,
  tipo text not null check (tipo in ('visita', 'ajuste', 'canje')),
  cantidad integer not null check (cantidad <> 0),
  motivo text,
  appointment_id uuid references public.appointments(id) on delete set null,
  reservation_id uuid references public.reservations(id) on delete set null,
  autor_id uuid references public.team_members(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists fidelidad_movimientos_tarjeta_idx on public.fidelidad_movimientos (tarjeta_id, created_at desc);
create index if not exists fidelidad_movimientos_ws_idx on public.fidelidad_movimientos (workspace_id);
create index if not exists fidelidad_movimientos_autor_idx on public.fidelidad_movimientos (autor_id);
-- Una visita suma una sola vez, aunque el turno se marque atendido dos veces
create unique index if not exists fidelidad_movimientos_turno_unico on public.fidelidad_movimientos (appointment_id) where appointment_id is not null and tipo = 'visita';
create unique index if not exists fidelidad_movimientos_reserva_unica on public.fidelidad_movimientos (reservation_id) where reservation_id is not null and tipo = 'visita';
alter table public.fidelidad_movimientos enable row level security;
comment on table public.fidelidad_movimientos is 'Cada vez que una tarjeta suma (visita, ajuste) o resta (canje).';

create table if not exists public.gift_cards (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  codigo text not null,
  token text not null default md5(gen_random_uuid()::text || clock_timestamp()::text),
  concepto text,
  monto numeric(12,2) check (monto is null or monto > 0),
  saldo numeric(12,2) check (saldo is null or saldo >= 0),
  moneda text not null default 'ARS' check (moneda in ('ARS', 'USD')),
  de_nombre text,
  para_nombre text,
  para_contact_id uuid references public.contacts(id) on delete set null,
  mensaje text,
  estado text not null default 'activa' check (estado in ('activa', 'usada', 'anulada')),
  vence_at timestamptz,
  usada_at timestamptz,
  creada_por uuid references public.team_members(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint gift_cards_algo check (monto is not null or (concepto is not null and length(trim(concepto)) > 0)),
  unique (workspace_id, codigo)
);
create unique index if not exists gift_cards_token_idx on public.gift_cards (token);
create index if not exists gift_cards_contact_idx on public.gift_cards (para_contact_id);
create index if not exists gift_cards_creada_por_idx on public.gift_cards (creada_por);
alter table public.gift_cards enable row level security;
comment on table public.gift_cards is 'Gift cards para regalar u otorgar: por un monto (con saldo) o por un concepto (se usa entera). token: /regalo/<token>.';

create table if not exists public.gift_card_movimientos (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  gift_card_id uuid not null references public.gift_cards(id) on delete cascade,
  monto numeric(12,2),
  nota text,
  autor_id uuid references public.team_members(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists gift_card_movimientos_card_idx on public.gift_card_movimientos (gift_card_id, created_at desc);
create index if not exists gift_card_movimientos_ws_idx on public.gift_card_movimientos (workspace_id);
create index if not exists gift_card_movimientos_autor_idx on public.gift_card_movimientos (autor_id);
alter table public.gift_card_movimientos enable row level security;
comment on table public.gift_card_movimientos is 'Cada uso de una gift card.';

revoke all on public.fidelidad_tarjetas, public.fidelidad_movimientos, public.gift_cards, public.gift_card_movimientos from anon, authenticated;

-- Nada de esto se relaciona con datos de otra empresa (0018)
drop trigger if exists misma_empresa on public.fidelidad_tarjetas;
create trigger misma_empresa before insert or update on public.fidelidad_tarjetas
  for each row execute function public.halyon_misma_empresa('contact_id', 'contacts');

drop trigger if exists misma_empresa on public.fidelidad_movimientos;
create trigger misma_empresa before insert or update on public.fidelidad_movimientos
  for each row execute function public.halyon_misma_empresa('tarjeta_id', 'fidelidad_tarjetas', 'appointment_id', 'appointments', 'reservation_id', 'reservations', 'autor_id', 'team_members');

drop trigger if exists misma_empresa on public.gift_cards;
create trigger misma_empresa before insert or update on public.gift_cards
  for each row execute function public.halyon_misma_empresa('para_contact_id', 'contacts', 'creada_por', 'team_members');

drop trigger if exists misma_empresa on public.gift_card_movimientos;
create trigger misma_empresa before insert or update on public.gift_card_movimientos
  for each row execute function public.halyon_misma_empresa('gift_card_id', 'gift_cards', 'autor_id', 'team_members');

/**
 * Suma o resta en una tarjeta, en una sola sentencia. Devuelve la tarjeta.
 * Errores: P0002 no existe · P0001 no alcanza el saldo · 23505 esa visita ya sumó.
 */
create or replace function public.halyon_fidelidad_mover(
  p_tarjeta uuid,
  p_ws uuid,
  p_cantidad integer,
  p_tipo text,
  p_motivo text,
  p_turno uuid,
  p_reserva uuid,
  p_autor uuid
)
returns jsonb
language plpgsql
set search_path = public
as $$
declare
  t public.fidelidad_tarjetas%rowtype;
begin
  select * into t from public.fidelidad_tarjetas where id = p_tarjeta and workspace_id = p_ws for update;
  if not found then
    raise exception 'Tarjeta no encontrada' using errcode = 'P0002';
  end if;
  if p_cantidad is null or p_cantidad = 0 then
    raise exception 'Falta la cantidad' using errcode = 'P0001';
  end if;
  if t.saldo + p_cantidad < 0 then
    raise exception 'No alcanza el saldo de la tarjeta' using errcode = 'P0001';
  end if;
  insert into public.fidelidad_movimientos (workspace_id, tarjeta_id, tipo, cantidad, motivo, appointment_id, reservation_id, autor_id)
  values (p_ws, p_tarjeta, p_tipo, p_cantidad, p_motivo, p_turno, p_reserva, p_autor);
  update public.fidelidad_tarjetas
  set saldo = saldo + p_cantidad,
      ganado = ganado + greatest(p_cantidad, 0),
      canjes = canjes + (case when p_tipo = 'canje' then 1 else 0 end),
      ultima_visita_at = case when p_tipo = 'visita' then now() else ultima_visita_at end,
      updated_at = now()
  where id = p_tarjeta
  returning * into t;
  return to_jsonb(t);
end;
$$;

/**
 * Usa una gift card: con monto, descuenta del saldo (parcial o total); por
 * concepto, se usa entera. Devuelve la gift card.
 * Errores: P0002 no existe · P0001 no está activa, venció o no alcanza.
 */
create or replace function public.halyon_gift_card_usar(
  p_id uuid,
  p_ws uuid,
  p_monto numeric,
  p_nota text,
  p_autor uuid
)
returns jsonb
language plpgsql
set search_path = public
as $$
declare
  g public.gift_cards%rowtype;
begin
  select * into g from public.gift_cards where id = p_id and workspace_id = p_ws for update;
  if not found then
    raise exception 'Gift card no encontrada' using errcode = 'P0002';
  end if;
  if g.estado <> 'activa' then
    raise exception 'Esta gift card ya no está activa' using errcode = 'P0001';
  end if;
  if g.vence_at is not null and g.vence_at < now() then
    raise exception 'Esta gift card venció' using errcode = 'P0001';
  end if;
  if g.monto is null then
    update public.gift_cards set estado = 'usada', usada_at = now(), updated_at = now() where id = p_id returning * into g;
    insert into public.gift_card_movimientos (workspace_id, gift_card_id, monto, nota, autor_id) values (p_ws, p_id, null, p_nota, p_autor);
    return to_jsonb(g);
  end if;
  if p_monto is null or p_monto <= 0 then
    raise exception 'Falta cuánto se usa' using errcode = 'P0001';
  end if;
  if p_monto > g.saldo then
    raise exception 'No alcanza el saldo de la gift card' using errcode = 'P0001';
  end if;
  update public.gift_cards
  set saldo = saldo - p_monto,
      estado = case when saldo - p_monto = 0 then 'usada' else 'activa' end,
      usada_at = case when saldo - p_monto = 0 then now() else usada_at end,
      updated_at = now()
  where id = p_id
  returning * into g;
  insert into public.gift_card_movimientos (workspace_id, gift_card_id, monto, nota, autor_id) values (p_ws, p_id, p_monto, p_nota, p_autor);
  return to_jsonb(g);
end;
$$;

revoke all on function public.halyon_fidelidad_mover(uuid, uuid, integer, text, text, uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.halyon_gift_card_usar(uuid, uuid, numeric, text, uuid) from public, anon, authenticated;

-- ── T5 · Preferencias del cliente ───────────────────────────────────────────
alter table public.contacts add column if not exists preferencias jsonb not null default '{}'::jsonb;
comment on column public.contacts.preferencias is 'Lo que la persona confirmó del cliente: { profesional_id, servicio_id, mesa_id, nota, confirmada_at, confirmada_por }.';
