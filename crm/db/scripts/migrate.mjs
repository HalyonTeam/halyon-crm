// Aplica las migraciones de crm/db/migrations en orden.
//
//   node migrate.mjs dev            → proyecto de desarrollo (SUPABASE_DEV_REF)
//   node migrate.mjs prod           → producción (SUPABASE_PROD_REF): hace backup completo
//                                     antes, salvo en una base vacía (no hay nada que respaldar)
//   node migrate.mjs <ref> --estado → solo muestra qué falta aplicar
//
// Lo aplicado se registra en halyon_meta.migraciones (fuera de `public`, así la
// API REST de Supabase no lo expone). En producción, 0000_base.sql se marca como
// aplicada sin correrla: es la foto de cómo ya estaba la base.
import { readdirSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { sql, loadRootEnv, PROD_REF } from './lib.mjs';

loadRootEnv();
const arg = process.argv[2];
const soloEstado = process.argv.includes('--estado');
const ref = arg === 'prod' ? PROD_REF : arg === 'dev' ? process.env.SUPABASE_DEV_REF : arg;
if (!ref) {
  console.error('Uso: node migrate.mjs dev|prod|<ref> [--estado] (dev y prod salen de SUPABASE_DEV_REF y SUPABASE_PROD_REF)');
  process.exit(1);
}
const esProd = ref === PROD_REF;
const dir = fileURLToPath(new URL('../migrations/', import.meta.url));
const archivos = readdirSync(dir).filter((f) => /^\d{4}_.+\.sql$/.test(f)).sort();

// Auditoría 05/10 (bajo 2): con --estado solo se mira (antes creaba el esquema antes de salir)
const hayRegistro = (await sql(ref, "select to_regclass('halyon_meta.migraciones') is not null as hay"))[0]?.hay === true;
if (!soloEstado) {
  await sql(ref, `
    create schema if not exists halyon_meta;
    revoke all on schema halyon_meta from public, anon, authenticated;
    create table if not exists halyon_meta.migraciones (
      nombre text primary key,
      aplicada_at timestamptz not null default now()
    );`);
}

const hechas = new Set(hayRegistro || !soloEstado ? (await sql(ref, 'select nombre from halyon_meta.migraciones')).map((r) => r.nombre) : []);

// 0000_base.sql es la foto de la base de cuando arrancó el proyecto: en una base
// que ya la tiene (las tablas existen pero no hay registro) se marca como
// aplicada; en una base nueva (instalación propia) se corre como las demás.
const hayTablas = (await sql(ref, "select to_regclass('public.workspaces') is not null as hay"))[0]?.hay === true;
const yaTieneBase = !hechas.has('0000_base.sql') && hayTablas;
if (esProd && yaTieneBase) {
  console.log('Producción: 0000_base.sql se marca como aplicada (es la foto de la base actual).');
  if (!soloEstado) await sql(ref, `insert into halyon_meta.migraciones (nombre) values ('0000_base.sql')`);
  hechas.add('0000_base.sql');
}

const pendientes = archivos.filter((f) => !hechas.has(f));
console.log(`${ref}: ${hechas.size} aplicadas, ${pendientes.length} pendientes${pendientes.length ? ': ' + pendientes.join(', ') : ''}`);
if (soloEstado || !pendientes.length) process.exit(0);

if (esProd && !hayTablas) {
  console.log('Base vacía (instalación nueva): no hay nada que respaldar, se migra directo.');
} else if (esProd) {
  console.log('Backup de producción antes de migrar…');
  const r = spawnSync(process.execPath, [fileURLToPath(new URL('./backup.mjs', import.meta.url))], { stdio: 'inherit' });
  if (r.status !== 0) {
    console.error('El backup falló: no se migra.');
    process.exit(1);
  }
}

for (const f of pendientes) {
  const texto = readFileSync(dir + f, 'utf8');
  process.stdout.write(`→ ${f} … `);
  try {
    // La Management API corre todo el texto en una sola transacción implícita:
    // si algo falla, no queda nada a medias.
    await sql(ref, `${texto}\n;insert into halyon_meta.migraciones (nombre) values ('${f.replace(/'/g, "''")}');`);
    console.log('ok');
  } catch (e) {
    console.log('ERROR');
    console.error(e.message);
    process.exit(1);
  }
}
