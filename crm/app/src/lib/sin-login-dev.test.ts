// AU-09 / OBS-03: los usuarios de prueba y la contraseña del emulador no
// pueden llegar al código público. Viven solo en src/auth/login-dev.tsx, que
// se carga solo si __LOGIN_DEV__ (decidido al compilar) es verdadero, y
// scripts/revisar-build.mjs frena la compilación si aparecen en dist/.
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error: script de Node sin tipos
import { revisar } from '../../scripts/revisar-build.mjs';

const SRC = join(__dirname, '..');

function archivos(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return archivos(p);
    return /\.(ts|tsx)$/.test(n) && !/\.test\.tsx?$/.test(n) ? [p] : [];
  });
}

describe('acceso de desarrollo fuera del código público (AU-09)', () => {
  it('los mails de prueba y la contraseña del emulador están solo en login-dev.tsx', () => {
    const con = archivos(SRC)
      .filter((f) => /@(?:halyon|demo)\.test\b|halyon-dev\b/.test(readFileSync(f, 'utf8')))
      .map((f) => f.slice(SRC.length + 1));
    expect(con).toEqual(['auth/login-dev.tsx']);
  });

  it('login-dev se importa solo detrás de __LOGIN_DEV__ (nunca con un import fijo)', () => {
    const quienes = archivos(SRC).filter((f) => /['"]\.\/login-dev['"]|auth\/login-dev['"]/.test(readFileSync(f, 'utf8')));
    expect(quienes.map((f) => f.slice(SRC.length + 1))).toEqual(['auth/login-page.tsx']);
    const login = readFileSync(join(SRC, 'auth/login-page.tsx'), 'utf8');
    expect(login).toMatch(/__LOGIN_DEV__\s*\?\s*lazy\(\(\)\s*=>\s*import\('\.\/login-dev'\)\)/);
    expect(login).not.toMatch(/^import .*login-dev/m);
  });

  it('el emulador de login también depende de __LOGIN_DEV__', () => {
    const fb = readFileSync(join(SRC, 'lib/firebase.ts'), 'utf8');
    expect(fb).toMatch(/__LOGIN_DEV__ \? import\.meta\.env\.VITE_FIREBASE_AUTH_EMULATOR/);
    expect(fb).toMatch(/usingAuthEmulator = __LOGIN_DEV__ &&/);
  });

  it('la revisión de la compilación encuentra lo prohibido y deja pasar lo limpio', () => {
    const dir = mkdtempSync(join(tmpdir(), 'revisar-build-'));
    try {
      writeFileSync(join(dir, 'limpio.js'), 'const a = "mail@cliente.com";');
      expect(revisar(dir)).toEqual([]);
      writeFileSync(join(dir, 'malo.js'), 'x("dueno@halyon.test","halyon-dev");fetch("http://127.0.0.1:9099");const v={VITE_VERCEL_GIT_COMMIT_SHA:1}');
      const nombres = revisar(dir).map((h: { nombre: string }) => h.nombre);
      expect(nombres).toHaveLength(4);
      // La compilación local con el login de prueba solo deja pasar lo de desarrollo, nunca lo del despliegue
      expect(revisar(dir, { loginDev: true }).map((h: { nombre: string }) => h.nombre)).toEqual(['datos del despliegue de Vercel']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('en Vercel frena si la app quedó apuntando a la API de la compu (falta VITE_API_URL); en local no', () => {
    const dir = mkdtempSync(join(tmpdir(), 'revisar-build-'));
    try {
      writeFileSync(join(dir, 'api.js'), 'const API="http://localhost:3000";');
      expect(revisar(dir)).toEqual([]);
      expect(revisar(dir, { vercel: true }).map((h: { nombre: string }) => h.nombre)).toEqual(['la API de la compu local (falta VITE_API_URL en Vercel)']);
      writeFileSync(join(dir, 'api.js'), 'const API="https://api.example.com";');
      expect(revisar(dir, { vercel: true })).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
