-- 11/10 (Maxi, CV-162): varias monedas. Hasta ahora oportunidades, proyectos
-- (y propiedades), productos y gift cards aceptaban solo ARS o USD. Ahora,
-- cualquier código de moneda de 3 letras (como ya pasaba con los servicios de
-- turnos, 0000); la lista que se ofrece la define la app (lib/monedas).
do $$
declare
  t text;
  c record;
begin
  foreach t in array array['leads', 'projects', 'products', 'gift_cards'] loop
    for c in
      select con.conname
      from pg_constraint con
      join pg_class rel on rel.oid = con.conrelid
      join pg_namespace ns on ns.oid = rel.relnamespace
      where ns.nspname = 'public' and rel.relname = t and con.contype = 'c'
        and pg_get_constraintdef(con.oid) ilike '%moneda%'
    loop
      execute format('alter table public.%I drop constraint %I', t, c.conname);
    end loop;
    execute format('alter table public.%I add constraint %I check (moneda ~ ''^[A-Z]{3}$'')', t, t || '_moneda_check');
  end loop;
end $$;
