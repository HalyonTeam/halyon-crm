// AU-10: nadie usa import.meta.env entero. Si se usa como objeto, Vite mete en
// el código público todas las variables VITE_* (también las que agrega Vercel
// con el repositorio, la rama y el commit). Cada variable se lee por su nombre.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

function archivos(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return archivos(p);
    return /\.(ts|tsx)$/.test(n) && !/\.test\.tsx?$/.test(n) ? [p] : [];
  });
}

describe('variables de entorno en el código público (AU-10)', () => {
  it('import.meta.env se lee siempre por nombre, nunca entero', () => {
    const malos = archivos(join(__dirname, '..')).filter((f) => /import\.meta\.env(?!\s*\.\s*[A-Z_a-z])/.test(readFileSync(f, 'utf8').replace(/\/\/.*$/gm, '')));
    expect(malos).toEqual([]);
  });
});
