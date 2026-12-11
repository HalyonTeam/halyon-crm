-- 0102 · La beta, con 1 canal a elección (decisión de Maxi, 15/10/2026).
--
-- Cada canal conectado le cuesta a Halyon en Zernio (los 2 primeros de la
-- cuenta son gratis; del tercero en adelante, US$ 6 por mes cada uno). La beta
-- tenía 1 WhatsApp y 1 Instagram por empresa (hasta 2); pasa a 1 canal en
-- total, a elección entre WhatsApp e Instagram (Facebook sigue afuera).
--
-- Solo frena conexiones nuevas: lo que ya está conectado sigue andando (las
-- empresas demo tienen 2 canales simulados y no cambian).
--
-- Se actualiza el catálogo y la copia del plan de cada empresa con la Beta,
-- como hace Super Admin al cambiar un plan. Se puede correr más de una vez.

update public.planes set
  canales = '{"whatsapp": null, "instagram": null, "facebook": 0, "total": 1}'::jsonb,
  cuentas_por_canal = 1,
  incluye = array_replace(incluye, '1 WhatsApp y 1 Instagram', '1 canal a elección (WhatsApp o Instagram)'),
  updated_at = now()
where id = 'beta';

update public.workspaces w set
  config = jsonb_set(
    jsonb_set(w.config, '{plan,canales}', p.canales, true),
    '{plan,cuentas_por_canal}', to_jsonb(p.cuentas_por_canal), true
  ),
  updated_at = now()
from public.planes p
where p.id = 'beta'
  and w.config -> 'plan' ->> 'id' = 'beta';
