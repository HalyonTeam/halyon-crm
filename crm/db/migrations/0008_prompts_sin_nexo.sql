-- 0008 · Prompts de IA sin la marca vieja
-- Las columnas traían por defecto prompts de "Nexo Studio" (y el de WhatsApp
-- pedía dar rangos de precios). Ahora el valor por defecto es vacío: la API usa
-- el prompt de la plantilla de la empresa y siempre agrega las reglas fijas
-- (nunca precios ni plazos).
-- Solo se vacían las filas que tienen exactamente el texto por defecto viejo;
-- los prompts escritos a mano no se tocan.

alter table public.ai_settings alter column whatsapp_system_prompt set default '';
alter table public.ai_settings alter column internal_system_prompt set default '';

update public.ai_settings
set whatsapp_system_prompt = ''
where whatsapp_system_prompt like 'Sos María, asistente de Nexo Studio.%';

update public.ai_settings
set internal_system_prompt = ''
where internal_system_prompt like 'Sos el asistente del CRM de Nexo Studio.%';
