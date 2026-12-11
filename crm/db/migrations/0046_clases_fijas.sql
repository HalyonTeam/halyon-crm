-- 0046 · Clases fijas y planes por semana (CL1) y operar una clase entera
-- (AU-50), Bloque 17 bis de la etapa 5.
--
-- 1. inscripciones_fijas: un alumno anotado todas las semanas en sus clases
--    (por ejemplo, lunes, miércoles y viernes a las 18), sin reservar cada
--    una. Sus días y horas van en inscripciones_fijas_horarios. Estados:
--      pendiente  → la pidió en la página (o por el bot) y el negocio la confirma
--      activa     → confirmada
--      baja       → se dio de baja: ocupa hasta `hasta` y después libera
--      rechazada / cancelada → no ocupa nada
--    Los lugares NO se guardan clase por clase: una inscripción ocupa su lugar
--    en cada clase de sus días entre `desde` y `hasta` (lugar "virtual").
-- 2. Cuando pasa algo en una clase puntual (vino, no vino, avisó que falta, la
--    clase se movió) se guarda un turno común con inscripcion_id y el
--    inicio original de esa clase (inscripcion_inicio). Desde ahí cuenta ese
--    turno y no el lugar virtual. Así "avisó que falta" libera el lugar solo
--    esa vez.
-- 3. clases_sesiones: una clase puntual cancelada o movida entera (AU-50). La
--    clase original deja de ofrecerse y los fijos no ocupan ahí.
-- 4. La regla del cupo de la base (0019/0043) ahora suma los fijos: nunca
--    entra más gente que el cupo, aunque dos pidan a la vez.
-- 5. halyon_fija_guardar: da de alta (o cambia los días de) una inscripción y
--    revisa, con el candado de la empresa, que haya lugar en las próximas
--    semanas de cada día elegido. Si no hay, no guarda nada (23P01).
--
-- Hora: Argentina, UTC-3 todo el año (igual que la API).
-- Se puede correr más de una vez.

create table if not exists public.inscripciones_fijas (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  contact_id uuid references public.contacts(id) on delete set null,
  contact_name_snapshot text,
  contact_phone_snapshot text,
  plan jsonb,
  estado text not null default 'pendiente',
  desde date not null,
  hasta date,
  origen text not null default 'manual',
  notas text,
  motivo text,
  token text not null default md5(gen_random_uuid()::text || clock_timestamp()::text),
  codigo text,
  visto_at timestamptz,
  conversacion_id uuid references public.conversaciones(id) on delete set null,
  whatsapp_at timestamptz,
  aviso_fallo text,
  created_by uuid references public.team_members(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'inscripciones_fijas_estado_check') then
    alter table public.inscripciones_fijas add constraint inscripciones_fijas_estado_check check (estado in ('pendiente', 'activa', 'baja', 'rechazada', 'cancelada'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'inscripciones_fijas_origen_check') then
    alter table public.inscripciones_fijas add constraint inscripciones_fijas_origen_check check (origen in ('manual', 'web', 'whatsapp'));
  end if;
end $$;
create unique index if not exists inscripciones_fijas_token_idx on public.inscripciones_fijas (token);
create index if not exists inscripciones_fijas_ws_idx on public.inscripciones_fijas (workspace_id, estado) where deleted_at is null;
create index if not exists inscripciones_fijas_contact_idx on public.inscripciones_fijas (contact_id);
create index if not exists inscripciones_fijas_codigo_idx on public.inscripciones_fijas (workspace_id, codigo) where codigo is not null;
create index if not exists inscripciones_fijas_sin_ver_idx on public.inscripciones_fijas (workspace_id, created_at) where visto_at is null and deleted_at is null;
create index if not exists inscripciones_fijas_creada_por_idx on public.inscripciones_fijas (created_by);
create index if not exists inscripciones_fijas_conv_idx on public.inscripciones_fijas (conversacion_id);
alter table public.inscripciones_fijas enable row level security;
comment on table public.inscripciones_fijas is 'Clases fijas (CL1, Bloque 17 bis): un alumno anotado todas las semanas en sus días y horas. Ocupa su lugar en cada clase entre desde y hasta. plan: el plan elegido (copia: nombre, veces, precio). token: /fijo/<token> para ver, avisar que falta o darse de baja.';
comment on column public.inscripciones_fijas.hasta is 'Último día que ocupa (la baja libera desde la semana siguiente). null = sin fin.';
comment on column public.inscripciones_fijas.aviso_fallo is 'AU-54: por qué no se le pudo confirmar solo por WhatsApp (null = salió bien o no hizo falta).';

create table if not exists public.inscripciones_fijas_horarios (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  inscripcion_id uuid not null references public.inscripciones_fijas(id) on delete cascade,
  service_id uuid not null references public.services(id) on delete cascade,
  dia smallint not null,
  hora text not null,
  created_at timestamptz not null default now()
);
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'inscripciones_fijas_horarios_dia_check') then
    alter table public.inscripciones_fijas_horarios add constraint inscripciones_fijas_horarios_dia_check check (dia between 0 and 6);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'inscripciones_fijas_horarios_hora_check') then
    alter table public.inscripciones_fijas_horarios add constraint inscripciones_fijas_horarios_hora_check check (hora ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');
  end if;
end $$;
create unique index if not exists inscripciones_fijas_horarios_unico on public.inscripciones_fijas_horarios (inscripcion_id, service_id, dia, hora);
create index if not exists inscripciones_fijas_horarios_clase_idx on public.inscripciones_fijas_horarios (workspace_id, service_id, dia, hora);
create index if not exists inscripciones_fijas_horarios_servicio_idx on public.inscripciones_fijas_horarios (service_id);
alter table public.inscripciones_fijas_horarios enable row level security;
comment on table public.inscripciones_fijas_horarios is 'Los días (0 = domingo) y horas (HH:MM, Argentina) de cada clase fija.';

alter table public.appointments add column if not exists inscripcion_id uuid references public.inscripciones_fijas(id) on delete set null;
alter table public.appointments add column if not exists inscripcion_inicio timestamptz;
comment on column public.appointments.inscripcion_id is 'CL1: este turno es la clase puntual de un alumno fijo (vino, no vino, avisó que falta o se movió la clase).';
comment on column public.appointments.inscripcion_inicio is 'CL1: el inicio original de esa clase fija (si la clase se movió, start_at es el nuevo).';
create unique index if not exists appointments_inscripcion_clase_unica on public.appointments (inscripcion_id, inscripcion_inicio) where inscripcion_id is not null and deleted_at is null;
create index if not exists appointments_inscripcion_idx on public.appointments (inscripcion_id);

create table if not exists public.clases_sesiones (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  service_id uuid not null references public.services(id) on delete cascade,
  inicio timestamptz not null,
  estado text not null,
  nuevo_inicio timestamptz,
  motivo text,
  created_by uuid references public.team_members(id) on delete set null,
  created_at timestamptz not null default now()
);
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'clases_sesiones_estado_check') then
    alter table public.clases_sesiones add constraint clases_sesiones_estado_check check (estado in ('cancelada', 'movida'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'clases_sesiones_movida_check') then
    alter table public.clases_sesiones add constraint clases_sesiones_movida_check check (estado <> 'movida' or nuevo_inicio is not null);
  end if;
end $$;
create unique index if not exists clases_sesiones_unica on public.clases_sesiones (service_id, inicio);
create index if not exists clases_sesiones_ws_idx on public.clases_sesiones (workspace_id, inicio);
create index if not exists clases_sesiones_nuevo_idx on public.clases_sesiones (workspace_id, nuevo_inicio) where nuevo_inicio is not null;
create index if not exists clases_sesiones_creada_por_idx on public.clases_sesiones (created_by);
alter table public.clases_sesiones enable row level security;
comment on table public.clases_sesiones is 'AU-50: una clase puntual cancelada o movida entera (a nuevo_inicio). La original deja de ofrecerse.';

revoke all on public.inscripciones_fijas, public.inscripciones_fijas_horarios, public.clases_sesiones from anon, authenticated;

-- Nada de esto se relaciona con datos de otra empresa (0018)
drop trigger if exists misma_empresa on public.inscripciones_fijas;
create trigger misma_empresa before insert or update on public.inscripciones_fijas
  for each row execute function public.halyon_misma_empresa('contact_id', 'contacts', 'created_by', 'team_members', 'conversacion_id', 'conversaciones');
drop trigger if exists misma_empresa on public.inscripciones_fijas_horarios;
create trigger misma_empresa before insert or update on public.inscripciones_fijas_horarios
  for each row execute function public.halyon_misma_empresa('inscripcion_id', 'inscripciones_fijas', 'service_id', 'services');
drop trigger if exists misma_empresa on public.clases_sesiones;
create trigger misma_empresa before insert or update on public.clases_sesiones
  for each row execute function public.halyon_misma_empresa('service_id', 'services', 'created_by', 'team_members');
drop trigger if exists misma_empresa on public.appointments;
create trigger misma_empresa before insert or update on public.appointments
  for each row execute function public.halyon_misma_empresa('contact_id', 'contacts', 'service_id', 'services', 'staff_member_id', 'staff_members', 'created_by', 'team_members', 'inscripcion_id', 'inscripciones_fijas');

/**
 * Cuántos alumnos fijos ocupan su lugar (virtual) en esa clase: los de ese
 * día y hora, con la inscripción vigente ese día, que no tienen ya un turno
 * propio para esa clase y si la clase no se canceló ni se movió.
 * p_ignorar: una inscripción que no se cuenta (la del turno que se guarda).
 */
create or replace function public.halyon_fijos_en(p_ws uuid, p_servicio uuid, p_inicio timestamptz, p_ignorar uuid default null)
returns integer
language sql
stable
set search_path = public
as $$
  with local as (select (p_inicio at time zone 'UTC') - interval '3 hours' as t)
  select count(*)::int
  from public.inscripciones_fijas_horarios h
  join public.inscripciones_fijas i on i.id = h.inscripcion_id
  cross join local
  where h.workspace_id = p_ws
    and h.service_id = p_servicio
    and h.dia = extract(dow from local.t)::int
    and h.hora = to_char(local.t, 'HH24:MI')
    and i.deleted_at is null
    and i.estado in ('pendiente', 'activa', 'baja')
    and i.desde <= local.t::date
    and (i.hasta is null or local.t::date <= i.hasta)
    and (p_ignorar is null or i.id <> p_ignorar)
    and not exists (select 1 from public.appointments a where a.inscripcion_id = i.id and a.inscripcion_inicio = p_inicio and a.deleted_at is null)
    and not exists (select 1 from public.clases_sesiones s where s.service_id = p_servicio and s.inicio = p_inicio);
$$;

revoke all on function public.halyon_fijos_en(uuid, uuid, timestamptz, uuid) from public, anon, authenticated;

-- La regla del cupo (0043) ahora cuenta también a los fijos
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

  -- Clase: entran hasta `cupo` personas en el mismo horario, contando a los fijos (CL1)
  if coalesce(cupo_clase, 1) > 1 then
    select count(*) into anotados
    from public.appointments a
    where a.workspace_id = new.workspace_id
      and a.id <> new.id
      and a.deleted_at is null
      and (a.status = any (ocupa) or a.status in ('completed', 'no_show'))
      and a.service_id = new.service_id
      and tstzrange(a.start_at, a.end_at, '[)') && tstzrange(new.start_at, new.end_at, '[)');
    anotados := anotados + public.halyon_fijos_en(new.workspace_id, new.service_id, new.start_at, new.inscripcion_id);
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

/**
 * Da de alta una inscripción fija (p_id null) o le cambia los días y horas
 * (p_id), y revisa que haya lugar: en cada día elegido, en las próximas
 * p_semanas clases (desde hoy o desde que empieza), los anotados más los
 * fijos (con esta) no pueden pasar el cupo. Si no hay lugar, no guarda nada
 * y tira 23P01 con el día y la hora. Devuelve el id.
 *
 * p_datos (alta): contact_id, contact_name_snapshot, contact_phone_snapshot,
 *   plan, estado, desde, origen, notas, codigo, visto (bool), created_by.
 * p_datos (cambio): plan (opcional).
 * p_horarios: [{ service_id, dia, hora }].
 */
create or replace function public.halyon_fija_guardar(p_ws uuid, p_id uuid, p_datos jsonb, p_horarios jsonb, p_semanas integer default 12)
returns uuid
language plpgsql
set search_path = public
as $$
declare
  v_id uuid := p_id;
  v_desde date;
  v_hasta date;
  hoy date := ((now() at time zone 'UTC') - interval '3 hours')::date;
  h record;
  srv record;
  d date;
  k integer;
  ini timestamptz;
  fin timestamptz;
  n integer;
begin
  perform pg_advisory_xact_lock(hashtext('halyon-turnos:' || p_ws::text));

  if jsonb_typeof(p_horarios) <> 'array' or jsonb_array_length(p_horarios) = 0 then
    raise exception 'Elegí al menos un día y horario' using errcode = 'P0001';
  end if;

  if v_id is null then
    insert into public.inscripciones_fijas (workspace_id, contact_id, contact_name_snapshot, contact_phone_snapshot, plan, estado, desde, origen, notas, codigo, visto_at, created_by)
    values (
      p_ws,
      nullif(p_datos->>'contact_id', '')::uuid,
      p_datos->>'contact_name_snapshot',
      p_datos->>'contact_phone_snapshot',
      case when jsonb_typeof(p_datos->'plan') = 'object' then p_datos->'plan' else null end,
      coalesce(p_datos->>'estado', 'pendiente'),
      coalesce(nullif(p_datos->>'desde', '')::date, hoy),
      coalesce(p_datos->>'origen', 'manual'),
      nullif(p_datos->>'notas', ''),
      nullif(p_datos->>'codigo', ''),
      case when coalesce((p_datos->>'visto')::boolean, false) then now() else null end,
      nullif(p_datos->>'created_by', '')::uuid
    )
    returning id into v_id;
  else
    perform 1 from public.inscripciones_fijas where id = v_id and workspace_id = p_ws and deleted_at is null and estado in ('pendiente', 'activa');
    if not found then
      raise exception 'Esa inscripción no está vigente' using errcode = 'P0002';
    end if;
    update public.inscripciones_fijas
    set plan = case when p_datos ? 'plan' then (case when jsonb_typeof(p_datos->'plan') = 'object' then p_datos->'plan' else null end) else plan end,
        updated_at = now()
    where id = v_id;
    delete from public.inscripciones_fijas_horarios where inscripcion_id = v_id;
  end if;

  for h in select (x->>'service_id')::uuid as service_id, (x->>'dia')::smallint as dia, x->>'hora' as hora from jsonb_array_elements(p_horarios) x loop
    select id, cupo, duration_minutes into srv from public.services where id = h.service_id and workspace_id = p_ws and deleted_at is null;
    if not found or coalesce(srv.cupo, 1) <= 1 then
      raise exception 'Ese horario no es de una clase' using errcode = 'P0001';
    end if;
    insert into public.inscripciones_fijas_horarios (workspace_id, inscripcion_id, service_id, dia, hora) values (p_ws, v_id, h.service_id, h.dia, h.hora);
  end loop;

  select desde, hasta into v_desde, v_hasta from public.inscripciones_fijas where id = v_id;
  v_desde := greatest(v_desde, hoy);

  for h in select fh.service_id, fh.dia, fh.hora, s.cupo, s.duration_minutes from public.inscripciones_fijas_horarios fh join public.services s on s.id = fh.service_id where fh.inscripcion_id = v_id loop
    d := v_desde + ((h.dia - extract(dow from v_desde)::int + 7) % 7);
    for k in 0 .. greatest(p_semanas, 1) - 1 loop
      exit when v_hasta is not null and d > v_hasta;
      ini := ((d + h.hora::time) + interval '3 hours') at time zone 'UTC';
      fin := ini + make_interval(mins => greatest(5, coalesce(h.duration_minutes, 60)));
      select count(*) into n
      from public.appointments a
      where a.workspace_id = p_ws
        and a.deleted_at is null
        and a.service_id = h.service_id
        and (a.status in ('requested', 'pending_confirmation', 'confirmed', 'reschedule_requested', 'human_required', 'completed', 'no_show'))
        and tstzrange(a.start_at, a.end_at, '[)') && tstzrange(ini, fin, '[)');
      n := n + public.halyon_fijos_en(p_ws, h.service_id, ini, null);
      if n > h.cupo then
        raise exception 'No hay lugar fijo el % a las % (% de %)', to_char(d, 'DD/MM'), h.hora, n - 1, h.cupo
          using errcode = '23P01', detail = h.service_id::text || '|' || h.dia::text || '|' || h.hora;
      end if;
      d := d + 7;
    end loop;
  end loop;

  return v_id;
end;
$$;

revoke all on function public.halyon_fija_guardar(uuid, uuid, jsonb, jsonb, integer) from public, anon, authenticated;
