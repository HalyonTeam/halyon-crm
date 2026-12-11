// Backup completo de la base del CRM por la Management API de Supabase:
// estructura (SQL), datos (un JSON por tabla), migraciones históricas y avisos.
//
// Uso: node backup.mjs [ref] [carpeta]
// Por defecto: producción (SUPABASE_PROD_REF) → ./backups/crm-AAAA-MM-DD[-HHMM]/ (o BACKUP_CARPETA)
// leerBase(ref) lo arma en memoria (lo usa backup-r2.mjs).
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { sql, api, PROD_REF } from './lib.mjs';
import { dumpSchema } from './dump-schema.mjs';

/** Estructura, datos de cada tabla, migraciones, objetos de Storage y avisos. */
export async function leerBase(ref) {
  const estructura = await dumpSchema(ref);
  const tablas = await sql(ref, `
    select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r','p') order by 1`);
  const datos = {};
  const resumen = {};
  for (const { relname } of tablas) {
    const rows = await sql(ref, `select coalesce(json_agg(t), '[]'::json) as rows from public."${relname}" t`);
    datos[relname] = rows[0]?.rows ?? [];
    resumen[relname] = datos[relname].length;
  }
  const authUsers = await sql(ref, `select count(*)::int n from auth.users`);
  resumen['auth.users (solo conteo)'] = authUsers[0].n;
  let migraciones = [];
  try {
    migraciones = await sql(ref, `select version, name, statements from supabase_migrations.schema_migrations order by version`);
    resumen['migraciones históricas'] = migraciones.length;
  } catch (e) {
    console.warn('Sin migraciones históricas de Supabase (normal en desarrollo).', e.message.split('\n')[0].slice(0, 80));
  }
  const storage = await sql(ref, `select bucket_id, name, metadata->>'size' size, created_at from storage.objects order by 1, 2`);
  resumen['storage.objects'] = storage.length;
  const avisos = {};
  for (const kind of ['security', 'performance']) {
    try {
      avisos[kind] = await api(`/v1/projects/${ref}/advisors/${kind}`);
    } catch (e) {
      console.warn(`Avisos ${kind}:`, e.message);
    }
  }
  return { version: 1, ref, fecha: new Date().toISOString(), estructura, datos, resumen, migraciones, storage, avisos };
}

async function main() {
  const ref = process.argv[2] || PROD_REF;
  if (!ref) throw new Error('Falta el proyecto: node backup.mjs <ref> o SUPABASE_PROD_REF en el .env de la raíz');
  const d = new Date();
  const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  let dir = process.argv[3] || join(process.env.BACKUP_CARPETA || 'backups', `crm-${today}`);
  if (!process.argv[3] && existsSync(dir)) dir += '-' + new Date().toTimeString().slice(0, 5).replace(':', '');
  mkdirSync(join(dir, 'datos'), { recursive: true });
  console.log(`Backup de ${ref} en ${dir}`);
  const b = await leerBase(ref);
  writeFileSync(join(dir, 'estructura.sql'), b.estructura);
  for (const [t, filas] of Object.entries(b.datos)) writeFileSync(join(dir, 'datos', `${t}.json`), JSON.stringify(filas, null, 1));
  writeFileSync(join(dir, 'migraciones-supabase.json'), JSON.stringify(b.migraciones, null, 1));
  writeFileSync(join(dir, 'storage-objetos.json'), JSON.stringify(b.storage, null, 1));
  for (const [k, v] of Object.entries(b.avisos)) writeFileSync(join(dir, `avisos-${k}.json`), JSON.stringify(v, null, 1));
  writeFileSync(join(dir, 'resumen.json'), JSON.stringify({ ref, fecha: b.fecha, filas: b.resumen }, null, 1));
  console.table(b.resumen);
  return dir;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await main();
export { main as backupEnCarpeta };
