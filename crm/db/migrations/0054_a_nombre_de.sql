-- 0054 · Turno o reserva a nombre de otra persona (CV-22), 03/10.
--
-- Cuando alguien pide un turno o una reserva para otra persona ("es para
-- Marcos"), se guarda para quién es. El contacto sigue siendo el que lo pidió:
-- su número es el de los avisos y recordatorios.
--
-- Se puede correr más de una vez. La API anterior no usa estas columnas.

alter table public.appointments add column if not exists a_nombre_de text;
comment on column public.appointments.a_nombre_de is 'CV-22: para quién es el turno, si no es el contacto que lo pidió.';

alter table public.reservations add column if not exists a_nombre_de text;
comment on column public.reservations.a_nombre_de is 'CV-22: para quién es la reserva, si no es el contacto que la pidió.';
