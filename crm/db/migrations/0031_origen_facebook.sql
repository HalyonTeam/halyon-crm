-- 0031 · Los contactos que llegan por Facebook (Messenger) guardan su origen.
-- El origen de un contacto (lead_source) no tenía "facebook": al entrar el
-- primer mensaje de Facebook por Zernio, el contacto no se podía crear y la
-- charla quedaba sin contacto.
alter type public.lead_source add value if not exists 'facebook';
