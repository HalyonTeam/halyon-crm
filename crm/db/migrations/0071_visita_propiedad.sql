-- 0071 · La visita dice a qué propiedad es y quién va (I3 e I4, 09/10/2026).
--
-- En la inmobiliaria, una visita (fila de `reuniones`) no sabía qué propiedad
-- se iba a ver ni quién del equipo la acompañaba: el título decía "Visita con
-- Juan" y el recordatorio le llegaba a todos. Ahora:
--   project_id      la propiedad (o el proyecto) de la visita, si se eligió;
--   responsable_id  quién del equipo va (le llega el recordatorio a esa persona).
-- Las dos son opcionales y valen para cualquier rubro (en ventas, una reunión
-- puede ser por un proyecto). Si se borra la propiedad o la persona, la visita
-- queda, sin el dato.
--
-- Aditiva y se puede correr más de una vez.

alter table public.reuniones add column if not exists project_id uuid references public.projects(id) on delete set null;
alter table public.reuniones add column if not exists responsable_id uuid references public.team_members(id) on delete set null;

comment on column public.reuniones.project_id is 'La propiedad (o el proyecto) de la visita o reunión, si se eligió (I4).';
comment on column public.reuniones.responsable_id is 'Quién del equipo va a la visita o reunión; le llega el recordatorio (I3).';

create index if not exists reuniones_project_idx on public.reuniones (project_id) where project_id is not null;
create index if not exists reuniones_responsable_idx on public.reuniones (responsable_id) where responsable_id is not null;

-- La base no deja apuntar a una propiedad o una persona de otra empresa (0018)
drop trigger if exists misma_empresa on public.reuniones;
create trigger misma_empresa before insert or update on public.reuniones
  for each row execute function public.halyon_misma_empresa('contact_id', 'contacts', 'lead_id', 'leads', 'creada_por', 'team_members', 'project_id', 'projects', 'responsable_id', 'team_members');
