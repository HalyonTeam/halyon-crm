-- 0034 · Roles propios y datos personales (Bloque 3 de la etapa 4).
--  - rol_personalizado: el rol con nombre que creó el dueño (su id vive en
--    workspaces.config.equipo.roles_personalizados). La persona conserva su
--    rol de base en `role` (ventas, operación o solo lectura).
--  - telefono: el de la persona, que carga en Configuración → Mi cuenta.
alter table public.team_members add column if not exists rol_personalizado text;
alter table public.team_members add column if not exists telefono text;
comment on column public.team_members.rol_personalizado is 'Id de un rol propio de la empresa (config.equipo.roles_personalizados). null = el rol de siempre.';
