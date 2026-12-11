-- 0074 · La IA que usa Halyon como soporte no cuenta en el cupo del cliente
-- (decisión de Maxi, 10/10/2026).
--
-- Cada uso de IA queda en agent_runs como siempre (se sabe cuánto gasta
-- Halyon), pero marcado `de_soporte`: no suma en lo gastado por la empresa
-- (halyon_ia_gastado, el que frena por el tope) ni en su consumo del mes
-- (halyon_ia_consumo con empresa). El tope general de todas las empresas
-- (consumo sin empresa) sí lo cuenta.
--
-- Aditiva. Se puede correr más de una vez. El código de antes sigue andando:
-- halyon_ia_reservar mantiene sus parámetros y suma uno opcional.

alter table public.agent_runs add column if not exists de_soporte boolean not null default false;

create or replace function public.halyon_ia_gastado(p_ws uuid, p_desde timestamptz)
returns numeric
language sql
stable
set search_path = public
as $$
  select coalesce(sum(estimated_cost_usd), 0)::numeric
  from public.agent_runs
  where workspace_id = p_ws and created_at >= p_desde and not de_soporte;
$$;
revoke all on function public.halyon_ia_gastado(uuid, timestamptz) from public, anon, authenticated;

create or replace function public.halyon_ia_consumo(p_ws uuid, p_desde timestamptz, p_hasta timestamptz default now())
returns table (uso text, usd numeric, cantidad bigint)
language sql
stable
set search_path = public
as $$
  select use_case, coalesce(sum(estimated_cost_usd), 0)::numeric, count(*)
  from public.agent_runs
  where (p_ws is null or (workspace_id = p_ws and not de_soporte)) and created_at >= p_desde and created_at < p_hasta
  group by use_case;
$$;
revoke all on function public.halyon_ia_consumo(uuid, timestamptz, timestamptz) from public, anon, authenticated;

drop function if exists public.halyon_ia_reservar(uuid, timestamptz, numeric, numeric, text, text, text, uuid, text, text);
create or replace function public.halyon_ia_reservar(
  p_ws uuid,
  p_desde timestamptz,
  p_tope numeric,
  p_maximo numeric,
  p_uso text,
  p_canal text,
  p_modelo text,
  p_miembro uuid default null,
  p_proveedor text default 'openai',
  p_tarea text default 'texto',
  p_soporte boolean default false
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
  -- Lo de soporte no se frena por el cupo de la empresa (ni lo usa)
  if not coalesce(p_soporte, false) then
    gastado := public.halyon_ia_gastado(p_ws, p_desde);
    if gastado + p_maximo > p_tope then
      return null;
    end if;
  end if;
  insert into public.agent_runs (workspace_id, use_case, agent_mode, channel, provider, model, estimated_cost_usd, success, error_message, member_id, tarea, de_soporte)
  values (p_ws, p_uso, p_uso, p_canal, coalesce(p_proveedor, 'openai'), p_modelo, p_maximo, false, 'en curso', p_miembro, coalesce(p_tarea, 'texto'), coalesce(p_soporte, false))
  returning id into fila;
  return fila;
end;
$$;
revoke all on function public.halyon_ia_reservar(uuid, timestamptz, numeric, numeric, text, text, text, uuid, text, text, boolean) from public, anon, authenticated;
