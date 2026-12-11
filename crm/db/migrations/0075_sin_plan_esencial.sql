-- 10/10 (CV-148): el plan "Esencial" es el de antes de los planes del 05/10
-- (lo reemplazó Inicial). Estaba apagado y confundía en Super Admin → Planes.
delete from public.planes p
where p.id = 'esencial';
