-- 0059 · Los planes del 05/10/2026 (decididos con Maxi, docs/PENDIENTES.md §2).
--
-- Sin Meta Tech Provider, cada canal (por Zernio) le cuesta a Halyon: los
-- planes cuentan canales por tipo y en total.
--   canales          { whatsapp, instagram, facebook, total } (null = sin tope).
--                    Sin la columna (o en null) vale cuentas_por_canal, como antes.
--   canal_extra_usd  lo que sale cada canal de más (los carga Super Admin en
--                    config.plan.extras.cuentas: sirven para cualquier tipo).
-- Función nueva: chats (en false, el plan no tiene la bandeja de mensajes).
--
-- Gratis    sin canales ni chats; 1 persona; 100 contactos; casilla de mail y
--           Google Calendar sí; sin IA, recordatorios ni fidelización.
-- Inicial   1 canal a elección (WhatsApp o Instagram); 1 persona; IA US$ 5 (interno);
--           recordatorios sí; fidelización no.
-- Negocio   1 WhatsApp, 1 Instagram y 1 Facebook; 5 personas; IA US$ 10 (interno);
--           canal extra US$ 5.
-- Pro       4 WhatsApp, 2 Instagram y 2 Facebook; 15 personas; IA US$ 15 (interno);
--           canal extra US$ 5.
-- El plan Beta se ajusta aparte (todo abierto mientras dure la beta).
-- IA (Maxi, 06/10): el tope en dólares es interno (la empresa ve solo el medidor
-- de uso) y no pasa de la mitad del precio del plan: 5, 10 y 15.
--
-- Se puede correr más de una vez. La API anterior no usa estas columnas.

alter table public.planes add column if not exists canales jsonb;
alter table public.planes add column if not exists canal_extra_usd numeric(10, 2) check (canal_extra_usd is null or canal_extra_usd >= 0);
comment on column public.planes.canales is '05/10: topes de canales { whatsapp, instagram, facebook, total } (null = sin tope). Sin esto vale cuentas_por_canal.';
comment on column public.planes.canal_extra_usd is '05/10: precio por mes de cada canal de más (los suma Super Admin en config.plan.extras.cuentas).';

update public.planes set
  descripcion = 'Para ordenar tu agenda: turnos, clases, tu página, agenda, tareas, mail y Google Calendar. Sin chats ni el agente con IA.',
  precio_usd = 0,
  usuarios = 1,
  cuentas_por_canal = 0,
  canales = '{"whatsapp": 0, "instagram": 0, "facebook": 0, "total": 0}'::jsonb,
  canal_extra_usd = null,
  ia_usd_mes = 0,
  contactos_max = 100,
  funciones = '{"ia": false, "chats": false, "facebook": false, "fidelizacion": false, "recordatorios": false, "varios_atienden": false}'::jsonb,
  incluye = array['Sin canales ni chats', '1 persona', 'Hasta 100 contactos cargados a mano', 'Casilla de mail conectada', 'Google Calendar'],
  updated_at = now()
where id = 'prueba';

update public.planes set
  descripcion = 'Para quien atiende solo: un canal a elección, el agente con IA y Pipo.',
  precio_usd = 19,
  usuarios = 1,
  cuentas_por_canal = 1,
  canales = '{"whatsapp": 1, "instagram": 1, "facebook": 0, "total": 1}'::jsonb,
  canal_extra_usd = null,
  ia_usd_mes = 5,
  contactos_max = null,
  funciones = '{"fidelizacion": false}'::jsonb,
  incluye = array['1 canal a elección (WhatsApp o Instagram)', '1 persona', 'Contactos sin tope', 'Agente con IA y Pipo', 'Recordatorios automáticos', 'Casilla de mail conectada', 'Google Calendar'],
  updated_at = now()
where id = 'inicial';

update public.planes set
  descripcion = 'Para un local con equipo: WhatsApp, Instagram y Facebook, fidelización y más IA.',
  precio_usd = 45,
  usuarios = 5,
  cuentas_por_canal = 1,
  canales = '{"whatsapp": 1, "instagram": 1, "facebook": 1, "total": null}'::jsonb,
  canal_extra_usd = 5,
  ia_usd_mes = 10,
  contactos_max = null,
  funciones = '{}'::jsonb,
  incluye = array['1 WhatsApp, 1 Instagram y 1 Facebook', 'Canal extra: US$ 5 por mes', '5 personas', 'Contactos sin tope', 'Agente con IA y Pipo', 'Fidelización y gift cards', 'Recordatorios automáticos', 'Casilla de mail conectada', 'Google Calendar', 'Varias personas que atienden'],
  updated_at = now()
where id = 'negocio';

update public.planes set
  descripcion = 'Para centros y varias sedes: más canales, más personas y más IA.',
  precio_usd = 99,
  usuarios = 15,
  cuentas_por_canal = 4,
  canales = '{"whatsapp": 4, "instagram": 2, "facebook": 2, "total": null}'::jsonb,
  canal_extra_usd = 5,
  ia_usd_mes = 15,
  contactos_max = null,
  funciones = '{}'::jsonb,
  incluye = array['4 WhatsApp, 2 Instagram y 2 Facebook', 'Canal extra: US$ 5 por mes', '15 personas', 'Contactos sin tope', 'Agente con IA y Pipo', 'Fidelización y gift cards', 'Recordatorios automáticos', 'Casilla de mail conectada', 'Google Calendar', 'Varias personas que atienden'],
  updated_at = now()
where id = 'pro';

-- Beta: todo abierto mientras dure la beta (gratis). Un canal de cada uno,
-- 5 personas y la IA de Negocio; Super Admin le suma canales extra a quien
-- los necesite. Al cerrar la beta, Super Admin pasa a todos a Inicial con un
-- canal de regalo y la IA de Negocio.
update public.planes set
  descripcion = 'Para quienes prueban Halyon en la beta: gratis y con todo abierto mientras dure.',
  precio_usd = 0,
  usuarios = 5,
  cuentas_por_canal = 1,
  canales = '{"whatsapp": 1, "instagram": 1, "facebook": 1, "total": null}'::jsonb,
  canal_extra_usd = null,
  ia_usd_mes = 15,
  contactos_max = null,
  funciones = '{}'::jsonb,
  incluye = array['1 WhatsApp, 1 Instagram y 1 Facebook', '5 personas', 'Contactos sin tope', 'Agente con IA y Pipo', 'Chats de WhatsApp, Instagram y Facebook', 'Fidelización y gift cards', 'Recordatorios automáticos', 'Casilla de mail conectada', 'Google Calendar', 'Varias personas que atienden'],
  updated_at = now()
where id = 'beta';

-- Cada empresa guarda una copia de su plan (config.plan, services/planes.js →
-- copiaDelPlan): las de estos planes toman los números nuevos, con sus
-- agregados (extras) y el tope de IA del mes (config.ia.tope_usd_mes).
update public.workspaces w set config =
  jsonb_set(
    coalesce(w.config, '{}'::jsonb),
    '{plan}',
    ((w.config -> 'plan') - 'contactos_max' - 'canales' - 'canal_extra_usd' - 'funciones')
      || jsonb_build_object(
        'nombre', p.nombre,
        'precio_usd', p.precio_usd,
        'usuarios', p.usuarios,
        'cuentas_por_canal', p.cuentas_por_canal,
        'ia_usd_mes', p.ia_usd_mes,
        'canales', p.canales,
        'funciones', p.funciones
      )
      || case when p.canal_extra_usd is not null then jsonb_build_object('canal_extra_usd', p.canal_extra_usd) else '{}'::jsonb end
      || case when p.contactos_max is not null then jsonb_build_object('contactos_max', p.contactos_max) else '{}'::jsonb end
  )
  || jsonb_build_object('ia', coalesce(w.config -> 'ia', '{}'::jsonb) || jsonb_build_object('tope_usd_mes', p.ia_usd_mes))
from public.planes p
where p.id = w.config -> 'plan' ->> 'id'
  and p.id in ('prueba', 'inicial', 'negocio', 'pro', 'beta');

-- Al cerrar la beta (Super Admin → Planes → "Cerrar la beta"), quienes la
-- probaron pasan a este plan para siempre: el Inicial con la IA de Negocio, y
-- un canal extra de regalo en sus agregados. No se ofrece (activo = false).
insert into public.planes (id, nombre, descripcion, precio_ars, precio_usd, usuarios, cuentas_por_canal, canales, canal_extra_usd, ia_usd_mes, contactos_max, funciones, incluye, agregados, orden, activo)
values (
  'inicial-beta',
  'Inicial (de la beta)',
  'Para quienes probaron Halyon en la beta: el Inicial con la IA de Negocio, para siempre, y un canal de regalo.',
  null, 19, 1, 1,
  '{"whatsapp": 1, "instagram": 1, "facebook": 0, "total": 1}'::jsonb,
  null, 10, null,
  '{"fidelizacion": false}'::jsonb,
  array['1 canal a elección (WhatsApp o Instagram)', '1 persona', 'Contactos sin tope', 'Agente con IA y Pipo', 'Recordatorios automáticos', 'Casilla de mail conectada', 'Google Calendar'],
  '{}', 16, false
)
on conflict (id) do update set
  nombre = excluded.nombre, descripcion = excluded.descripcion, precio_usd = excluded.precio_usd, usuarios = excluded.usuarios,
  cuentas_por_canal = excluded.cuentas_por_canal, canales = excluded.canales, ia_usd_mes = excluded.ia_usd_mes,
  funciones = excluded.funciones, incluye = excluded.incluye, activo = excluded.activo, updated_at = now();
