// Revisa la compilación (dist/) antes de publicarla: que no viaje al código
// público nada de desarrollo ni del despliegue. Corre al final de `pnpm build`
// (también en Vercel): si encuentra algo, la compilación falla y no se publica.
//  - AU-09 / OBS-03: los usuarios de prueba (@halyon.test, @demo.test), la
//    contraseña del emulador y la dirección del emulador de login.
//  - AU-10 / OBS-01: datos del repositorio y del despliegue (VITE_VERCEL_*).
//  - En Vercel (VERCEL=1): que la app no apunte a la API de la compu local
//    (falta VITE_API_URL en Vercel y quedaría http://localhost:3000).
// Una compilación local con el login de prueba (`vite build --mode emulador`)
// se revisa con `--permitir-login-dev` (no se publica nunca).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = fileURLToPath(new URL('../dist', import.meta.url));
const permitirLoginDev = process.argv.includes('--permitir-login-dev');

export const PROHIBIDOS = [
  { nombre: 'usuarios de prueba (@halyon.test / @demo.test)', re: /@(?:halyon|demo)\.test\b/, loginDev: true },
  { nombre: 'contraseña del emulador', re: /halyon-dev\b/, loginDev: true },
  { nombre: 'dirección del emulador de login', re: /(?:127\.0\.0\.1|localhost):9099/, loginDev: true },
  { nombre: 'datos del despliegue de Vercel', re: /VITE_VERCEL_|VERCEL_GIT_(?:REPO|COMMIT_MESSAGE|COMMIT_AUTHOR)/, loginDev: false },
  { nombre: 'la API de la compu local (falta VITE_API_URL en Vercel)', re: /(?:127\.0\.0\.1|localhost):3000/, loginDev: false, soloVercel: true },
];

function archivos(dir) {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return archivos(p);
    return /\.(js|mjs|html|css|json|webmanifest|map)$/.test(n) ? [p] : [];
  });
}

/** Lo que encontró: [{ archivo, nombre }]. */
export function revisar(dir = raiz, { loginDev = false, vercel = false } = {}) {
  const hallados = [];
  for (const f of archivos(dir)) {
    const texto = readFileSync(f, 'utf8');
    for (const p of PROHIBIDOS) {
      if (loginDev && p.loginDev) continue;
      if (p.soloVercel && !vercel) continue;
      if (p.re.test(texto)) hallados.push({ archivo: relative(dir, f), nombre: p.nombre });
    }
  }
  return hallados;
}

if (fileURLToPath(import.meta.url) === resolve(process.argv[1] ?? '')) {
  const hallados = revisar(raiz, { loginDev: permitirLoginDev, vercel: process.env.VERCEL === '1' });
  if (hallados.length) {
    console.error('✗ La compilación trae cosas que no pueden ser públicas:');
    for (const h of hallados) console.error(`  - ${h.nombre} en ${h.archivo}`);
    process.exit(1);
  }
  console.log('✓ Compilación revisada: sin usuarios de prueba, contraseñas de desarrollo ni datos del despliegue.');
}
