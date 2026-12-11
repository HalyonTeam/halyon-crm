-- 0049 · Capa de IA (B6 del Bloque 18 B): gasto más detallado, créditos e imágenes.
--
-- 1. El gasto de cada llamada ya se anotaba por empresa y por uso
--    (agent_runs). Ahora también: quién lo pidió (member_id), qué tarea
--    (texto, visión, transcripción, voz, imagen), tokens cacheados, segundos
--    de audio e imágenes. El proveedor y el modelo ya estaban.
-- 2. halyon_ia_reservar suma la persona, el proveedor y la tarea (con valores
--    por defecto: la API anterior la sigue llamando igual).
-- 3. Créditos para lo intensivo (IA1): una bolsa por empresa que se mueve
--    con movimientos (+ carga, − uso). Queda preparada y apagada: no hay
--    precios ni cobro hasta que Maxi los defina.
-- 4. Registro de imágenes con IA (para el Bloque 20): quién pidió, qué foto,
--    el resultado, el proveedor, el modelo y el costo. Con esto se cuentan los
--    topes por foto, por día y el enfriamiento por persona.

alter table public.agent_runs
  add column if not exists member_id uuid references public.team_members(id) on delete set null,
  add column if not exists tarea text,
  add column if not exists cached_tokens integer,
  add column if not exists audio_segundos numeric(10,1),
  add column if not exists imagenes integer;

comment on column public.agent_runs.member_id is 'Quién pidió la IA (null: el bot, una tarea automática o soporte).';
comment on column public.agent_runs.tarea is 'texto, vision, transcripcion, voz o imagen.';
comment on column public.agent_runs.audio_segundos is 'Segundos de audio (transcripción o voz). Estimado por el tamaño si el proveedor no lo informa.';

create index if not exists agent_runs_ws_miembro_fecha_idx on public.agent_runs (workspace_id, member_id, created_at);

drop function if exists public.halyon_ia_reservar(uuid, timestamptz, numeric, numeric, text, text, text);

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
  p_tarea text default 'texto'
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
  insert into public.agent_runs (workspace_id, use_case, agent_mode, channel, provider, model, estimated_cost_usd, success, error_message, member_id, tarea)
  values (p_ws, p_uso, p_uso, p_canal, coalesce(p_proveedor, 'openai'), p_modelo, p_maximo, false, 'en curso', p_miembro, coalesce(p_tarea, 'texto'))
  returning id into fila;
  return fila;
end;
$$;

revoke all on function public.halyon_ia_reservar(uuid, timestamptz, numeric, numeric, text, text, text, uuid, text, text) from public, anon, authenticated;

-- ─── Créditos (preparado, apagado) ──────────────────────────────────────────

create table if not exists public.ia_creditos_movimientos (
  id uuid default gen_random_uuid() primary key,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  cantidad integer not null check (cantidad <> 0),
  motivo text not null check (motivo in ('carga', 'uso', 'devolucion', 'ajuste', 'vencimiento')),
  uso text,
  detalle text,
  member_id uuid references public.team_members(id) on delete set null,
  agent_run_id uuid,
  created_at timestamptz default now() not null
);
comment on table public.ia_creditos_movimientos is 'Bolsa de créditos de IA por empresa (IA1): cada fila suma (carga) o resta (uso). El saldo es la suma. Preparado: se prende cuando haya precios.';
create index if not exists ia_creditos_ws_idx on public.ia_creditos_movimientos (workspace_id, created_at);
alter table public.ia_creditos_movimientos enable row level security;
revoke all on public.ia_creditos_movimientos from anon, authenticated;

create or replace function public.halyon_creditos_saldo(p_ws uuid)
returns integer
language sql
stable
set search_path = public
as $$
  select coalesce(sum(cantidad), 0)::integer from public.ia_creditos_movimientos where workspace_id = p_ws;
$$;

-- Mueve créditos con candado por empresa. Un uso (cantidad negativa) que deja
-- el saldo por debajo de cero no se anota y devuelve null. Si no, devuelve el saldo nuevo.
create or replace function public.halyon_creditos_mover(
  p_ws uuid,
  p_cantidad integer,
  p_motivo text,
  p_uso text default null,
  p_detalle text default null,
  p_miembro uuid default null,
  p_run uuid default null
)
returns integer
language plpgsql
set search_path = public
as $$
declare
  saldo integer;
begin
  perform pg_advisory_xact_lock(hashtext('halyon-creditos:' || p_ws::text));
  saldo := public.halyon_creditos_saldo(p_ws);
  if saldo + p_cantidad < 0 then
    return null;
  end if;
  insert into public.ia_creditos_movimientos (workspace_id, cantidad, motivo, uso, detalle, member_id, agent_run_id)
  values (p_ws, p_cantidad, p_motivo, p_uso, p_detalle, p_miembro, p_run);
  return saldo + p_cantidad;
end;
$$;

revoke all on function public.halyon_creditos_saldo(uuid) from public, anon, authenticated;
revoke all on function public.halyon_creditos_mover(uuid, integer, text, text, text, uuid, uuid) from public, anon, authenticated;

-- ─── Imágenes con IA (Bloque 20; la capa ya exige las protecciones) ────────

create table if not exists public.ia_imagenes (
  id uuid default gen_random_uuid() primary key,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  member_id uuid references public.team_members(id) on delete set null,
  foto_origen text not null,
  resultado text,
  pedido jsonb default '{}'::jsonb not null,
  estado text not null default 'pedida' check (estado in ('pedida', 'rechazada', 'generada', 'fallida', 'aceptada', 'descartada')),
  motivo text,
  proveedor text,
  modelo text,
  costo_usd numeric(10,6),
  agent_run_id uuid,
  created_at timestamptz default now() not null
);
comment on table public.ia_imagenes is 'Cada pedido de imagen con IA: la foto original (nunca se toca), el resultado, quién, cuándo, proveedor, modelo y costo. Sirve para los topes por foto y por día, el enfriamiento y la alarma de abuso.';
create index if not exists ia_imagenes_ws_fecha_idx on public.ia_imagenes (workspace_id, created_at);
alter table public.ia_imagenes enable row level security;
revoke all on public.ia_imagenes from anon, authenticated;
