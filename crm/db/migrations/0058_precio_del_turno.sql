-- 0058 · El precio de cada turno queda guardado (auditoría del 03/10, punto 7; AU-48).
--
-- Los reportes calculaban lo facturado con el precio de hoy del servicio: si
-- el negocio subía un precio, cambiaban los números de los meses pasados. Ahora
-- cada turno guarda el precio y la moneda que tenía su servicio al sacarse.
--
-- Lo copia la base (un trigger antes de guardar), así entra por cualquier
-- camino: la página, el agente, a mano, las clases fijas. Si quien lo guarda
-- ya manda un precio, se respeta. Los turnos de antes se completan con el
-- precio actual (es lo mejor que hay: el de esa fecha no quedó anotado).
--
-- Se puede correr más de una vez. La API anterior sigue andando: no usa estas
-- columnas.

alter table public.appointments add column if not exists precio numeric(12,2);
alter table public.appointments add column if not exists moneda text;
comment on column public.appointments.precio is 'Precio del servicio cuando se sacó el turno (0058). Los reportes usan este, no el de hoy.';
comment on column public.appointments.moneda is 'Moneda de ese precio (ARS o USD), copiada del servicio (0058).';

create or replace function public.halyon_turno_con_precio()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.precio is null and new.service_id is not null then
    select s.price, coalesce(s.currency, 'ARS') into new.precio, new.moneda
    from public.services s
    where s.id = new.service_id;
  end if;
  return new;
end;
$$;

revoke all on function public.halyon_turno_con_precio() from public, anon, authenticated;

drop trigger if exists appointments_con_precio on public.appointments;
create trigger appointments_con_precio
  before insert on public.appointments
  for each row execute function public.halyon_turno_con_precio();

-- Los de antes: con el precio de hoy (una sola vez; los que ya tienen, no se tocan)
update public.appointments a
set precio = s.price, moneda = coalesce(s.currency, 'ARS')
from public.services s
where a.service_id = s.id and a.precio is null and s.price is not null;
