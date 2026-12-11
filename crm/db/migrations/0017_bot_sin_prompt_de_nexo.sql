-- 0017 · El bot deja de usar el prompt viejo de Nexo Studio
-- El prompt guardado del bot de Halyon (ai_settings.whatsapp_system_prompt)
-- todavía era el de Nexo Studio y le ganaba al prompt de Halyon
-- (workspaces.config.bot.prompt_base, armado con la estrategia comercial).
-- Vacío = usa el de Halyon. Se puede volver a editar en Configuración → WhatsApp.
update public.ai_settings
set whatsapp_system_prompt = ''
where whatsapp_system_prompt ilike '%nexo studio%';
