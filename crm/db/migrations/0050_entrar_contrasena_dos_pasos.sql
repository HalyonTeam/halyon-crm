-- 0050 · Entrar con contraseña y verificación en dos pasos (login nuevo, 30/09).
--
-- La contraseña la guarda Firebase (nunca pasa por la base). Acá queda lo que
-- la API necesita para la verificación en dos pasos, que es opcional y la
-- prende cada persona en Mi cuenta → Seguridad:
--
--  1. seguridad_cuentas: una fila por persona, por su mail (así la misma
--     persona que entra con Google o con contraseña es una sola). Guarda si
--     tiene prendidos los dos pasos, si ya creó una contraseña desde la app y
--     el código de 6 números vigente (solo su huella: vence a los 10 minutos,
--     5 intentos y espera para reenviar, como el del registro).
--  2. dispositivos_confiables: cada navegador donde la persona puso el código.
--     La API exige su token en cada pedido de quien tiene los dos pasos
--     prendidos; se guarda solo la huella del token (firmada con una clave
--     del servidor). Cerrar sesión lo revoca.
--  3. halyon_dos_pasos_probar_codigo: prueba un código con candado sobre la
--     fila (dos intentos a la vez no se saltean el tope).
--
-- Que el dueño lo exija a toda la empresa va en workspaces.config.seguridad
-- (sin columna nueva; apagado por defecto).
-- Se puede correr más de una vez. La API anterior no usa nada de esto.

create table if not exists public.seguridad_cuentas (
  email text primary key check (email = lower(email)),
  firebase_uid text,
  dos_pasos boolean not null default false,
  dos_pasos_at timestamptz,
  contrasena_at timestamptz,
  codigo_hash text,
  codigo_vence_at timestamptz,
  codigo_intentos integer not null default 0,
  codigo_enviado_at timestamptz,
  codigo_envios integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.seguridad_cuentas enable row level security;
revoke all on public.seguridad_cuentas from anon, authenticated;
comment on table public.seguridad_cuentas is 'Login (30/09): seguridad de cada persona, por su mail. La contraseña la guarda Firebase, no esta tabla.';
comment on column public.seguridad_cuentas.dos_pasos is 'Verificación en dos pasos prendida: al entrar desde un dispositivo nuevo se pide un código por mail.';
comment on column public.seguridad_cuentas.contrasena_at is 'Cuándo creó o cambió la contraseña desde la app (Firebase la guarda).';
comment on column public.seguridad_cuentas.codigo_hash is 'Huella (sha256) del código de 6 números vigente. Null si no hay o ya se usó.';

create table if not exists public.dispositivos_confiables (
  id uuid primary key default gen_random_uuid(),
  email text not null check (email = lower(email)),
  firebase_uid text,
  huella text not null,
  nombre text,
  ip text,
  created_at timestamptz not null default now(),
  usado_at timestamptz not null default now(),
  revocado_at timestamptz
);
create index if not exists dispositivos_confiables_email_idx on public.dispositivos_confiables (email) where revocado_at is null;
alter table public.dispositivos_confiables enable row level security;
revoke all on public.dispositivos_confiables from anon, authenticated;
comment on table public.dispositivos_confiables is 'Login (30/09): navegadores donde la persona confirmó el código de dos pasos. Quedan de confianza hasta cerrar sesión (revocado_at).';
comment on column public.dispositivos_confiables.huella is 'HMAC-SHA256 del secreto del token con la clave del servidor. El token nunca se guarda.';

-- Prueba un código. Devuelve { estado, restantes }:
--   ok | incorrecto | sin_intentos | vencido | sin_codigo
create or replace function public.halyon_dos_pasos_probar_codigo(p_email text, p_hash text, p_max integer default 5)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
begin
  select email, codigo_hash, codigo_vence_at, codigo_intentos into r
  from public.seguridad_cuentas
  where email = lower(p_email) and codigo_hash is not null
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
    update public.seguridad_cuentas set codigo_hash = null, updated_at = now() where email = r.email;
    return jsonb_build_object('estado', 'ok', 'restantes', p_max - r.codigo_intentos);
  end if;
  update public.seguridad_cuentas set codigo_intentos = codigo_intentos + 1, updated_at = now() where email = r.email;
  if r.codigo_intentos + 1 >= p_max then
    return jsonb_build_object('estado', 'sin_intentos', 'restantes', 0);
  end if;
  return jsonb_build_object('estado', 'incorrecto', 'restantes', p_max - r.codigo_intentos - 1);
end;
$$;

revoke all on function public.halyon_dos_pasos_probar_codigo(text, text, integer) from public, anon, authenticated;
grant execute on function public.halyon_dos_pasos_probar_codigo(text, text, integer) to service_role;
