-- 0060 · Índices para que la base aguante muchos clientes (revisión del 05/10/2026,
-- docs/PENDIENTES.md §5 ter). Cada uno sigue un filtro y un orden que la API usa
-- seguido; los que ya existían no se repiten.
--
-- Van sin "concurrently" porque las migraciones corren en una transacción. Con
-- la base chica de hoy tardan un instante. Se puede correr más de una vez.

-- El recordatorio de turnos, cada minuto y sobre todas las empresas
-- (services/recordatorio-turnos.js): solo los que faltan recordar, por fecha.
create index if not exists appointments_por_recordar_idx on public.appointments (start_at)
  where deleted_at is null and recordado_at is null and recordatorio_estado is null;

-- Mensajes recibidos o enviados de una empresa por fecha: Hoy (por día),
-- Super Admin (consumo del mes) y los números. El que había tiene waba_phone en el medio.
create index if not exists mensajes_ws_direccion_creado_idx on public.mensajes (workspace_id, direction, created_at desc);
create index if not exists mensajes_ws_direccion_enviado_idx on public.mensajes (workspace_id, direction, sent_at);

-- Contactos: la lista (los más nuevos primero) y buscar por teléfono, que hace
-- cada mensaje que entra.
create index if not exists contacts_ws_creado_idx on public.contacts (workspace_id, created_at desc) where deleted_at is null;
create index if not exists contacts_ws_telefono_idx on public.contacts (workspace_id, phone) where deleted_at is null;

-- Oportunidades por actualización y tareas por vencimiento, de cada empresa.
create index if not exists leads_ws_actualizado_idx on public.leads (workspace_id, updated_at desc) where deleted_at is null;
create index if not exists tasks_ws_vence_idx on public.tasks (workspace_id, due_date) where deleted_at is null;

-- Claves foráneas sin índice que marca el asesor de Supabase (pesan al borrar).
create index if not exists appointments_conversacion_idx on public.appointments (conversacion_id) where conversacion_id is not null;
create index if not exists reservations_conversacion_idx on public.reservations (conversacion_id) where conversacion_id is not null;
create index if not exists registros_workspace_idx on public.registros (workspace_id);
create index if not exists dispositivos_push_workspace_idx on public.dispositivos_push (workspace_id);
