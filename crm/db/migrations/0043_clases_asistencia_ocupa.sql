-- 0043 · Clases: tomar asistencia no libera el lugar (arreglo AU-39, Bloque 15).
--
-- En una clase, marcar que el alumno vino (completed) o que no vino
-- (no_show) no le devuelve el lugar a la clase: sigue contando para el cupo.
-- Antes, con la clase llena, al tomar asistencia se podía anotar a otra
-- persona. Los turnos de a uno no cambian (atendido o ausente ya pasó).
-- Se puede correr más de una vez.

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
      and (a.status = any (ocupa) or a.status in ('completed', 'no_show'))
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
