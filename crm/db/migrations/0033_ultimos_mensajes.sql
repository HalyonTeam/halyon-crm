-- 0033 · Salud de los canales (SA-8, FB-G15): el último mensaje recibido y
-- enviado de cada cuenta, para todas las empresas de una vez (Super Admin →
-- Canales) sin traer los mensajes. Con un índice por empresa, cuenta y
-- dirección para que sea rápido.

create index if not exists mensajes_cuenta_direccion_idx
  on public.mensajes (workspace_id, waba_phone, direction, created_at desc);

create or replace function public.halyon_ultimos_mensajes_por_cuenta(p_direccion text)
returns table (workspace_id uuid, clave text, ultimo timestamptz)
language sql
stable
set search_path = public
as $$
  select m.workspace_id, m.waba_phone as clave, max(m.created_at) as ultimo
  from public.mensajes m
  where m.direction::text = p_direccion and m.waba_phone is not null
  group by m.workspace_id, m.waba_phone;
$$;

revoke all on function public.halyon_ultimos_mensajes_por_cuenta(text) from public, anon, authenticated;
