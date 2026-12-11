-- 0067 · El alta adentro del CRM (CV-108, 09/10/2026) y la bienvenida a la beta.
--
-- 1. Registro con mail y contraseña: la API crea la cuenta de login (sin el
--    mail verificado) y la persona entra enseguida. El mail se confirma
--    adentro, con el código de 6 números. Para saber que esa cuenta salió de
--    nuestro formulario (que pasó el "no soy un robot", los límites y el
--    control de mails descartables) el registro guarda el uid de la cuenta.
--    Solo con eso una cuenta sin el mail verificado puede crear su empresa.
-- 2. El código se puede probar también después de crear la empresa (el
--    registro ya está "completado"): halyon_registro_probar_codigo_cuenta lo
--    busca por la cuenta, no por el estado.
-- 3. carteles_vistos: los carteles que se muestran una sola vez por persona
--    (por su mail, como seguridad_cuentas). El primero: la bienvenida a la beta.
--
-- Aditiva y se puede correr más de una vez. La API anterior no usa nada de esto.

alter table public.registros add column if not exists firebase_uid text;
comment on column public.registros.firebase_uid is 'CV-108: la cuenta de login que creó la API para este registro (mail y contraseña). Sirve para que esa cuenta cree su empresa antes de confirmar el mail.';
create index if not exists registros_firebase_uid_idx on public.registros (firebase_uid) where firebase_uid is not null;

-- Prueba el código de la cuenta (pendiente o ya con empresa). Mismo resultado que halyon_registro_probar_codigo.
create or replace function public.halyon_registro_probar_codigo_cuenta(p_uid text, p_hash text, p_max integer default 5)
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
  where firebase_uid = p_uid and codigo_hash is not null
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

revoke all on function public.halyon_registro_probar_codigo_cuenta(text, text, integer) from public, anon, authenticated;
grant execute on function public.halyon_registro_probar_codigo_cuenta(text, text, integer) to service_role;

create table if not exists public.carteles_vistos (
  email text not null check (email = lower(email)),
  cartel text not null,
  visto_at timestamptz not null default now(),
  primary key (email, cartel)
);
alter table public.carteles_vistos enable row level security;
revoke all on public.carteles_vistos from anon, authenticated;
comment on table public.carteles_vistos is 'CV-108: carteles que cada persona ve una sola vez (por su mail). Por ejemplo, la bienvenida a la beta.';
