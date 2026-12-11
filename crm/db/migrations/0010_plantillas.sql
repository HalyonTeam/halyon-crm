-- 0010 · Plantillas por rubro.
-- Las plantillas (Ventas, Inmobiliaria, Turnos) viven en la API
-- (crm/api/src/services/plantillas.js). En la versión abierta no se guarda
-- ninguna configuración propia: cada empresa arranca con su plantilla.

comment on column public.leads.campos is 'Campos extra que define la plantilla de la empresa (ej. Inmobiliaria: zona, presupuesto, ambientes).';

-- "Necesidad" ya no es solo la de Halyon: cada plantilla define las suyas
-- (ej. Inmobiliaria: compra, alquiler, venta, tasación). La API valida contra
-- la plantilla de la empresa; la base solo pide un identificador prolijo.
alter table public.leads drop constraint if exists leads_necesidad_check;
alter table public.leads add constraint leads_necesidad_check check (necesidad is null or necesidad ~ '^[a-z0-9_]{1,40}$');
