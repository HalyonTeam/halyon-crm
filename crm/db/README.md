# Base de datos del CRM

Supabase (Postgres 17). Conviene tener dos proyectos: uno de producción y otro de desarrollo.

| Proyecto | Variable | Para qué |
|---|---|---|
| **Producción** | `SUPABASE_PROD_REF` | La base real. Solo la toca la API con la service key. |
| **Desarrollo** | `SUPABASE_DEV_REF` | Local y pruebas. Se recrea desde las migraciones. Si no tenés token de la Management API para ese proyecto, los scripts van directo a Postgres con `SUPABASE_DEV_DB_PASSWORD`. |

Los scripts leen `SUPABASE_ACCESS_TOKEN` y la referencia del proyecto del entorno (o de `.env.local` en la raíz) y hablan con la Management API de Supabase: no hace falta `psql` ni la CLI.

## Migraciones

- `migrations/0000_base.sql` arma la estructura inicial; las siguientes (`NNNN_que_hace.sql`) la van cambiando, en orden.
- Cada cambio de base es un archivo nuevo. No se editan las ya aplicadas.
- Lo aplicado queda registrado en `halyon_meta.migraciones` (fuera de `public`).

```bash
node --env-file=.env crm/db/scripts/migrate.mjs TU-REFERENCIA --estado   # qué falta aplicar
node --env-file=.env crm/db/scripts/migrate.mjs TU-REFERENCIA            # aplicar
node --env-file=.env crm/db/scripts/migrate.mjs prod                     # la de SUPABASE_PROD_REF: hace backup completo antes
```

## Copias de seguridad

**Desde tu compu:** `node crm/db/scripts/backup.mjs` guarda en `backups/crm-AAAA-MM-DD/` (o en la carpeta de `BACKUP_CARPETA`): estructura, datos de cada tabla (`datos/*.json`), metadatos de Storage y los avisos de seguridad y rendimiento de Supabase. `migrate.mjs prod` lo corre solo antes de cada migración.

**Todos los días, en el servidor:** el servicio `backup` de `docker-compose.yml` (se prende con `docker compose --profile backup up -d`) corre `crm/db/backup/diario.mjs` a la hora de `BACKUP_HORA`. Usa la misma clave que la API (`SUPABASE_URL` y `SUPABASE_SERVICE_KEY`) y un bucket compatible con S3 (Cloudflare R2, Backblaze B2, AWS…) con `R2_ENDPOINT`, `R2_BUCKET`, `R2_ACCESS_KEY_ID` y `R2_SECRET_ACCESS_KEY`. Conviene un token que **solo** pueda leer y escribir ese bucket. Sube:

- `crm/<nombre>/diario/AAAA-MM-DD.json.gz`: los datos de todas las tablas (últimos 15 días) y `mensual/AAAA-MM.json.gz` (12 meses). La estructura sale de las migraciones.
- `crm/<nombre>/medios/<ruta>`: los archivos del bucket `medios` (fotos, audios, documentos), solo los nuevos o cambiados (huella en `medios-indice.json`).
- `crm/<nombre>/ultimo-ok.json`: la marca del último backup bueno. Si la API tiene las mismas variables `R2_*`, la mira cada 6 horas y, si pasan más de 26 horas sin backup, manda un mail a los Super Admin.

`<nombre>` es `BACKUP_NOMBRE` (por defecto `produccion`). Si falla, reintenta a la hora siguiente (hasta 3 veces). Opcional: `BACKUP_PING_URL` (por ejemplo healthchecks.io) recibe un aviso por cada backup bueno y cada falla, y te avisa si un día no llega nada aunque el servidor esté caído.

**Restaurar:** `node crm/db/scripts/restaurar.mjs r2:crm/produccion/diario/AAAA-MM-DD.json.gz dev --vaciar [--con-archivos]` carga ese backup en la base de desarrollo (con la estructura ya aplicada por las migraciones): vacía, carga las tablas en el orden de sus claves foráneas con los triggers apagados, acomoda las secuencias y compara las cantidades. Con `--con-archivos` también vuelve a subir los archivos al bucket `medios` y los verifica byte a byte. Para producción hace falta además `--confirmo-produccion` (y un backup antes). Para leer desde R2 usa la API de Cloudflare: `CLOUDFLARE_ACCOUNT_ID` y `R2_BACKUPS_TOKEN` (o `CLOUDFLARE_API_TOKEN`).

Probá una restauración en la base de desarrollo de vez en cuando: un backup que nunca se restauró no está probado.

## Datos de ejemplo (solo desarrollo)

`node crm/db/scripts/seed.mjs <nombre>` corre los archivos de `seed/` en el proyecto de desarrollo (`dev-base`, `dev-demo`, `dev-inmobiliaria`, `dev-turnos-tipos`). Se niega a correr en producción.

## Seguridad de la base

- **Solo la API entra** (migración `0013_solo_la_api.sql`): RLS prendido en todas las tablas, **sin políticas** y sin permisos para `anon` ni `authenticated` (tablas, secuencias, funciones y lo que se cree después). Con la clave pública todo responde 401.
- Storage: bucket `medios` privado; los archivos se ven con links firmados de corta duración que da la API.
- Mensajes de proveedores sin repetir: índice único por `(workspace_id, channel, external_id)` (`0014`).
- Auditoría del Super Admin en `auditoria` (`0012`), solo la API.
