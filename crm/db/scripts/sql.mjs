// Consulta rápida a la base: node sql.mjs dev|prod "select …"
// En producción solo permite lecturas (select/with/explain).
import { sql, loadRootEnv, PROD_REF } from './lib.mjs';

loadRootEnv();
const [destino, ...resto] = process.argv.slice(2);
const consulta = resto.join(' ');
const ref = destino === 'prod' ? PROD_REF : destino === 'dev' ? process.env.SUPABASE_DEV_REF : null;
if (!ref || !consulta) {
  console.error('Uso: node sql.mjs dev|prod "select …"');
  process.exit(1);
}
if (ref === PROD_REF && !/^\s*(select|with|explain)\b/i.test(consulta)) {
  console.error('En producción solo lecturas. Los cambios van por migraciones (migrate.mjs).');
  process.exit(1);
}
const filas = await sql(ref, consulta);
if (Array.isArray(filas) && filas.length && typeof filas[0] === 'object') console.table(filas);
else console.log(filas);
