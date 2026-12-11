-- 0055 · El plan Gratis (aprobado por Maxi el 03/10/2026, CV-49).
--
-- Al terminar la prueba de 14 días, la empresa pasa a Gratis (el plan
-- `prueba` de siempre, con otro nombre y sus límites). Los planes suman
-- límites por función: lo que está en false no se puede usar con ese plan.
--   ia                 el agente y Pipo
--   facebook           conectar Facebook (WhatsApp e Instagram sí)
--   fidelizacion       tarjeta de sellos o puntos y gift cards
--   recordatorios      recordatorios automáticos de turnos por WhatsApp
--   casilla_mail       conectar una casilla de mail
--   google_calendar    conectar Google Calendar
--   varios_atienden    más de una persona en "Quiénes atienden"
-- `contactos_max`: cuántos contactos se pueden cargar a mano o importar (los
-- que entran solos por un mensaje no se frenan nunca).
--
-- Se puede correr más de una vez. La API anterior no usa estas columnas.

alter table public.planes add column if not exists funciones jsonb not null default '{}'::jsonb;
alter table public.planes add column if not exists contactos_max integer check (contactos_max is null or contactos_max >= 0);
comment on column public.planes.funciones is 'CV-49: funciones que el plan NO incluye (en false). Lo que no está, se puede usar.';
comment on column public.planes.contactos_max is 'CV-49: tope de contactos cargados a mano o importados (null = sin tope).';

update public.planes set
  nombre = 'Gratis',
  descripcion = 'Para empezar con lo básico: una persona, un WhatsApp y un Instagram, todos los mensajes y el CRM de tu rubro. Sin el agente con IA ni Pipo.',
  precio_usd = 0,
  usuarios = 1,
  cuentas_por_canal = 1,
  ia_usd_mes = 0,
  funciones = '{"ia": false, "facebook": false, "fidelizacion": false, "recordatorios": false, "casilla_mail": false, "google_calendar": false, "varios_atienden": false}'::jsonb,
  contactos_max = 300,
  incluye = array['1 WhatsApp y 1 Instagram', 'Todos los mensajes', 'El CRM de tu rubro', 'Hasta 300 contactos', 'Tu página para sacar turno'],
  updated_at = now()
where id = 'prueba';
