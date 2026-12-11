-- 0047 · Fidelización sin dobles ni negativos y avisos leídos por persona
-- (Bloque 17 bis de la etapa 5).
--
-- AU-59  Canje y uso de gift card con número de operación: si se pierde la
--        respuesta y se reintenta (o dos lo hacen a la vez) con el mismo
--        número, no se descuenta dos veces.
-- AU-62  Corregir un "vino" puesto por error (decisión de Maxi, 29/09): si el
--        premio todavía no se usó, se descuenta lo que sumó esa visita; si ya
--        se canjeó un premio después, se respeta y el comercio se hace cargo.
--        La tarjeta nunca queda en negativo y en el historial queda la
--        corrección (tipo 'correccion', que puede ser 0). La visita corregida
--        queda anulada: si después se vuelve a marcar "vino", suma de nuevo.
-- AU-51/52 "Listo, ya los vi" (lo que entra) y cerrar la campana marcan solo
--        para quien los vio: notificaciones_leidas por persona y
--        team_members.entrantes_vistos_at.
-- AU-54  Si falla la confirmación automática por WhatsApp de un turno o una
--        reserva, queda a la vista (aviso_fallo).
-- Se puede correr más de una vez.

-- ── AU-59 y AU-62 · movimientos ─────────────────────────────────────────────
alter table public.fidelidad_movimientos add column if not exists operacion uuid;
alter table public.fidelidad_movimientos add column if not exists anulado_at timestamptz;
comment on column public.fidelidad_movimientos.operacion is 'AU-59: número de operación que manda la pantalla. Con el mismo número no se repite el movimiento.';
comment on column public.fidelidad_movimientos.anulado_at is 'AU-62: la visita se corrigió (no vino). Queda en el historial pero ya no cuenta como visita de ese turno.';
create unique index if not exists fidelidad_movimientos_operacion_unica on public.fidelidad_movimientos (workspace_id, operacion) where operacion is not null;

alter table public.fidelidad_movimientos drop constraint if exists fidelidad_movimientos_tipo_check;
alter table public.fidelidad_movimientos add constraint fidelidad_movimientos_tipo_check check (tipo in ('visita', 'ajuste', 'canje', 'correccion'));
alter table public.fidelidad_movimientos drop constraint if exists fidelidad_movimientos_cantidad_check;
alter table public.fidelidad_movimientos add constraint fidelidad_movimientos_cantidad_check check (cantidad <> 0 or tipo = 'correccion');

-- Una visita suma una sola vez por turno o reserva, salvo que se haya corregido
drop index if exists public.fidelidad_movimientos_turno_unico;
create unique index fidelidad_movimientos_turno_unico on public.fidelidad_movimientos (appointment_id) where appointment_id is not null and tipo = 'visita' and anulado_at is null;
drop index if exists public.fidelidad_movimientos_reserva_unica;
create unique index fidelidad_movimientos_reserva_unica on public.fidelidad_movimientos (reservation_id) where reservation_id is not null and tipo = 'visita' and anulado_at is null;

alter table public.gift_card_movimientos add column if not exists operacion uuid;
comment on column public.gift_card_movimientos.operacion is 'AU-59: número de operación que manda la pantalla. Con el mismo número no se descuenta dos veces.';
create unique index if not exists gift_card_movimientos_operacion_unica on public.gift_card_movimientos (workspace_id, operacion) where operacion is not null;

/**
 * Suma o resta en una tarjeta, en una sola sentencia. Devuelve la tarjeta.
 * p_operacion (AU-59): si ya hubo un movimiento con ese número, no hace nada
 * y devuelve la tarjeta como está, con "repetido": true.
 * Errores: P0002 no existe · P0001 no alcanza el saldo · 23505 esa visita ya sumó.
 */
drop function if exists public.halyon_fidelidad_mover(uuid, uuid, integer, text, text, uuid, uuid, uuid);
create or replace function public.halyon_fidelidad_mover(
  p_tarjeta uuid,
  p_ws uuid,
  p_cantidad integer,
  p_tipo text,
  p_motivo text,
  p_turno uuid,
  p_reserva uuid,
  p_autor uuid,
  p_operacion uuid default null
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
  if p_operacion is not null and exists (select 1 from public.fidelidad_movimientos where workspace_id = p_ws and operacion = p_operacion) then
    return to_jsonb(t) || jsonb_build_object('repetido', true);
  end if;
  if p_cantidad is null or p_cantidad = 0 then
    raise exception 'Falta la cantidad' using errcode = 'P0001';
  end if;
  if t.saldo + p_cantidad < 0 then
    raise exception 'No alcanza el saldo de la tarjeta' using errcode = 'P0001';
  end if;
  insert into public.fidelidad_movimientos (workspace_id, tarjeta_id, tipo, cantidad, motivo, appointment_id, reservation_id, autor_id, operacion)
  values (p_ws, p_tarjeta, p_tipo, p_cantidad, p_motivo, p_turno, p_reserva, p_autor, p_operacion);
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
 * p_operacion (AU-59): si ya se usó con ese número, no descuenta de nuevo y
 * devuelve la gift card como está, con "repetido": true.
 * Errores: P0002 no existe · P0001 no está activa, venció o no alcanza.
 */
drop function if exists public.halyon_gift_card_usar(uuid, uuid, numeric, text, uuid);
create or replace function public.halyon_gift_card_usar(
  p_id uuid,
  p_ws uuid,
  p_monto numeric,
  p_nota text,
  p_autor uuid,
  p_operacion uuid default null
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
  if p_operacion is not null and exists (select 1 from public.gift_card_movimientos where workspace_id = p_ws and operacion = p_operacion) then
    return to_jsonb(g) || jsonb_build_object('repetido', true);
  end if;
  if g.estado <> 'activa' then
    raise exception 'Esta gift card ya no está activa' using errcode = 'P0001';
  end if;
  if g.vence_at is not null and g.vence_at < now() then
    raise exception 'Esta gift card venció' using errcode = 'P0001';
  end if;
  if g.monto is null then
    update public.gift_cards set estado = 'usada', usada_at = now(), updated_at = now() where id = p_id returning * into g;
    insert into public.gift_card_movimientos (workspace_id, gift_card_id, monto, nota, autor_id, operacion) values (p_ws, p_id, null, p_nota, p_autor, p_operacion);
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
  insert into public.gift_card_movimientos (workspace_id, gift_card_id, monto, nota, autor_id, operacion) values (p_ws, p_id, p_monto, p_nota, p_autor, p_operacion);
  return to_jsonb(g);
end;
$$;

/**
 * AU-62: corrige la visita de un turno o una reserva (se marcó "vino" por
 * error). Si después de esa visita no se canjeó ningún premio, descuenta lo
 * que sumó (sin pasar de cero). Si ya se canjeó, no descuenta: el comercio se
 * hace cargo. Siempre deja la corrección en el historial y anula la visita.
 * Devuelve null si esa visita no había sumado (o ya se corrigió), o
 * { tarjeta, sumado, descontado, premio_usado }.
 */
create or replace function public.halyon_fidelidad_corregir(p_ws uuid, p_turno uuid, p_reserva uuid, p_autor uuid, p_motivo text)
returns jsonb
language plpgsql
set search_path = public
as $$
declare
  m public.fidelidad_movimientos%rowtype;
  t public.fidelidad_tarjetas%rowtype;
  canjeado boolean;
  resta integer;
begin
  select * into m from public.fidelidad_movimientos
  where workspace_id = p_ws and tipo = 'visita' and anulado_at is null
    and ((p_turno is not null and appointment_id = p_turno) or (p_reserva is not null and reservation_id = p_reserva))
  order by created_at desc
  limit 1;
  if not found then
    return null;
  end if;
  select * into t from public.fidelidad_tarjetas where id = m.tarjeta_id and workspace_id = p_ws for update;
  if not found then
    return null;
  end if;
  -- Volver a mirar con la tarjeta tomada: otro pedido a la vez pudo haberla corregido
  perform 1 from public.fidelidad_movimientos where id = m.id and anulado_at is null;
  if not found then
    return null;
  end if;
  select exists (select 1 from public.fidelidad_movimientos where tarjeta_id = t.id and tipo = 'canje' and created_at >= m.created_at and id <> m.id) into canjeado;
  resta := case when canjeado then 0 else least(m.cantidad, t.saldo) end;
  update public.fidelidad_movimientos set anulado_at = now() where id = m.id;
  insert into public.fidelidad_movimientos (workspace_id, tarjeta_id, tipo, cantidad, motivo, appointment_id, reservation_id, autor_id)
  values (
    p_ws, t.id, 'correccion', -resta,
    coalesce(p_motivo, case when canjeado then 'Corrección: no vino (el premio ya se había usado, el comercio se hace cargo)' else 'Corrección: no vino' end),
    m.appointment_id, m.reservation_id, p_autor
  );
  update public.fidelidad_tarjetas
  set saldo = saldo - resta,
      ganado = greatest(0, ganado - m.cantidad),
      updated_at = now()
  where id = t.id
  returning * into t;
  return jsonb_build_object('tarjeta', to_jsonb(t), 'sumado', m.cantidad, 'descontado', resta, 'premio_usado', canjeado);
end;
$$;

revoke all on function public.halyon_fidelidad_mover(uuid, uuid, integer, text, text, uuid, uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.halyon_gift_card_usar(uuid, uuid, numeric, text, uuid, uuid) from public, anon, authenticated;
revoke all on function public.halyon_fidelidad_corregir(uuid, uuid, uuid, uuid, text) from public, anon, authenticated;

-- ── AU-51 y AU-52 · leídos por persona ──────────────────────────────────────
create table if not exists public.notificaciones_leidas (
  notificacion_id uuid not null references public.notificaciones(id) on delete cascade,
  member_id uuid not null references public.team_members(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  leida_at timestamptz not null default now(),
  primary key (notificacion_id, member_id)
);
create index if not exists notificaciones_leidas_member_idx on public.notificaciones_leidas (member_id);
create index if not exists notificaciones_leidas_ws_idx on public.notificaciones_leidas (workspace_id);
alter table public.notificaciones_leidas enable row level security;
revoke all on public.notificaciones_leidas from anon, authenticated;
comment on table public.notificaciones_leidas is 'AU-52: qué avisos de la campana leyó cada persona (cerrar la campana marca solo para quien los vio). notificaciones.leida_at queda para los avisos viejos.';

drop trigger if exists misma_empresa on public.notificaciones_leidas;
create trigger misma_empresa before insert or update on public.notificaciones_leidas
  for each row execute function public.halyon_misma_empresa('member_id', 'team_members', 'notificacion_id', 'notificaciones');

alter table public.team_members add column if not exists entrantes_vistos_at timestamptz;
comment on column public.team_members.entrantes_vistos_at is 'AU-51: hasta cuándo esta persona vio lo que entró (tocó "Listo, ya los vi"). El contador de cada uno cuenta lo que entró después.';

-- ── AU-54 · confirmación automática que falló, a la vista ──────────────────
alter table public.appointments add column if not exists aviso_fallo text;
alter table public.reservations add column if not exists aviso_fallo text;
comment on column public.appointments.aviso_fallo is 'AU-54: por qué no se le pudo confirmar solo por WhatsApp (null = salió bien o no hizo falta).';
comment on column public.reservations.aviso_fallo is 'AU-54: por qué no se le pudo confirmar solo por WhatsApp (null = salió bien o no hizo falta).';
