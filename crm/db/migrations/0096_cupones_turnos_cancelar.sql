-- 0096 · Un turno con cupón que se cancela (o se borra) libera el cupón solo
-- (CV-220, 13/10/2026). Se cancela desde muchos lugares (el equipo, el link
-- del cliente, el agente, una clase fija): por eso va en la base y no en cada
-- pantalla. Se puede correr más de una vez.

create or replace function public.halyon_turno_libera_cupon()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cupon uuid;
begin
  if old.cupon_id is not null
     and ((new.status = 'cancelled' and old.status is distinct from 'cancelled') or (new.deleted_at is not null and old.deleted_at is null)) then
    delete from public.cupon_usos where appointment_id = new.id returning cupon_id into v_cupon;
    if v_cupon is not null then
      update public.cupones set usos = greatest(usos - 1, 0), updated_at = now() where id = v_cupon;
    end if;
    new.cupon_id := null;
    new.cupon_codigo := null;
    new.cupon_descuento := 0;
  end if;
  return new;
end;
$$;
revoke all on function public.halyon_turno_libera_cupon() from public, anon, authenticated;

drop trigger if exists appointments_libera_cupon on public.appointments;
create trigger appointments_libera_cupon
  before update of status, deleted_at on public.appointments
  for each row execute function public.halyon_turno_libera_cupon();
