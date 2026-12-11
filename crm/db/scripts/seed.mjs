// Carga los seeds de crm/db/seed en el proyecto de DESARROLLO.
//   node seed.mjs            → corre todos los .sql de crm/db/seed en orden
//   node seed.mjs dev-base   → corre uno solo
// Se niega a correr contra producción.
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { sql, loadRootEnv, PROD_REF } from './lib.mjs';

loadRootEnv();
const ref = process.env.SUPABASE_DEV_REF;
if (!ref || ref === PROD_REF) {
  console.error('Los seeds son solo para el proyecto de desarrollo (SUPABASE_DEV_REF).');
  process.exit(1);
}
const dir = fileURLToPath(new URL('../seed/', import.meta.url));
const solo = process.argv[2];
const archivos = readdirSync(dir)
  .filter((f) => f.endsWith('.sql') || f.endsWith('.mjs'))
  .filter((f) => !solo || f.startsWith(solo))
  // Primero los .sql (datos base) y después los .mjs (usan esos datos)
  .sort((a, b) => Number(a.endsWith('.mjs')) - Number(b.endsWith('.mjs')) || a.localeCompare(b));
for (const f of archivos) {
  process.stdout.write(`→ ${f} … `);
  if (f.endsWith('.mjs')) {
    const mod = await import(dir + f);
    await mod.default({ sql: (q) => sql(ref, q), ref });
  } else {
    await sql(ref, readFileSync(dir + f, 'utf8'));
  }
  console.log('ok');
}
