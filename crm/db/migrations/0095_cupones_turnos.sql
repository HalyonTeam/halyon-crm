-- 0095 · Cupones en turnos y clases (CV-220, Maxi, 13/10/2026).
--
-- Los cupones (0088) se aplicaban solos en los pedidos, el POS y la tienda.
-- Ahora también en un turno o una clase: al reservar en la página pública o
-- desde la ficha del turno. El descuento se calcula sobre el precio del turno
-- (el que quedó al sacarlo, 0058) y queda en el turno; el uso se marca en la
-- misma transacción y un turno usa un cupón una sola vez. Si el turno se
-- cancela, el cupón vuelve a estar disponible.
--
-- Se puede correr más de una vez.

alter table public.appointments add column if not exists cupon_id uuid references public.cupones(id) on delete set null;
alter table public.appointments add column if not exists cupon_codigo text;
alter table public.appointments add column if not exists cupon_descuento numeric(14, 2) not null default 0 check (cupon_descuento >= 0);
comment on column public.appointments.cupon_codigo is 'El cupón usado en el turno (queda aunque se borre el cupón) (CV-220, 0095).';

-- Un uso es de un pedido o de un turno (uno de los dos)
alter table public.cupon_usos alter column pedido_id drop not null;
alter table public.cupon_usos add column if not exists appointment_id uuid unique references public.appointments(id) on delete cascade;
alter table public.cupon_usos drop constraint if exists cupon_usos_de_algo;
alter table public.cupon_usos add constraint cupon_usos_de_algo check ((pedido_id is null) <> (appointment_id is null));

-- Aplica un cupón a un turno: revisa que valga (los mismos códigos que en los
-- pedidos, más turno_sin_precio y turno_con_cupon), calcula el descuento sobre
-- el precio, lo anota en el turno, marca el uso y cuenta uno más.
create or replace function public.cupones_aplicar_turno(p_ws uuid, p_turno uuid, p_codigo text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_turno public.appointments%rowtype;
  v_cupon public.cupones%rowtype;
  v_usados integer;
  v_precio numeric(14, 2);
  v_desc numeric(14, 2);
begin
  select * into v_turno from public.appointments where id = p_turno and workspace_id = p_ws and deleted_at is null for update;
  if not found then raise exception 'turno_no_existe'; end if;
  if v_turno.cupon_id is not null then raise exception 'turno_con_cupon'; end if;
  v_precio := coalesce(v_turno.precio, 0);
  if v_precio <= 0 then raise exception 'turno_sin_precio'; end if;
  select * into v_cupon from public.cupones
   where workspace_id = p_ws and codigo = upper(trim(p_codigo)) and deleted_at is null
   for update;
  if not found then raise exception 'cupon_no_existe'; end if;
  if not v_cupon.activo then raise exception 'cupon_apagado'; end if;
  if v_cupon.vence_at is not null and v_cupon.vence_at < now() then raise exception 'cupon_vencido'; end if;
  if v_cupon.minimo is not null and v_precio < v_cupon.minimo then raise exception 'cupon_minimo'; end if;
  if v_cupon.tope_usos is not null and v_cupon.usos >= v_cupon.tope_usos then raise exception 'cupon_agotado'; end if;
  if v_cupon.para = 'elegidos' then
    if v_turno.contact_id is null then raise exception 'cupon_sin_cliente'; end if;
    if not exists (select 1 from public.cupon_clientes where cupon_id = v_cupon.id and contact_id = v_turno.contact_id) then
      raise exception 'cupon_no_es_para_vos';
    end if;
  end if;
  if v_cupon.tope_por_cliente is not null then
    if v_turno.contact_id is null then raise exception 'cupon_sin_cliente'; end if;
    select count(*) into v_usados from public.cupon_usos where cupon_id = v_cupon.id and contact_id = v_turno.contact_id;
    if v_usados >= v_cupon.tope_por_cliente then raise exception 'cupon_ya_usado'; end if;
  end if;
  v_desc := case when v_cupon.tipo = 'porcentaje' then round(v_precio * v_cupon.valor / 100, 2) else least(v_cupon.valor, v_precio) end;
  update public.appointments
     set cupon_id = v_cupon.id,
         cupon_codigo = v_cupon.codigo,
         cupon_descuento = v_desc,
         updated_at = now()
   where id = p_turno;
  insert into public.cupon_usos (cupon_id, workspace_id, appointment_id, contact_id, monto)
  values (v_cupon.id, p_ws, p_turno, v_turno.contact_id, v_desc);
  update public.cupones set usos = usos + 1, updated_at = now() where id = v_cupon.id;
  return jsonb_build_object('cupon_id', v_cupon.id, 'codigo', v_cupon.codigo, 'descuento', v_desc, 'precio', v_precio);
end;
$$;
revoke all on function public.cupones_aplicar_turno(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.cupones_aplicar_turno(uuid, uuid, text) to service_role;

-- Si el turno se cancela (o se saca el cupón), el cupón vuelve a estar
-- disponible: el uso se borra, se cuenta uno menos y el turno queda sin cupón.
create or replace function public.cupones_liberar_turno(p_ws uuid, p_turno uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cupon uuid;
begin
  delete from public.cupon_usos where appointment_id = p_turno and workspace_id = p_ws returning cupon_id into v_cupon;
  update public.appointments set cupon_id = null, cupon_codigo = null, cupon_descuento = 0, updated_at = now() where id = p_turno and workspace_id = p_ws and cupon_id is not null;
  if v_cupon is null then return false; end if;
  update public.cupones set usos = greatest(usos - 1, 0), updated_at = now() where id = v_cupon;
  return true;
end;
$$;
revoke all on function public.cupones_liberar_turno(uuid, uuid) from public, anon, authenticated;
grant execute on function public.cupones_liberar_turno(uuid, uuid) to service_role;
