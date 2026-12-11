-- 0103 · Sin Kapso (versión abierta).
-- Kapso fue el primer proveedor de WhatsApp. Hoy todos los canales pasan por la
-- capa de proveedores (cuentas_canal); acá se sacan el disparador que copiaba
-- el número de Kapso a cuentas_canal y las columnas viejas de la empresa.
-- Las cuentas de Kapso que hubiera quedan desconectadas (sus charlas siguen).

drop trigger if exists trg_workspaces_cuenta_kapso on public.workspaces;
drop function if exists public.workspaces_a_cuenta_kapso();

update public.cuentas_canal
set estado = 'desconectada', desconectada_at = coalesce(desconectada_at, now())
where proveedor = 'kapso' and estado <> 'desconectada';

drop index if exists public.idx_workspaces_kapso_customer;
alter table public.workspaces
  drop column if exists kapso_customer_id,
  drop column if exists kapso_phone_number_id,
  drop column if exists kapso_connected_at,
  drop column if exists kapso_setup_url,
  drop column if exists kapso_waba_id;
