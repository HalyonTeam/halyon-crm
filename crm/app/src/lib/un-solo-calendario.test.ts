/** A9.1: todas las fechas y horas se eligen con el mismo componente (components/halyon/fecha.tsx). */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SRC = fileURLToPath(new URL('..', import.meta.url));
const archivos = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? archivos(p) : /\.tsx$/.test(n) ? [p] : [];
  });

describe('un solo calendario (A9.1)', () => {
  it('no quedan campos de fecha u hora del navegador', () => {
    const nativos = archivos(SRC).flatMap((p) =>
      readFileSync(p, 'utf8')
        .split('\n')
        .map((l, i) => (/type=["'{]+(date|datetime-local|time)["'}]/.test(l) ? `${relative(SRC, p)}:${i + 1}` : null))
        .filter((x): x is string => !!x),
    );
    expect(nativos).toEqual([]);
  });
});
