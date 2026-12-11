-- 0053 · Limpiar la campana (CV-34), foto de perfil del equipo (CV-42) y
-- descripción de quien atiende (CV-16), 02/10.
--
-- "Limpiar" saca de la campana los avisos que la persona ya vio, solo para
-- ella (el resto del equipo los sigue viendo). Se guarda en la misma fila de
-- notificaciones_leidas: `limpiada_at` es cuándo lo sacó de su lista.
--
-- Se puede correr más de una vez. La API anterior no usa esta columna, y la
-- nueva, si la columna todavía no está, muestra la campana como antes (solo
-- falla el botón).

alter table public.notificaciones_leidas add column if not exists limpiada_at timestamptz;
comment on column public.notificaciones_leidas.limpiada_at is 'CV-34: cuándo la persona sacó el aviso de su campana con "Limpiar".';

-- CV-42: la foto de perfil de cada persona del equipo, aunque no entre con
-- Google (una imagen chica, achicada en el navegador). Si la columna no está,
-- la API anda igual (no muestra fotos).
alter table public.team_members add column if not exists avatar_url text;
comment on column public.team_members.avatar_url is 'CV-42: foto de perfil que subió la persona (data URL chica o https). Si no hay, se usa la de Google.';

-- CV-16: una descripción corta de quien atiende, para la página pública
-- ("Especialista en color, 8 años de experiencia"). La foto ya estaba
-- (staff_members.avatar_url). Si la columna no está, la página anda sin ella.
alter table public.staff_members add column if not exists descripcion text;
comment on column public.staff_members.descripcion is 'CV-16: descripción corta para la página pública.';

-- CV-48: los planes y precios del sitio, en dólares. Pipo viene
-- desde el plan Inicial (corrección de Maxi del 02/10). La IA de cada plan es
-- provisoria (IA1 sin decidir). Esencial se apaga para las nuevas (las que ya
-- lo tienen siguen igual). Los cambios llegan a las empresas que ya tienen un
-- plan cuando se guarda el plan en Super Admin → Planes.
alter table public.planes add column if not exists precio_usd numeric check (precio_usd is null or precio_usd >= 0);
comment on column public.planes.precio_usd is 'CV-48: precio por mes en dólares (el del sitio).';
insert into public.planes (id, nombre, descripcion, precio_usd, usuarios, cuentas_por_canal, ia_usd_mes, incluye, agregados, orden) values
  ('inicial', 'Inicial', 'Para un profesional solo: un WhatsApp, el agente con IA, Pipo, turnos y tu página.', 19, 1, 1, 10,
    array['Un WhatsApp', 'Agente de WhatsApp con IA', 'Pipo, tu copiloto', 'Turnos y tu página', 'Contactos y Hoy'], array['Persona extra', 'Cuenta extra de un canal', 'IA extra'], 15),
  ('pro', 'Pro', 'Para gimnasios, centros y varias sedes: tres números, quince personas y reportes.', 99, 15, 3, 60,
    array['Todo lo de Negocio', 'Tres números de WhatsApp', 'Hasta 15 personas', 'Reportes'], array['Persona extra', 'Cuenta extra de un canal', 'IA extra'], 35)
on conflict (id) do update set nombre = excluded.nombre, descripcion = excluded.descripcion, precio_usd = excluded.precio_usd, usuarios = excluded.usuarios,
  cuentas_por_canal = excluded.cuentas_por_canal, ia_usd_mes = excluded.ia_usd_mes, incluye = excluded.incluye, agregados = excluded.agregados, orden = excluded.orden, updated_at = now();
update public.planes set descripcion = 'Para un local con equipo: hasta cinco personas, WhatsApp, Instagram y Facebook, recordatorios y fidelización.', precio_usd = 45, usuarios = 5, cuentas_por_canal = 1,
  incluye = array['Todo lo de Inicial', 'Hasta 5 personas', 'WhatsApp, Instagram y Facebook', 'Recordatorios', 'Fidelización'], updated_at = now()
  where id = 'negocio';
update public.planes set nombre = 'Personalizado', descripcion = 'Para lo que no entra en un plan: límites y precio a convenir con Halyon.', incluye = array['Todo lo de Pro', 'Límites a convenir'], updated_at = now() where id = 'a-medida';
update public.planes set activo = false, updated_at = now() where id = 'esencial';
