-- 0061 · Auditoría de seguridad del 05/10/2026 (bajo 1).
--
-- 0013 sacó los permisos por defecto a anon y authenticated, pero no a PUBLIC:
-- una función nueva en `public` quedaba ejecutable por cualquiera (hoy las
-- seis que lo heredan son triggers, sin un riesgo real). De acá en adelante,
-- las funciones nuevas no se pueden ejecutar salvo que se dé el permiso a
-- propósito; la API (service_role) lo mantiene.
-- Se puede correr más de una vez.

-- El permiso a PUBLIC es el general de Postgres: por esquema no se puede sacar, va la forma general
alter default privileges revoke execute on functions from public;
alter default privileges in schema public grant execute on functions to service_role;
