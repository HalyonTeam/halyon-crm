-- 0048 · Código de 6 números para confirmar el mail del registro (Bloque 18 A, ON2).
--
-- Además del link del mail, quien se registra puede escribir un código de 6
-- números que le llega en el mismo mail. Reglas:
--  - Vence a los 10 minutos (codigo_vence_at).
--  - Máximo 5 intentos: al quinto error el código queda inservible y hay que
--    pedir otro (codigo_intentos).
--  - Reenviar tiene espera (codigo_enviado_at) y un tope por hora en la API.
-- El código nunca se guarda: se guarda su huella (sha256). Probarlo pasa por
-- halyon_registro_probar_codigo, que suma el intento y compara en un solo
-- paso con candado sobre la fila (dos intentos a la vez no se saltean el tope).
-- Se puede correr más de una vez.

alter table public.registros add column if not exists codigo_hash text;
alter table public.registros add column if not exists codigo_vence_at timestamptz;
alter table public.registros add column if not exists codigo_intentos integer not null default 0;
alter table public.registros add column if not exists codigo_enviado_at timestamptz;
alter table public.registros add column if not exists codigo_envios integer not null default 0;
alter table public.registros add column if not exists codigo_usado_at timestamptz;

comment on column public.registros.codigo_hash is 'Huella (sha256) del código de 6 números del mail de registro. Null si no hay o ya se usó.';
comment on column public.registros.codigo_vence_at is 'Hasta cuándo sirve el código (10 minutos desde que se mandó).';
comment on column public.registros.codigo_intentos is 'Intentos fallidos con el código vigente (tope 5).';
comment on column public.registros.codigo_enviado_at is 'Cuándo se mandó el último código (para la espera del reenvío).';
comment on column public.registros.codigo_envios is 'Cuántos códigos se mandaron para este registro.';
comment on column public.registros.codigo_usado_at is 'Cuándo se confirmó el mail con el código.';

-- Prueba un código. Devuelve { estado, restantes }:
--   ok | incorrecto | sin_intentos | vencido | sin_codigo
create or replace function public.halyon_registro_probar_codigo(p_email text, p_hash text, p_max integer default 5)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
begin
  select id, codigo_hash, codigo_vence_at, codigo_intentos into r
  from public.registros
  where lower(email) = lower(p_email) and estado = 'pendiente' and codigo_hash is not null
  order by created_at desc
  limit 1
  for update;
  if not found then
    return jsonb_build_object('estado', 'sin_codigo', 'restantes', 0);
  end if;
  if r.codigo_intentos >= p_max then
    return jsonb_build_object('estado', 'sin_intentos', 'restantes', 0);
  end if;
  if r.codigo_vence_at is null or r.codigo_vence_at <= now() then
    return jsonb_build_object('estado', 'vencido', 'restantes', 0);
  end if;
  if r.codigo_hash = p_hash then
    update public.registros set codigo_hash = null, codigo_usado_at = now() where id = r.id;
    return jsonb_build_object('estado', 'ok', 'restantes', p_max - r.codigo_intentos);
  end if;
  update public.registros set codigo_intentos = codigo_intentos + 1 where id = r.id;
  if r.codigo_intentos + 1 >= p_max then
    return jsonb_build_object('estado', 'sin_intentos', 'restantes', 0);
  end if;
  return jsonb_build_object('estado', 'incorrecto', 'restantes', p_max - r.codigo_intentos - 1);
end;
$$;

revoke all on function public.halyon_registro_probar_codigo(text, text, integer) from public, anon, authenticated;
grant execute on function public.halyon_registro_probar_codigo(text, text, integer) to service_role;
