-- 0005 · Textos por defecto del asistente.

alter table public.ai_settings
  alter column whatsapp_system_prompt set default '',
  alter column internal_system_prompt set default
    'Sos el asistente del CRM. Conocés los contactos, oportunidades, tareas y charlas de la empresa. Respondés en castellano rioplatense, breve y claro. Proponés próximos pasos concretos y pedís confirmación antes de crear o cambiar algo.',
  alter column preferred_provider set default 'openai',
  alter column provider_chain set default array['openai', 'gemini', 'anthropic'];

comment on table public.team_members is
  'Personas de cada empresa. Cada fila une un usuario de Google (firebase_uid) con una empresa y un rol.';
