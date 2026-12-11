-- Seed de DESARROLLO. Nunca en producción.
-- Empresa Halyon Team + usuarios del emulador de Firebase (crm/dev/auth-seed).
-- Idempotente: se puede correr varias veces.

insert into public.workspaces (id, name, slug, commercial_name, brand_color, primary_module,
  sales_enabled, appointments_enabled, ai_features_enabled, business_type, plan)
values ('00000000-0000-0000-0000-000000000001', 'Halyon Team', 'halyon', 'Halyon Team', '#1A1712', 'sales',
  true, false, true, 'Servicios digitales', 'Interno')
on conflict (id) do update set name = excluded.name, slug = excluded.slug,
  commercial_name = excluded.commercial_name, brand_color = excluded.brand_color;

insert into public.team_members (workspace_id, email, name, role, status, firebase_uid, invited_at, accepted_at)
values
  ('00000000-0000-0000-0000-000000000001', 'dueno@halyon.test',  'Dueño', 'owner',    'activo', 'dev-dueno',  now(), now()),
  ('00000000-0000-0000-0000-000000000001', 'ventas@halyon.test', 'Vendedora', 'vendedor', 'activo', 'dev-ventas', now(), now()),
  -- Invitación pendiente: al entrar con el emulador se vincula sola.
  ('00000000-0000-0000-0000-000000000001', 'invitado@halyon.test', 'Invitado', 'viewer', 'pendiente', null, now(), null)
on conflict (workspace_id, email) do nothing;

insert into public.tenant_modules (workspace_id, module_key, enabled)
values ('00000000-0000-0000-0000-000000000001', 'sales', true)
on conflict (workspace_id, module_key) do nothing;

insert into public.ai_settings (workspace_id, module_key, preferred_provider, provider_chain)
values ('00000000-0000-0000-0000-000000000001', 'sales', 'openai', array['openai'])
on conflict (workspace_id, module_key) do nothing;
