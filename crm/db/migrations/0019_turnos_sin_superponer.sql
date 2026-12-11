-- 0019 · Turnos: nunca dos en el mismo horario (SA-10).
--
-- La restricción appointments_no_overlap_per_staff solo cuida los turnos con
-- persona asignada. Los negocios sin equipo (staff_member_id null) no tenían
-- ninguna defensa en la base: reactivar un turno cancelado, mover dos a la vez
-- al último lugar o dos reservas simultáneas podían dejar dos confirmados.
--
-- Regla (la misma que calcula los horarios libres en la API):
--   - un turno sin persona ocupa el horario para todos;
--   - un turno con persona choca con los de esa persona y con los sin persona.
-- El sobreturno manual se permite solo si se marca a propósito (sobreturno = true).
--
-- El trigger toma un candado por empresa durante la transacción, así dos
-- pedidos a la vez se revisan uno después del otro (sin carreras).

alter table public.appointments add column if not exists sobreturno boolean not null default false;
comment on column public.appointments.sobreturno is 'Turno cargado a propósito encima de otro (forzar). No se revisa el choque.';

create or replace function public.halyon_turno_sin_choque()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  ocupa constant appointment_status[] := array['requested', 'pending_confirmation', 'confirmed', 'reschedule_requested', 'human_required']::appointment_status[];
  choca uuid;
begin
  if new.deleted_at is not null or new.sobreturno or not (new.status = any (ocupa)) then
    return new;
  end if;
  if tg_op = 'UPDATE'
     and old.deleted_at is null
     and old.status = any (ocupa)
     and old.start_at = new.start_at and old.end_at = new.end_at
     and old.staff_member_id is not distinct from new.staff_member_id
     and not old.sobreturno then
    return new; -- no cambió nada que pueda chocar
  end if;

  perform pg_advisory_xact_lock(hashtext('halyon-turnos:' || new.workspace_id::text));

  select a.id into choca
  from public.appointments a
  where a.workspace_id = new.workspace_id
    and a.id <> new.id
    and a.deleted_at is null
    and a.status = any (ocupa)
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

create trigger turno_sin_choque before insert or update on public.appointments
  for each row execute function public.halyon_turno_sin_choque();
