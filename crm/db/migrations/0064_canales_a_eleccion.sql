-- 0064 · Canales a elección en todos los planes (Maxi, 08/10/2026).
--
-- Se cuentan canales, no tipos: cada uno elige entre WhatsApp, Instagram y
-- Facebook como quiera combinarlos (por ejemplo 2 WhatsApp, o 1 Instagram y
-- 1 Facebook). En la 0059 Negocio quedó en 1 de cada uno (3) y Pro en
-- 4 WhatsApp, 2 Instagram y 2 Facebook (8): fue un error al armarlo.
--
-- Inicial   1 canal a elección (WhatsApp, Instagram o Facebook)
-- Negocio   2 canales a elección
-- Pro       4 canales a elección
-- Canal extra: US$ 5 por mes, desde Negocio (sin cambios).
--
-- "Qué incluye" se vuelve a armar como lo hace la API (incluyeDe), y las
-- empresas con estos planes toman los topes nuevos (como al guardar el plan
-- desde Super Admin → Planes). El plan Beta no cambia.
-- Se puede correr más de una vez.

update public.planes set
  canales = '{"whatsapp": null, "instagram": null, "facebook": null, "total": 1}'::jsonb,
  cuentas_por_canal = 1,
  incluye = array['1 persona', '1 canal a elección (WhatsApp, Instagram o Facebook)', 'Contactos sin tope', 'Agente con IA y Pipo', 'Recordatorios automáticos', 'Casilla de mail conectada', 'Google Calendar', 'Varias personas que atienden'],
  updated_at = now()
where id = 'inicial';

update public.planes set
  canales = '{"whatsapp": null, "instagram": null, "facebook": null, "total": 1}'::jsonb,
  cuentas_por_canal = 1,
  updated_at = now()
where id = 'inicial-beta';

update public.planes set
  descripcion = 'Para un local con equipo: 2 canales a elección, fidelización y más IA.',
  canales = '{"whatsapp": null, "instagram": null, "facebook": null, "total": 2}'::jsonb,
  cuentas_por_canal = 2,
  incluye = array['5 personas', '2 canales a elección (WhatsApp, Instagram o Facebook)', 'Canal extra: US$ 5 por mes', 'Contactos sin tope', 'Agente con IA y Pipo', 'Fidelización y gift cards', 'Recordatorios automáticos', 'Casilla de mail conectada', 'Google Calendar', 'Varias personas que atienden'],
  updated_at = now()
where id = 'negocio';

update public.planes set
  descripcion = 'Para centros y varias sedes: 4 canales a elección, más personas y más IA.',
  canales = '{"whatsapp": null, "instagram": null, "facebook": null, "total": 4}'::jsonb,
  cuentas_por_canal = 4,
  incluye = array['15 personas', '4 canales a elección (WhatsApp, Instagram o Facebook)', 'Canal extra: US$ 5 por mes', 'Contactos sin tope', 'Agente con IA y Pipo', 'Fidelización y gift cards', 'Recordatorios automáticos', 'Casilla de mail conectada', 'Google Calendar', 'Varias personas que atienden'],
  updated_at = now()
where id = 'pro';

-- Las empresas con estos planes: los topes nuevos en su copia del plan
update public.workspaces w set
  config = jsonb_set(
    jsonb_set(w.config, '{plan,canales}', p.canales, true),
    '{plan,cuentas_por_canal}', to_jsonb(p.cuentas_por_canal), true
  ),
  updated_at = now()
from public.planes p
where p.id in ('inicial', 'inicial-beta', 'negocio', 'pro')
  and w.config -> 'plan' ->> 'id' = p.id;
