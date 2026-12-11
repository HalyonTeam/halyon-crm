-- 11/10 (Maxi, CV-163): la dirección del contacto, para verla en el mapa de su
-- ficha (además de la ciudad, que ya estaba).
alter table public.contacts add column if not exists direccion text check (direccion is null or length(direccion) <= 200);
comment on column public.contacts.direccion is 'Dirección del contacto (calle y número), para el mapa de su ficha (CV-163, 0077).';
