-- 0011 · Turnos (plantilla Turnos)
-- Los servicios pasan a ser lo único que se reserva: cada uno tiene su link
-- (slug) y se puede sacar turno online o no. Los horarios de atención son de
-- la empresa (workspaces.config.turnos) y cada persona del equipo puede tener
-- los suyos (staff_members.working_hours). Los "tipos de evento" viejos se
-- copian a servicios; sus tablas quedan sin uso (no se borran).
-- Cada turno tiene un código para que el cliente lo vea o lo cancele.

alter table public.services
  add column if not exists slug text,
  add column if not exists reserva_online boolean not null default true;

comment on column public.services.slug is 'Parte final del link para sacar turno: /reservar/<empresa>/<servicio>.';
comment on column public.services.reserva_online is 'Si aparece en la página pública para sacar turno.';

-- Slug a partir del nombre (sin tildes, en minúscula, con guiones)
create or replace function pg_temp.slug_de(t text) returns text language sql immutable as $$
  select coalesce(nullif(trim(both '-' from regexp_replace(lower(translate(coalesce(t, ''), 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunaeiouun')), '[^a-z0-9]+', '-', 'g')), ''), 'servicio')
$$;

-- Tipos de evento viejos → servicios (si no hay uno con el mismo nombre o link)
insert into public.services (workspace_id, name, description, duration_minutes, price, currency, color, active, slug, reserva_online)
select e.workspace_id, e.name, e.description, coalesce(e.duration_minutes, 30), e.price, coalesce(e.currency, 'ARS'), e.color, coalesce(e.active, true), pg_temp.slug_de(e.slug), true
from public.event_types e
where not exists (
  select 1 from public.services s
  where s.workspace_id = e.workspace_id and s.deleted_at is null
    and (lower(s.name) = lower(e.name) or s.slug = pg_temp.slug_de(e.slug))
);

-- Link para los servicios que no tienen (repetidos: -2, -3…)
with nuevos as (
  select id, pg_temp.slug_de(name) as base,
         row_number() over (partition by workspace_id, pg_temp.slug_de(name) order by created_at, id) as n
  from public.services
  where slug is null
)
update public.services s
set slug = case when nuevos.n = 1 then nuevos.base else nuevos.base || '-' || nuevos.n end
from nuevos
where s.id = nuevos.id;

create unique index if not exists services_slug_unico
  on public.services (workspace_id, slug) where deleted_at is null;

-- Turnos: código para el link del cliente y marca del recordatorio al equipo
alter table public.appointments
  add column if not exists token text,
  add column if not exists recordado_at timestamptz;

create unique index if not exists appointments_token_unico on public.appointments (token) where token is not null;

comment on column public.appointments.token is 'Código del link /turno/<token> para que el cliente vea o cancele su turno.';
comment on column public.appointments.recordado_at is 'Cuándo se avisó al equipo que el turno está por empezar.';

create index if not exists appointments_ws_inicio on public.appointments (workspace_id, start_at) where deleted_at is null;
