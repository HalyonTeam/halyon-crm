-- 0001 · Fuera las tablas de Wolf de la base del CRM.
-- Eran una copia vieja (última escritura 2026-07-02); el proyecto Supabase "Wolf"
-- (sfjmxfeqspcrgoczmucd) ya las tiene más completas. Además dejaban leer y
-- escribir sin login. Backup: (copia local del 24/09/2026).
drop table if exists public.wolf_copilot_checkpoints;
drop table if exists public.wolf_copilot_trades;
drop table if exists public.wolf_copilot_proposals;
