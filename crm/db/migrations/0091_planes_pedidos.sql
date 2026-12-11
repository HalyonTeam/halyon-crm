-- 12/10 (CV-193, decidido por Maxi): Pedidos en los planes.
--   Gratis:  Pedidos básico (tablero, pedidos a mano y el menú público que
--            manda el pedido a su WhatsApp de siempre).
--   Inicial: Pedidos completo (tienda con carrito, avisos automáticos, el
--            agente toma pedidos, variantes); el POS como extra (US$ 9).
--   Negocio: + el POS.
--   Pro:     + la cuenta corriente.
-- La beta, el Personalizado y el Dueño siguen con todo. Se actualiza el
-- catálogo y la copia del plan de cada empresa que ya lo tiene (así nadie
-- queda con el plan viejo). Se puede correr más de una vez.

alter table public.planes add column if not exists pos_extra_usd numeric(10, 2) check (pos_extra_usd is null or pos_extra_usd >= 0);
comment on column public.planes.pos_extra_usd is 'Lo que sale sumar el POS a este plan (si no lo incluye) (CV-193, 0091).';

update public.planes set funciones = coalesce(funciones, '{}'::jsonb) || '{"pedidos_completo": false, "pos": false, "cuenta_corriente": false}'::jsonb where id = 'prueba';
update public.planes set funciones = coalesce(funciones, '{}'::jsonb) || '{"pos": false, "cuenta_corriente": false}'::jsonb, pos_extra_usd = 9 where id in ('inicial', 'inicial-beta');
update public.planes set funciones = coalesce(funciones, '{}'::jsonb) || '{"cuenta_corriente": false}'::jsonb where id = 'negocio';

-- La copia en cada empresa (config.plan.funciones y, en Inicial, lo que sale el POS)
update public.workspaces
   set config = jsonb_set(config, '{plan,funciones}', coalesce(config->'plan'->'funciones', '{}'::jsonb) || '{"pedidos_completo": false, "pos": false, "cuenta_corriente": false}'::jsonb)
 where config->'plan'->>'id' = 'prueba';
update public.workspaces
   set config = jsonb_set(jsonb_set(config, '{plan,funciones}', coalesce(config->'plan'->'funciones', '{}'::jsonb) || '{"pos": false, "cuenta_corriente": false}'::jsonb), '{plan,pos_extra_usd}', '9'::jsonb)
 where config->'plan'->>'id' in ('inicial', 'inicial-beta');
update public.workspaces
   set config = jsonb_set(config, '{plan,funciones}', coalesce(config->'plan'->'funciones', '{}'::jsonb) || '{"cuenta_corriente": false}'::jsonb)
 where config->'plan'->>'id' = 'negocio';
