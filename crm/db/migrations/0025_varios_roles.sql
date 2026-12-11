-- 0025 · Más de un rol por persona (P24).
-- `roles` guarda todos sus roles (ej. ventas + administración); `role` sigue
-- siendo el principal (el de más permisos) y es el que usan los permisos.
alter table public.team_members add column if not exists roles text[];
update public.team_members set roles = array[role] where roles is null;
alter table public.team_members alter column roles set default '{}';
