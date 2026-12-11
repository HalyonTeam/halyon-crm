-- 0037 · IA para todos los rubros (Bloque 10 de la etapa 4, PR-2 a PR-4).
--  - contacts.memoria: "Ponerme al día" con memoria que se actualiza (PR-2):
--    resumen por contacto, hasta qué mensaje se leyó, qué busca, último
--    acuerdo, pendientes y compromisos. Se actualiza solo con los mensajes
--    nuevos, sin releer todo.
--  - conversaciones.deteccion: lo último que Pipo encontró en la charla para
--    completar el CRM solo (PR-4): hasta qué mensaje miró y qué datos nuevos
--    propuso (para no volver a gastar IA si no hay mensajes nuevos).
--  - mensajes.transcripcion ya existe (la usaba Kapso): ahora también la llena
--    la transcripción propia (PR-3). transcripcion_origen dice de dónde salió.
alter table public.contacts add column if not exists memoria jsonb;
comment on column public.contacts.memoria is 'Memoria de Pipo sobre el contacto (PR-2): { resumen, busca, ultimo_acuerdo, pendientes[], compromisos[], proximo_paso, cuando, semaforo, hasta_at, actualizado_at, fuentes: { mensajes, notas } }.';

alter table public.conversaciones add column if not exists deteccion jsonb;
comment on column public.conversaciones.deteccion is 'Datos nuevos que Pipo encontró en la charla (PR-4): { hasta_at, nuevos: { campo: { valor, confianza } }, guardados: [...], actualizado_at }.';

alter table public.mensajes add column if not exists transcripcion_origen text;
comment on column public.mensajes.transcripcion_origen is 'De dónde salió la transcripción del audio: proveedor (la mandó el canal) o propia (la hizo el CRM, PR-3).';
