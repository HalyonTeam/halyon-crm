-- 0070 · Menos consultas a la base (docs/PENDIENTES.md §5 ter, lo que faltaba).
--
-- Funciones que resumen en la base lo que la API traía entero para filtrarlo o
-- contarlo en memoria, y un índice para que la charla abierta traiga solo lo
-- nuevo. Todo aditivo: no cambia ni borra nada que ya exista.
--  - contactos_pagina: la lista de Contactos de a 50, con búsqueda, filtros y
--    los resúmenes de la pantalla (total, rubros y canales).
--  - contactos_duplicados: los grupos de repetidos (mismo teléfono o mail).
--  - charlas_pagina: la lista de Chats de a 50, con todos los filtros y la
--    oportunidad abierta de cada contacto.
--  - super_consumo_empresas: el consumo del mes de todas las empresas en una
--    sola consulta (Super Admin → Empresas hacía cinco por empresa).
--  - respuestas_del_equipo: para el Laboratorio, cuántas respuestas escribió
--    el equipo en cada empresa (antes, una consulta por empresa cada 6 horas).
--
-- Va en una transacción (como todas): sin "concurrently". Se puede correr más
-- de una vez (create or replace, if not exists).

-- La charla abierta pide lo que cambió desde la última vez (mensajes nuevos,
-- estados, reacciones, transcripciones y borrados): por charla y actualización.
create index if not exists mensajes_conversacion_actualizado_idx on public.mensajes (conversacion_id, updated_at);

-- ── Buscar sin acentos (igual que la pantalla) ───────────────────────────
create or replace function public.halyon_sin_acentos(t text)
returns text
language sql
immutable
parallel safe
set search_path = pg_catalog
as $$
  select translate(lower(coalesce(t, '')), 'áàäâãåéèëêíìïîóòöôõúùüûñç', 'aaaaaaeeeeiiiiooooouuuunc');
$$;

-- ── Contactos ─────────────────────────────────────────────────────────────
-- p_miembro: quien ve "solo lo suyo" (sus oportunidades y las de nadie); null = ve todas.
-- p_embudo = false: el rol no ve oportunidades (lista sin ellas; "con" no trae ninguno).
-- p_charlas: "Último contacto" también con el último mensaje de sus charlas.
-- p_turnos: próximo turno, última visita y visitas del último año (negocios de turnos).
-- p_exportar: suma las notas (solo para "Exportar la lista").
-- Devuelve { total, filas[] } y, en la primera página, { total_todos, rubros, canales }.
create or replace function public.contactos_pagina(
  p_ws uuid,
  p_q text default null,
  p_filtro text default 'todos',
  p_canal text default null,
  p_rubro text default null,
  p_miembro uuid default null,
  p_embudo boolean default true,
  p_charlas boolean default true,
  p_turnos boolean default false,
  p_exportar boolean default false,
  p_limite integer default 50,
  p_desde integer default 0
)
returns jsonb
language plpgsql
stable
set search_path = public, pg_catalog
as $$
declare
  v_q text := nullif(public.halyon_sin_acentos(btrim(coalesce(p_q, ''))), '');
  v_digitos text := regexp_replace(coalesce(p_q, ''), '\D', '', 'g');
  v_ahora timestamptz := now();
  v_anio timestamptz := now() - interval '365 days';
  v_vivos text[] := array['requested', 'pending_confirmation', 'confirmed', 'reschedule_requested', 'human_required', 'in_progress'];
  v_total bigint;
  v_filas jsonb;
  v_extra jsonb := '{}'::jsonb;
begin
  if length(v_digitos) < 3 then v_digitos := null; end if;

  with filtrados as materialized (
    select c.id, c.created_at
    from contacts c
    where c.workspace_id = p_ws
      and c.deleted_at is null
      and (p_canal is null or c.source::text = p_canal)
      and (p_rubro is null or btrim(c.rubro) = p_rubro)
      and (
        v_q is null
        or strpos(public.halyon_sin_acentos(concat_ws(' ', c.name, c.company, c.email, c.rubro, c.ciudad, c.instagram)), v_q) > 0
        or (v_digitos is not null and strpos(regexp_replace(coalesce(c.phone, ''), '\D', '', 'g'), v_digitos) > 0)
      )
      and (
        coalesce(p_filtro, 'todos') not in ('con', 'sin')
        or (p_filtro = 'con') = (
          p_embudo and exists (
            select 1 from leads l
            where l.contact_id = c.id and l.workspace_id = p_ws and l.deleted_at is null and l.cerrada_at is null
              and (p_miembro is null or l.assigned_to is null or l.assigned_to = p_miembro)
          )
        )
      )
      and (
        coalesce(p_filtro, 'todos') not in ('proximo', 'hace_rato')
        or (p_filtro = 'proximo') = (
          exists (select 1 from appointments a where a.contact_id = c.id and a.workspace_id = p_ws and a.deleted_at is null and a.start_at >= v_ahora and a.status::text = any (v_vivos))
          or exists (select 1 from reservations r where r.contact_id = c.id and r.workspace_id = p_ws and r.deleted_at is null and r.start_at >= v_ahora and r.status::text = any (v_vivos))
        )
      )
      -- "Hace rato que no vienen": la última visita del año, hace más de 60 días
      and (
        coalesce(p_filtro, 'todos') <> 'hace_rato'
        or (
          (
            exists (select 1 from appointments a where a.contact_id = c.id and a.workspace_id = p_ws and a.deleted_at is null and a.status::text = 'completed' and a.start_at >= v_anio)
            or exists (select 1 from reservations r where r.contact_id = c.id and r.workspace_id = p_ws and r.deleted_at is null and r.status::text = 'completed' and r.start_at >= v_anio)
          )
          and not exists (select 1 from appointments a where a.contact_id = c.id and a.workspace_id = p_ws and a.deleted_at is null and a.status::text = 'completed' and a.start_at >= v_ahora - interval '60 days')
          and not exists (select 1 from reservations r where r.contact_id = c.id and r.workspace_id = p_ws and r.deleted_at is null and r.status::text = 'completed' and r.start_at >= v_ahora - interval '60 days')
        )
      )
  ),
  pagina as (
    select p.id, p.created_at from filtrados p
    order by p.created_at desc, p.id
    limit greatest(1, least(coalesce(p_limite, 50), 500)) offset greatest(0, coalesce(p_desde, 0))
  ),
  filas as (
    select c.id, c.created_at,
      jsonb_build_object(
        'id', c.id, 'name', c.name, 'company', c.company, 'phone', c.phone, 'email', c.email,
        'instagram', c.instagram, 'website', c.website, 'rubro', c.rubro, 'ciudad', c.ciudad,
        'source', c.source, 'module_key', c.module_key, 'created_at', c.created_at,
        'last_contacted_at', c.last_contacted_at,
        'ultimo_contacto_at', case when p_charlas then greatest(c.last_contacted_at, uc.ultimo) else c.last_contacted_at end,
        'leads', case when p_embudo then coalesce(ld.leads, '[]'::jsonb) else '[]'::jsonb end
      )
      || case when p_exportar then jsonb_build_object('notes', c.notes) else '{}'::jsonb end
      || case when p_turnos then jsonb_build_object('turnos', jsonb_build_object('proximo', tu.proximo, 'ultima_visita', tu.ultima_visita, 'visitas', coalesce(tu.visitas, 0))) else '{}'::jsonb end
      as fila
    from pagina
    join contacts c on c.id = pagina.id
    left join lateral (
      select max(cv.ultimo_mensaje_at) as ultimo from conversaciones cv
      where p_charlas and cv.workspace_id = p_ws and cv.contact_id = c.id
    ) uc on true
    left join lateral (
      select jsonb_agg(jsonb_build_object(
          'id', l.id, 'title', l.title, 'stage', l.stage, 'semaforo', l.semaforo, 'cerrada_at', l.cerrada_at,
          'proxima_accion_at', l.proxima_accion_at, 'assigned_to', l.assigned_to
        ) order by l.created_at desc) as leads
      from leads l
      where p_embudo and l.contact_id = c.id and l.workspace_id = p_ws and l.deleted_at is null
        and (p_miembro is null or l.assigned_to is null or l.assigned_to = p_miembro)
    ) ld on true
    left join lateral (
      select
        min(x.start_at) filter (where x.start_at >= v_ahora and x.status = any (v_vivos)) as proximo,
        max(x.start_at) filter (where x.status = 'completed') as ultima_visita,
        count(*) filter (where x.status = 'completed') as visitas
      from (
        select a.start_at, a.status::text as status from appointments a
        where p_turnos and a.contact_id = c.id and a.workspace_id = p_ws and a.deleted_at is null and a.start_at >= v_anio
        union all
        select r.start_at, r.status::text as status from reservations r
        where p_turnos and r.contact_id = c.id and r.workspace_id = p_ws and r.deleted_at is null and r.start_at >= v_anio
      ) x
    ) tu on true
  )
  select (select count(*) from filtrados), coalesce((select jsonb_agg(f.fila order by f.created_at desc, f.id) from filas f), '[]'::jsonb)
  into v_total, v_filas;

  -- La primera página trae lo que la pantalla necesita para el título y los filtros
  if coalesce(p_desde, 0) = 0 then
    select jsonb_build_object(
      'total_todos', count(*),
      'rubros', coalesce((select jsonb_agg(r order by r) from (select distinct btrim(c2.rubro) as r from contacts c2 where c2.workspace_id = p_ws and c2.deleted_at is null and nullif(btrim(c2.rubro), '') is not null) rr), '[]'::jsonb),
      'canales', coalesce((select jsonb_agg(s order by s) from (select distinct c3.source::text as s from contacts c3 where c3.workspace_id = p_ws and c3.deleted_at is null and c3.source is not null and c3.source::text not in ('directo', 'otro')) ss), '[]'::jsonb)
    )
    into v_extra
    from contacts c
    where c.workspace_id = p_ws and c.deleted_at is null;
  end if;

  return jsonb_build_object('total', v_total, 'filas', v_filas) || v_extra;
end;
$$;

-- Repetidos: mismo teléfono (últimos 10 dígitos, con 8 o más) o mismo mail.
-- Un mismo grupo de personas por teléfono y por mail sale una sola vez.
create or replace function public.contactos_duplicados(p_ws uuid)
returns jsonb
language sql
stable
set search_path = public, pg_catalog
as $$
  with c as (
    select id, name, company, phone, email, created_at,
      case when length(regexp_replace(coalesce(phone, ''), '\D', '', 'g')) >= 8 then right(regexp_replace(phone, '\D', '', 'g'), 10) end as tel,
      lower(nullif(email, '')) as mail
    from contacts
    where workspace_id = p_ws and deleted_at is null
  ),
  claves as (
    select 't:' || tel as clave, 'Mismo teléfono' as motivo, 0 as tipo, c.* from c where tel is not null
    union all
    select 'm:' || mail, 'Mismo mail', 1, c.* from c where mail is not null
  ),
  grupos as (
    select clave, min(motivo) as motivo, min(tipo) as tipo, min(created_at) as primero,
      array_agg(id order by id) as ids,
      jsonb_agg(jsonb_build_object('id', id, 'name', name, 'company', company, 'phone', phone, 'email', email, 'created_at', created_at) order by created_at, id) as contactos
    from claves
    group by clave
    having count(*) >= 2
  ),
  unicos as (
    select distinct on (ids) * from grupos order by ids, primero, tipo
  )
  select coalesce(jsonb_agg(jsonb_build_object('motivo', motivo, 'contactos', contactos) order by primero, tipo), '[]'::jsonb) from unicos;
$$;

-- ── Chats ─────────────────────────────────────────────────────────────────
-- p_estado: 'abierta' o 'archivada'. p_canales: los canales de la bandeja (null = todos).
-- p_yo: quien pide (para "Mías"). p_solo: si ve solo lo suyo, su id (suyas y de nadie).
-- p_embudo = false: sin oportunidades (y "Con oportunidad" no trae ninguna).
-- Devuelve { filas[], hay_mas }, en el orden de la bandeja.
create or replace function public.charlas_pagina(
  p_ws uuid,
  p_estado text default 'abierta',
  p_filtro text default 'abiertas',
  p_canales text[] default null,
  p_cuenta text default null,
  p_tema text default null,
  p_q text default null,
  p_yo uuid default null,
  p_solo uuid default null,
  p_embudo boolean default true,
  p_limite integer default 50,
  p_desde integer default 0
)
returns jsonb
language sql
stable
set search_path = public, pg_catalog
as $$
  with params as (
    select nullif(lower(btrim(coalesce(p_q, ''))), '') as q,
      greatest(1, least(coalesce(p_limite, 50), 300)) as limite,
      greatest(0, coalesce(p_desde, 0)) as desde
  ),
  elegidas as (
    select cv.*
    from conversaciones cv
    left join contacts ct on ct.id = cv.contact_id
    cross join params
    where cv.workspace_id = p_ws
      and cv.estado = coalesce(p_estado, 'abierta')
      and (p_canales is null or cv.canal = any (p_canales))
      and (p_cuenta is null or cv.cuenta = p_cuenta)
      and (p_tema is null or cv.tema = p_tema)
      and (p_solo is null or cv.asignada_a is null or cv.asignada_a = p_solo)
      and (p_filtro is distinct from 'sin-leer' or cv.no_leidos > 0 or cv.marcada_no_leida)
      and (p_filtro is distinct from 'sin-responder' or cv.ultimo_mensaje_direccion = 'inbound' or cv.derivada)
      and (p_filtro is distinct from 'mias' or cv.asignada_a = coalesce(p_yo, '00000000-0000-0000-0000-000000000000'::uuid))
      and (p_filtro is distinct from 'sin-asignar' or cv.asignada_a is null)
      and (p_filtro is distinct from 'derivadas' or cv.derivada)
      and (p_filtro is distinct from 'con-oportunidad' or (p_embudo and cv.contact_id is not null and exists (
        select 1 from leads l
        where l.contact_id = cv.contact_id and l.workspace_id = p_ws and l.deleted_at is null and l.cerrada_at is null
          and (p_solo is null or l.assigned_to is null or l.assigned_to = p_solo)
      )))
      and (p_filtro is distinct from 'con-turno' or (cv.contact_id is not null and (
        exists (select 1 from appointments a where a.contact_id = cv.contact_id and a.workspace_id = p_ws and a.deleted_at is null
          and a.status::text in ('requested', 'pending_confirmation', 'confirmed', 'reschedule_requested') and a.start_at > now())
        or exists (select 1 from reservations r where r.contact_id = cv.contact_id and r.workspace_id = p_ws and r.deleted_at is null
          and r.status::text in ('requested', 'confirmed') and r.start_at > now())
      )))
      and (
        params.q is null
        or strpos(lower(cv.contacto_ref), params.q) > 0
        or strpos(lower(coalesce(ct.name, '')), params.q) > 0
        or strpos(lower(coalesce(ct.company, '')), params.q) > 0
        or strpos(lower(coalesce(cv.ultimo_mensaje_texto, '')), params.q) > 0
      )
    order by cv.ultimo_mensaje_at desc nulls last, cv.id
    limit (select limite + 1 from params) offset (select desde from params)
  ),
  numeradas as (
    select e.*, row_number() over (order by e.ultimo_mensaje_at desc nulls last, e.id) as n from elegidas e
  )
  select jsonb_build_object(
    'hay_mas', count(*) > (select limite from params),
    'filas', coalesce(jsonb_agg(
      jsonb_build_object(
        'id', cv.id, 'canal', cv.canal, 'cuenta', cv.cuenta, 'externa_id', cv.externa_id, 'contacto_ref', cv.contacto_ref,
        'contact_id', cv.contact_id, 'asignada_a', cv.asignada_a, 'estado', cv.estado, 'no_leidos', cv.no_leidos,
        'marcada_no_leida', cv.marcada_no_leida, 'ultimo_mensaje_at', cv.ultimo_mensaje_at, 'ultimo_mensaje_texto', cv.ultimo_mensaje_texto,
        'ultimo_mensaje_tipo', cv.ultimo_mensaje_tipo, 'ultimo_mensaje_direccion', cv.ultimo_mensaje_direccion,
        'ultimo_entrante_at', cv.ultimo_entrante_at, 'bot_pausado', cv.bot_pausado, 'bot_pausado_por', cv.bot_pausado_por,
        'derivada', cv.derivada, 'derivada_motivo', cv.derivada_motivo, 'derivada_at', cv.derivada_at, 'tema', cv.tema,
        'tema_at', cv.tema_at, 'created_at', cv.created_at,
        'contact', (select jsonb_build_object('id', ct.id, 'name', ct.name, 'company', ct.company, 'phone', ct.phone, 'email', ct.email, 'rubro', ct.rubro, 'ciudad', ct.ciudad) from contacts ct where ct.id = cv.contact_id),
        'asignada', (select jsonb_build_object('id', tm.id, 'name', tm.name, 'email', tm.email) from team_members tm where tm.id = cv.asignada_a),
        'oportunidad', case when p_embudo and cv.contact_id is not null then (
          select jsonb_build_object('id', l.id, 'contact_id', l.contact_id, 'title', l.title, 'stage', l.stage, 'semaforo', l.semaforo,
            'proxima_accion', l.proxima_accion, 'proxima_accion_at', l.proxima_accion_at)
          from leads l
          where l.contact_id = cv.contact_id and l.workspace_id = p_ws and l.deleted_at is null and l.cerrada_at is null
            and (p_solo is null or l.assigned_to is null or l.assigned_to = p_solo)
          order by l.updated_at desc
          limit 1
        ) end
      ) order by cv.n
    ) filter (where cv.n <= (select limite from params)), '[]'::jsonb)
  )
  from numeradas cv;
$$;

-- ── Super Admin → Empresas ───────────────────────────────────────────────
-- El consumo de cada empresa entre dos fechas, todas juntas (lo mismo que
-- contaba la API de a una: IA, mensajes recibidos, enviados, del agente y turnos nuevos).
create or replace function public.super_consumo_empresas(p_ids uuid[], p_desde timestamptz, p_hasta timestamptz default now())
returns table (workspace_id uuid, ia_usd numeric, ia_pedidos bigint, mensajes_recibidos bigint, mensajes_enviados bigint, mensajes_bot bigint, turnos bigint)
language sql
stable
set search_path = public, pg_catalog
as $$
  select w.id,
    coalesce(ia.usd, 0)::numeric, coalesce(ia.n, 0)::bigint,
    coalesce(m.recibidos, 0)::bigint, coalesce(m.enviados, 0)::bigint, coalesce(m.bot, 0)::bigint,
    coalesce(t.n, 0)::bigint
  from unnest(p_ids) as w(id)
  left join (
    select ar.workspace_id, sum(ar.estimated_cost_usd) as usd, count(*) as n
    from agent_runs ar
    where ar.workspace_id = any (p_ids) and ar.created_at >= p_desde and ar.created_at < p_hasta
    group by ar.workspace_id
  ) ia on ia.workspace_id = w.id
  left join (
    select ms.workspace_id,
      count(*) filter (where ms.direction = 'inbound') as recibidos,
      count(*) filter (where ms.direction = 'outbound') as enviados,
      count(*) filter (where ms.sent_by = 'bot') as bot
    from mensajes ms
    where ms.workspace_id = any (p_ids) and ms.created_at >= p_desde and ms.created_at < p_hasta
    group by ms.workspace_id
  ) m on m.workspace_id = w.id
  left join (
    select ap.workspace_id, count(*) as n
    from appointments ap
    where ap.workspace_id = any (p_ids) and ap.deleted_at is null and ap.created_at >= p_desde and ap.created_at < p_hasta
    group by ap.workspace_id
  ) t on t.workspace_id = w.id;
$$;

-- ── Laboratorio ───────────────────────────────────────────────────────────
-- Respuestas escritas por el equipo (desde la app o el celular, sin plantillas)
-- de cada empresa desde su propia fecha. Las empresas sin ninguna no aparecen.
create or replace function public.respuestas_del_equipo(p_ids uuid[], p_desdes timestamptz[])
returns table (workspace_id uuid, cantidad bigint)
language sql
stable
set search_path = public, pg_catalog
as $$
  select d.id, count(*)::bigint
  from unnest(p_ids, p_desdes) as d(id, desde)
  join mensajes m on m.workspace_id = d.id
    and m.direction = 'outbound'
    and (m.sent_by like 'miembro:%' or m.sent_by = 'app')
    and m.type <> 'template'
    and m.created_at >= d.desde
  group by d.id;
$$;

-- Solo la API (service_role) las usa; nadie más las puede llamar.
revoke all on function public.halyon_sin_acentos(text) from public, anon, authenticated;
revoke all on function public.contactos_pagina(uuid, text, text, text, text, uuid, boolean, boolean, boolean, boolean, integer, integer) from public, anon, authenticated;
revoke all on function public.contactos_duplicados(uuid) from public, anon, authenticated;
revoke all on function public.charlas_pagina(uuid, text, text, text[], text, text, text, uuid, uuid, boolean, integer, integer) from public, anon, authenticated;
revoke all on function public.super_consumo_empresas(uuid[], timestamptz, timestamptz) from public, anon, authenticated;
revoke all on function public.respuestas_del_equipo(uuid[], timestamptz[]) from public, anon, authenticated;
grant execute on function public.halyon_sin_acentos(text) to service_role;
grant execute on function public.contactos_pagina(uuid, text, text, text, text, uuid, boolean, boolean, boolean, boolean, integer, integer) to service_role;
grant execute on function public.contactos_duplicados(uuid) to service_role;
grant execute on function public.charlas_pagina(uuid, text, text, text[], text, text, text, uuid, uuid, boolean, integer, integer) to service_role;
grant execute on function public.super_consumo_empresas(uuid[], timestamptz, timestamptz) to service_role;
grant execute on function public.respuestas_del_equipo(uuid[], timestamptz[]) to service_role;
