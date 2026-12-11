-- 0057 · Clases con profe asignado (pendiente de la revisión 4 §3).
--
-- La restricción vieja appointments_no_overlap_per_staff (de la base inicial)
-- no deja dos turnos de la misma persona en el mismo horario. En una clase con
-- profe, el segundo alumno anotado chocaba con el primero y fallaba: por eso
-- las clases iban sin profe.
--
-- Desde la 0019 (y la 0046 para las clases) el trigger halyon_turno_sin_choque
-- ya cuida todo: los turnos de una persona no se pisan y una clase admite
-- hasta su cupo (contando a los fijos). La restricción vieja sobra y se saca.
-- También dejaba de lado el sobreturno a propósito (la API le sacaba la persona
-- para poder guardarlo).

alter table public.appointments drop constraint if exists appointments_no_overlap_per_staff;
