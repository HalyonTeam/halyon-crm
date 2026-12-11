-- 0097 · Índices de lo nuevo del 13/10 (auditoría del 14/10).
--
-- El asesor de rendimiento de Supabase marcó dos claves foráneas nuevas sin
-- índice: el cupón del turno (0095) y quién creó la promo (0094). Sin índice,
-- borrar un cupón o a una persona del equipo recorre todos los turnos o todas
-- las promos para soltar la referencia. Parciales: solo guardan las filas que
-- tienen el dato, así que pesan poco.
--
-- Se puede correr más de una vez.

create index if not exists appointments_cupon_idx
  on public.appointments (cupon_id)
  where cupon_id is not null;

create index if not exists promociones_creado_por_idx
  on public.promociones (created_by)
  where created_by is not null;
