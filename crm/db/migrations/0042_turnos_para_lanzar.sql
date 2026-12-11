-- 0042 · Turnos y Clases para lanzar (Bloque 15 de la etapa 5).
--
--  T11/T12 Lo que entra se ve en vivo y con un contador: `visto_at` en turnos
--     y reservas. Lo que carga el equipo nace visto; lo que entra por la
--     página pública o por el bot queda "sin ver" hasta que alguien lo mira.
--     Lo que ya estaba se da por visto (no aparece todo como nuevo).
--  T15 Todo pasa por WhatsApp: al terminar de reservar en la página, el
--     cliente manda un WhatsApp con el mensaje ya escrito y un código corto
--     (`codigo`). Cuando llega, el turno o la reserva queda unido a su charla
--     (`conversacion_id`) y se le confirma (`whatsapp_at`).
--  T1 El tipo de negocio (de a uno, clases, mesas) se elige al registrarse:
--     `registros.tipo_negocio`.
-- Se puede correr más de una vez.

alter table public.appointments add column if not exists visto_at timestamptz;
alter table public.appointments add column if not exists codigo text;
alter table public.appointments add column if not exists conversacion_id uuid references public.conversaciones(id) on delete set null;
alter table public.appointments add column if not exists whatsapp_at timestamptz;

alter table public.reservations add column if not exists visto_at timestamptz;
alter table public.reservations add column if not exists codigo text;
alter table public.reservations add column if not exists conversacion_id uuid references public.conversaciones(id) on delete set null;
alter table public.reservations add column if not exists whatsapp_at timestamptz;

comment on column public.appointments.visto_at is 'Cuándo lo vio alguien del equipo. null = entró (página o bot) y nadie lo miró todavía (contador del menú).';
comment on column public.appointments.codigo is 'Código corto (T-XXXXXX) del mensaje de WhatsApp que manda el cliente al terminar de reservar en la página.';
comment on column public.appointments.conversacion_id is 'La charla de WhatsApp unida a este turno (llegó el mensaje con su código).';
comment on column public.appointments.whatsapp_at is 'Cuándo se le confirmó por WhatsApp (dentro de las 24 h, sin plantilla).';
comment on column public.reservations.visto_at is 'Cuándo la vio alguien del equipo. null = entró (página o bot) y nadie la miró todavía.';
comment on column public.reservations.codigo is 'Código corto (R-XXXXXX) del mensaje de WhatsApp que manda el cliente al terminar de reservar en la página.';
comment on column public.reservations.conversacion_id is 'La charla de WhatsApp unida a esta reserva.';
comment on column public.reservations.whatsapp_at is 'Cuándo se le confirmó por WhatsApp.';

-- Lo que ya estaba cargado no es "nuevo"
update public.appointments set visto_at = coalesce(created_at, now()) where visto_at is null;
update public.reservations set visto_at = coalesce(created_at, now()) where visto_at is null;

create index if not exists appointments_sin_ver_idx on public.appointments (workspace_id, created_at) where visto_at is null and deleted_at is null;
create index if not exists reservations_sin_ver_idx on public.reservations (workspace_id, created_at) where visto_at is null and deleted_at is null;
create index if not exists appointments_codigo_idx on public.appointments (workspace_id, codigo) where codigo is not null;
create index if not exists reservations_codigo_idx on public.reservations (workspace_id, codigo) where codigo is not null;

alter table public.registros add column if not exists tipo_negocio text;
alter table public.registros drop constraint if exists registros_tipo_negocio_check;
alter table public.registros add constraint registros_tipo_negocio_check check (tipo_negocio is null or tipo_negocio in ('servicios', 'clases', 'gastronomia'));
comment on column public.registros.tipo_negocio is 'Turnos: de a uno (servicios), clases con cupo (clases) o mesas (gastronomia). Solo si el rubro es turnos.';
