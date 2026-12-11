-- 0007 · Recordatorios de tareas y reuniones
-- La API avisa en la campana (y por mail si hay casilla) unos minutos antes
-- de que venza una tarea o empiece una reunión. Estas columnas marcan que el
-- aviso ya salió, para no repetirlo.

alter table public.tasks add column if not exists recordada_at timestamptz;
comment on column public.tasks.recordada_at is 'Cuándo se avisó que la tarea está por vencer (null: todavía no).';

alter table public.reuniones add column if not exists recordada_at timestamptz;
comment on column public.reuniones.recordada_at is 'Cuándo se avisó que la reunión está por empezar (null: todavía no).';

-- Para buscar rápido lo que hay que recordar
create index if not exists tasks_por_recordar_idx on public.tasks (due_date)
  where deleted_at is null and recordada_at is null and status <> 'hecho';
create index if not exists reuniones_por_recordar_idx on public.reuniones (inicio)
  where deleted_at is null and recordada_at is null and estado = 'agendada';
