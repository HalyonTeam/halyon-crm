-- 0032 · Catálogo de planes (SA-5, Bloque 1 de la etapa 4).
-- Los planes se definen una vez (nombre, qué incluye, límites, precio cuando
-- exista) y se asignan a cada empresa, en vez de cargarlos a mano empresa por
-- empresa. La empresa guarda una copia en workspaces.config.plan con el id
-- del plan (así lo que ya leía config.plan sigue andando); al cambiar el
-- catálogo, la API actualiza la copia de las empresas con ese plan.
--
-- Valores provisorios (docs/crm-plan-etapa-4.md, 4 bis): Prueba, Esencial,
-- Negocio y A medida, sin precio. Se cambian desde Super Admin → Planes.

create table public.planes (
  id text primary key check (id ~ '^[a-z0-9-]{2,40}$'),
  nombre text not null,
  descripcion text not null default '',
  precio_ars numeric check (precio_ars is null or precio_ars >= 0),
  usuarios integer check (usuarios is null or usuarios >= 1),
  cuentas_por_canal integer check (cuentas_por_canal is null or cuentas_por_canal >= 0),
  ia_usd_mes numeric check (ia_usd_mes is null or ia_usd_mes >= 0),
  incluye text[] not null default '{}',
  agregados text[] not null default '{}',
  orden integer not null default 0,
  activo boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.planes is 'Catálogo de planes del CRM (Super Admin → Planes). null en un límite = sin límite.';
comment on column public.planes.cuentas_por_canal is 'Cuántas cuentas de cada canal (WhatsApp, Instagram, Facebook) puede conectar la empresa.';
comment on column public.planes.agregados is 'Lo que se puede sumar aparte (cuenta extra, IA extra…). Sin precio hasta que Maxi lo defina.';

alter table public.planes enable row level security;
revoke all on public.planes from anon, authenticated;

insert into public.planes (id, nombre, descripcion, usuarios, cuentas_por_canal, ia_usd_mes, incluye, agregados, orden) values
  ('prueba', 'Prueba', 'Para conocer el CRM: una persona y un WhatsApp, con poca IA.', 1, 1, 2,
    array['Chats de WhatsApp', 'Contactos y embudo', 'Hoy y tareas'], array['Persona extra', 'Cuenta extra de un canal', 'IA extra'], 10),
  ('esencial', 'Esencial', 'Para un negocio chico que atiende por WhatsApp e Instagram.', 3, 1, 10,
    array['Chats de WhatsApp, Instagram y Facebook', 'Contactos y embudo', 'Bot de WhatsApp', 'Hoy y tareas'], array['Persona extra', 'Cuenta extra de un canal', 'IA extra'], 20),
  ('negocio', 'Negocio', 'Para un equipo con varias cuentas y el bot trabajando todo el día.', 8, 3, 30,
    array['Todo lo de Esencial', 'Varias cuentas por canal', 'Reportes', 'Copiloto con IA'], array['Persona extra', 'Cuenta extra de un canal', 'IA extra'], 30),
  ('a-medida', 'A medida', 'Límites a convenir con Halyon.', null, null, null,
    array['Todo lo de Negocio', 'Límites a convenir'], array[]::text[], 40);
