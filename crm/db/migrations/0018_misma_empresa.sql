-- 0018 · La base no deja relacionar datos de dos empresas distintas (SA-03 / SEG-02).
--
-- Las claves foráneas solo revisan que el dato exista, no que sea de la misma
-- empresa. La API ya lo valida en cada ruta, pero un camino nuevo (como pasó con
-- el asistente de IA) podía colar un id ajeno. Este trigger es la segunda
-- defensa: si una fila de la empresa A apunta a un contacto, oportunidad,
-- proyecto, persona del equipo, servicio o recurso de la empresa B, se rechaza.
--
-- Uso: trigger ... execute function halyon_misma_empresa('columna', 'tabla', ...)
-- (pares columna → tabla de referencia). Solo mira las columnas que cambian.

create or replace function public.halyon_misma_empresa()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  i int;
  col text;
  tabla text;
  ref uuid;
  ref_viejo uuid;
  ok boolean;
begin
  for i in 0 .. (tg_nargs / 2 - 1) loop
    col := tg_argv[i * 2];
    tabla := tg_argv[i * 2 + 1];
    execute format('select ($1).%I::uuid', col) into ref using new;
    if ref is null then
      continue;
    end if;
    if tg_op = 'UPDATE' then
      execute format('select ($1).%I::uuid', col) into ref_viejo using old;
      -- Si no cambió ni la referencia ni la empresa, no hay nada que revisar
      if ref_viejo is not distinct from ref and old.workspace_id is not distinct from new.workspace_id then
        continue;
      end if;
    end if;
    execute format('select exists (select 1 from public.%I where id = $1 and workspace_id = $2)', tabla)
      into ok using ref, new.workspace_id;
    if not ok then
      raise exception 'No se puede: % (%) es de otra empresa', col, tg_table_name
        using errcode = '23503';
    end if;
  end loop;
  return new;
end;
$$;

revoke all on function public.halyon_misma_empresa() from public, anon, authenticated;

create trigger misma_empresa before insert or update on public.tasks
  for each row execute function public.halyon_misma_empresa('lead_id', 'leads', 'contact_id', 'contacts', 'project_id', 'projects', 'assigned_to', 'team_members', 'created_by', 'team_members', 'completed_by', 'team_members');

create trigger misma_empresa before insert or update on public.leads
  for each row execute function public.halyon_misma_empresa('contact_id', 'contacts', 'assigned_to', 'team_members', 'created_by', 'team_members');

create trigger misma_empresa before insert or update on public.projects
  for each row execute function public.halyon_misma_empresa('contact_id', 'contacts', 'lead_id', 'leads', 'assigned_to', 'team_members', 'created_by', 'team_members');

create trigger misma_empresa before insert or update on public.notas
  for each row execute function public.halyon_misma_empresa('contact_id', 'contacts', 'lead_id', 'leads', 'autor_id', 'team_members');

create trigger misma_empresa before insert or update on public.reuniones
  for each row execute function public.halyon_misma_empresa('contact_id', 'contacts', 'lead_id', 'leads', 'creada_por', 'team_members');

create trigger misma_empresa before insert or update on public.actividad
  for each row execute function public.halyon_misma_empresa('contact_id', 'contacts', 'lead_id', 'leads', 'autor_id', 'team_members');

create trigger misma_empresa before insert or update on public.conversaciones
  for each row execute function public.halyon_misma_empresa('contact_id', 'contacts', 'asignada_a', 'team_members');

create trigger misma_empresa before insert or update on public.mensajes
  for each row execute function public.halyon_misma_empresa('contact_id', 'contacts');

create trigger misma_empresa before insert or update on public.appointments
  for each row execute function public.halyon_misma_empresa('contact_id', 'contacts', 'service_id', 'services', 'staff_member_id', 'staff_members', 'created_by', 'team_members');

create trigger misma_empresa before insert or update on public.products
  for each row execute function public.halyon_misma_empresa('category_id', 'product_categories');

create trigger misma_empresa before insert or update on public.reservations
  for each row execute function public.halyon_misma_empresa('contact_id', 'contacts', 'resource_id', 'resources');
