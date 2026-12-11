// Borra de la base de desarrollo lo que dejaron las pruebas (SA-10).
// Corre solo al final de `pnpm test`; también se puede correr a mano:
//   node --env-file=.env scripts/limpiar-pruebas.mjs
import { createClient } from '@supabase/supabase-js';
import { limpiarBasuraDePruebas } from '../src/lib/basura-pruebas.js';

if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_KEY) {
  console.log('Sin base configurada: no hay nada que limpiar.');
  process.exit(0);
}
const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });
const b = await limpiarBasuraDePruebas(db);
console.log(`Limpieza de pruebas: ${b.solicitudes ?? 0} solicitudes y ${b.actividad ?? 0} movimientos borrados.`);
