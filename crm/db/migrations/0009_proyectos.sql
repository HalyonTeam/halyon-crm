-- 0009 · Proyectos: montos en pesos, lo cobrado, entregables y etapas de la empresa
-- - monto / moneda / cobrado: lo que se vendió y lo que ya se cobró (ARS por defecto).
-- - servicio: qué se hace (web de presencia, catálogo, tienda, especial…), sale de la oportunidad.
-- - entregables: lista de lo que hay que entregar [{id, texto, hecho}]; el avance sale de acá.
-- - etapa_cambiada_at / terminado_at: para saber cuánto lleva cada proyecto en su etapa.
-- Las etapas se guardan en workspaces.config.proyectos.etapas (como las del embudo).

alter table public.projects add column if not exists monto numeric check (monto is null or monto >= 0);
alter table public.projects add column if not exists moneda text not null default 'ARS' check (moneda in ('ARS', 'USD'));
alter table public.projects add column if not exists cobrado numeric not null default 0 check (cobrado >= 0);
alter table public.projects add column if not exists servicio text;
alter table public.projects add column if not exists entregables jsonb not null default '[]'::jsonb check (jsonb_typeof(entregables) = 'array');
alter table public.projects add column if not exists etapa_cambiada_at timestamptz not null default now();
alter table public.projects add column if not exists terminado_at timestamptz;

comment on column public.projects.monto is 'Precio del proyecto (en la moneda de "moneda").';
comment on column public.projects.cobrado is 'Lo que ya se cobró, en la misma moneda.';
comment on column public.projects.entregables is 'Lo que hay que entregar: [{id, texto, hecho}]. El avance se calcula con esto.';

-- Los proyectos viejos en dólares pasan su monto a la columna nueva
update public.projects set monto = amount_usd, moneda = 'USD' where monto is null and amount_usd is not null;
