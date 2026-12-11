-- 0101 · Topes de IA por empresa más ajustados (decisión de Maxi, 14/10/2026).
--
-- Los topes son un freno por si alguien abusa: con lo que cuesta hoy cada
-- respuesta, ningún cliente normal llega. Beta 15 → 5, Inicial 5 → 3,
-- Negocio 10 → 5, Pro 15 → 10 dólares por mes (Inicial-beta, que tiene la IA
-- de Negocio, 10 → 5). El plan Dueño (la empresa dueña de la instancia) sigue sin tope y el
-- Personalizado no se toca. El tope general de todas las empresas juntas
-- (IA_TOPE_GLOBAL_USD_MES) pasa a 100 en el servidor.
--
-- Se actualiza el catálogo y la copia del plan de cada empresa que lo tiene
-- (config.plan.ia_usd_mes y config.ia.tope_usd_mes), como hace Super Admin al
-- cambiar un plan. El extra de IA del mes (config.ia.extra) no se toca.
--
-- Se puede correr más de una vez.

update public.planes set ia_usd_mes = v.usd, updated_at = now()
from (values ('beta', 5), ('inicial', 3), ('inicial-beta', 5), ('negocio', 5), ('pro', 10)) as v(id, usd)
where planes.id = v.id;

update public.workspaces w set config =
  jsonb_set(coalesce(w.config, '{}'::jsonb), '{plan,ia_usd_mes}', to_jsonb(p.ia_usd_mes))
  || jsonb_build_object('ia', coalesce(w.config -> 'ia', '{}'::jsonb) || jsonb_build_object('tope_usd_mes', p.ia_usd_mes))
from public.planes p
where p.id = w.config -> 'plan' ->> 'id'
  and p.id in ('beta', 'inicial', 'inicial-beta', 'negocio', 'pro');
