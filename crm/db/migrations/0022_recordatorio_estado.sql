-- 0022 · Estado del recordatorio de cada turno (SA-09).
--
-- Antes el turno se marcaba "recordado" antes de mandar: si WhatsApp o el mail
-- fallaban, no se reintentaba y nadie se enteraba; y si no había por dónde
-- avisarle al cliente, tampoco se veía. Ahora recordado_at se pone solo cuando
-- salió, y estas columnas dicen qué pasó.

alter table public.appointments
  add column if not exists recordatorio_estado text check (recordatorio_estado in ('enviado', 'sin_canal', 'fallo')),
  add column if not exists recordatorio_detalle text;

comment on column public.appointments.recordatorio_estado is 'enviado (salió), sin_canal (no hay WhatsApp ni mail propio para avisar) o fallo (no se pudo; ver detalle).';
