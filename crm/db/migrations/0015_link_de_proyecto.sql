-- 0015 · Link público del proyecto: qué se muestra y hasta cuándo
-- La empresa elige qué ve su cliente (lo que incluye, la fecha de entrega,
-- su nombre, los datos de la propiedad) y puede ponerle vencimiento.
-- Nunca se muestran notas, montos ni cobros.

alter table public.projects
  add column if not exists share_campos jsonb not null default '{"entregables": true, "entrega": true, "cliente": true, "propiedad": false}',
  add column if not exists share_vence_at timestamptz;

comment on column public.projects.share_campos is 'Qué muestra el link público: entregables, entrega (fecha), cliente (nombre), propiedad (datos de la propiedad).';
comment on column public.projects.share_vence_at is 'Desde cuándo el link público deja de andar (null: no vence).';
