-- 0045 · Un bot por número y una cola de trabajos confiable (Bloque 16 bis).
--
-- 1. Cada WhatsApp (fila de cuentas_canal) guarda su propio bot en `bot`:
--    tarea, instrucciones, saludo y cierre, horario, herramientas y a quién
--    deriva. Lo que no está en `bot` se hereda de la configuración general
--    (vacío = igual que la general, como hasta ahora).
-- 2. Cada charla guarda de qué tema se está hablando (turnos, ventas o
--    consulta) cuando el número atiende más de una cosa: el bot trabaja un
--    tema por vez y en Chats se ve y se filtra.
-- 3. Trabajos (AU-25 y AU-26):
--    - `grupo` (la charla): de una misma charla se hace un trabajo por vez y
--      en orden, así el bot no contesta un texto sin haber escuchado el audio
--      que llegó antes. Las charlas distintas siguen en paralelo.
--    - `tomado_por`: quién lo tomó. Mientras trabaja renueva su toma y solo
--      el que lo tomó lo puede marcar; si otro lo retomó (porque el primero
--      se colgó), el primero ya no pisa nada.
-- Se puede correr más de una vez.

alter table public.cuentas_canal add column if not exists bot jsonb not null default '{}'::jsonb;
comment on column public.cuentas_canal.bot is 'Bot propio de este número (Bloque 16 bis): tareas, prompt, saludo, cierre, horario, herramientas, derivar_a. Lo que falta se hereda de la configuración general.';

alter table public.conversaciones add column if not exists tema text;
alter table public.conversaciones add column if not exists tema_at timestamptz;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'conversaciones_tema_check') then
    alter table public.conversaciones add constraint conversaciones_tema_check check (tema is null or tema in ('turnos', 'ventas', 'atencion'));
  end if;
end $$;
comment on column public.conversaciones.tema is 'De qué se está hablando ahora (turnos, ventas o atencion = consulta) cuando el número atiende varias cosas. Lo pone el bot.';
create index if not exists conversaciones_tema_idx on public.conversaciones (workspace_id, tema) where tema is not null;

alter table public.trabajos add column if not exists grupo text;
alter table public.trabajos add column if not exists tomado_por uuid;
comment on column public.trabajos.grupo is 'Trabajos del mismo grupo (una charla: conv:<id>) se hacen de a uno y en orden (AU-25).';
comment on column public.trabajos.tomado_por is 'Quién tiene tomado el trabajo ahora (AU-26): solo ese lo renueva y lo marca.';
create index if not exists trabajos_grupo_idx on public.trabajos (grupo, created_at) where grupo is not null and estado in ('pendiente', 'en_curso');

-- Toma hasta p_limite trabajos listos (o abandonados) sin pisarse con otro
-- procesador. De un mismo grupo: nada mientras otro esté en curso (y vivo), y
-- siempre el más viejo de los que están listos.
create or replace function public.halyon_tomar_trabajos(p_limite integer, p_segundos integer)
returns setof public.trabajos
language sql
set search_path = public
as $$
  update public.trabajos t
  set estado = 'en_curso',
      intentos = t.intentos + 1,
      tomado_hasta = now() + make_interval(secs => p_segundos),
      tomado_por = gen_random_uuid(),
      updated_at = now()
  where t.id in (
    select x.id from public.trabajos x
    where ((x.estado = 'pendiente' and x.proximo_at <= now())
        or (x.estado = 'en_curso' and x.tomado_hasta < now()))
      and (x.grupo is null or not exists (
        select 1 from public.trabajos o
        where o.grupo = x.grupo
          and o.id <> x.id
          and (
            (o.estado = 'en_curso' and o.tomado_hasta >= now())
            or (o.created_at < x.created_at
                and ((o.estado = 'pendiente' and o.proximo_at <= now())
                  or (o.estado = 'en_curso' and o.tomado_hasta < now())))
          )
      ))
    order by x.proximo_at
    limit p_limite
    for update skip locked
  )
  returning t.*;
$$;

revoke all on function public.halyon_tomar_trabajos(integer, integer) from public, anon, authenticated;
