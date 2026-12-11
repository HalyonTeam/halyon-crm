-- 0020 · Tope de IA estricto (SA-05).
--
-- Antes: la API sumaba el gasto del mes en memoria (con una caché de 30 s y
-- como mucho 1.000 filas) y recién después de la llamada anotaba el costo.
-- Diez pedidos a la vez pasaban todos, y si la base fallaba contaba cero.
--
-- Ahora cada llamada RESERVA antes, en la base y con candado por empresa, el
-- costo máximo que puede tener (una fila de agent_runs "en curso" con ese
-- máximo). Si no entra en el tope, no se llama al modelo. Después se ajusta
-- la fila al costo real. Si la API se cae en el medio, queda el máximo: el
-- gasto nunca se cuenta de menos.

create index if not exists agent_runs_ws_fecha_idx on public.agent_runs (workspace_id, created_at);

-- Gasto de una empresa desde una fecha (suma en la base, sin límite de filas).
create or replace function public.halyon_ia_gastado(p_ws uuid, p_desde timestamptz)
returns numeric
language sql
stable
set search_path = public
as $$
  select coalesce(sum(estimated_cost_usd), 0)::numeric
  from public.agent_runs
  where workspace_id = p_ws and created_at >= p_desde;
$$;

-- Reserva: devuelve el id de la fila "en curso", o null si no entra en el tope.
create or replace function public.halyon_ia_reservar(
  p_ws uuid,
  p_desde timestamptz,
  p_tope numeric,
  p_maximo numeric,
  p_uso text,
  p_canal text,
  p_modelo text
)
returns uuid
language plpgsql
set search_path = public
as $$
declare
  gastado numeric;
  fila uuid;
begin
  perform pg_advisory_xact_lock(hashtext('halyon-ia:' || p_ws::text));
  gastado := public.halyon_ia_gastado(p_ws, p_desde);
  if gastado + p_maximo > p_tope then
    return null;
  end if;
  insert into public.agent_runs (workspace_id, use_case, agent_mode, channel, provider, model, estimated_cost_usd, success, error_message)
  values (p_ws, p_uso, p_uso, p_canal, 'openai', p_modelo, p_maximo, false, 'en curso')
  returning id into fila;
  return fila;
end;
$$;

-- Consumo por uso entre dos fechas (para Configuración y el Super Admin).
-- p_ws null = todas las empresas.
create or replace function public.halyon_ia_consumo(p_ws uuid, p_desde timestamptz, p_hasta timestamptz default now())
returns table (uso text, usd numeric, cantidad bigint)
language sql
stable
set search_path = public
as $$
  select use_case, coalesce(sum(estimated_cost_usd), 0)::numeric, count(*)
  from public.agent_runs
  where (p_ws is null or workspace_id = p_ws) and created_at >= p_desde and created_at < p_hasta
  group by use_case;
$$;

revoke all on function public.halyon_ia_gastado(uuid, timestamptz) from public, anon, authenticated;
revoke all on function public.halyon_ia_reservar(uuid, timestamptz, numeric, numeric, text, text, text) from public, anon, authenticated;
revoke all on function public.halyon_ia_consumo(uuid, timestamptz, timestamptz) from public, anon, authenticated;
