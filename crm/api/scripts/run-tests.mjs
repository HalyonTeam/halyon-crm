// Corre los tests de la API. Si el emulador de Firebase Auth no está prendido,
// lo levanta solo para los tests (firebase emulators:exec) y lo apaga al final.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('..', import.meta.url));
const extra = process.argv.slice(2);
const nodeArgs = ['--env-file-if-exists=.env', '--test', '--test-concurrency=1', ...(extra.length ? extra : ['test/**/*.test.mjs'])];

const emulatorUp = await fetch('http://127.0.0.1:9099/').then(() => true).catch(() => false);
let r;
if (emulatorUp) {
  r = spawnSync(process.execPath, nodeArgs, { cwd: here, stdio: 'inherit' });
} else {
  console.log('Emulador de login apagado: lo levanto para los tests…');
  const cmd = [process.execPath, ...nodeArgs].map((a) => `'${a.replace(/'/g, `'\\''`)}'`).join(' ');
  r = spawnSync('npx', ['-y', 'firebase-tools@14', 'emulators:exec', '--only', 'auth', '--project', process.env.FIREBASE_PROJECT_ID || 'demo-halyon', '--config', '../dev/firebase.json', cmd], { cwd: here, stdio: 'inherit' });
}
// Red de seguridad (SA-10): lo que haya quedado de las pruebas se borra al final
spawnSync(process.execPath, ['--env-file-if-exists=.env', 'scripts/limpiar-pruebas.mjs'], { cwd: here, stdio: 'inherit' });
process.exit(r.status ?? 1);
