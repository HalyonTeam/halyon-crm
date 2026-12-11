-- 0040 · Los avisos también respetan "misma empresa" (pasada de control de la etapa 4).
--  - dispositivos_push y avisos_enviados guardan la empresa y la persona: la
--    base no deja anotar un dispositivo o un aviso de una persona en una
--    empresa que no es la suya (como el resto de las tablas, 0018).
--  - El permiso explícito, igual que en las demás tablas nuevas. Ya lo cubrían
--    los permisos por defecto de la 0013: esto lo deja a la vista.
-- Se puede correr más de una vez.
revoke all on public.dispositivos_push, public.avisos_enviados from anon, authenticated;

drop trigger if exists misma_empresa on public.dispositivos_push;
create trigger misma_empresa before insert or update on public.dispositivos_push
  for each row execute function public.halyon_misma_empresa('member_id', 'team_members');

drop trigger if exists misma_empresa on public.avisos_enviados;
create trigger misma_empresa before insert or update on public.avisos_enviados
  for each row execute function public.halyon_misma_empresa('member_id', 'team_members');
