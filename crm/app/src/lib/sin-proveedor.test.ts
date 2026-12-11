// FB-G13: al cliente nunca se le nombra el proveedor de canales (ni Kapso ni
// Zernio). Revisa los textos de la app (sin comentarios); solo Super Admin
// (src/super) puede nombrarlos, porque lo ve únicamente Halyon.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = join(__dirname, '..');
const archivos = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => {
    const ruta = join(dir, f);
    if (statSync(ruta).isDirectory()) return ruta.endsWith(join('src', 'super')) ? [] : archivos(ruta);
    return /\.(tsx?|html)$/.test(f) && !f.endsWith('.test.ts') ? [ruta] : [];
  });

/** Saca los comentarios (// … y /* … *\/) para mirar solo lo que se muestra o se ejecuta. */
const sinComentarios = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');

describe('sin nombre del proveedor ante el cliente (FB-G13)', () => {
  it('ningún texto de la app dice Kapso ni Zernio (fuera de Super Admin)', () => {
    const malos: string[] = [];
    for (const f of archivos(SRC)) {
      sinComentarios(readFileSync(f, 'utf8'))
        .split('\n')
        .forEach((linea, i) => {
          // Palabra suelta con mayúscula: los nombres de código (kapsoApi, CuentaZernioSuper) no cuentan
          if (/\b(Kapso|Zernio)\b/.test(linea)) malos.push(`${f.replace(SRC, 'src')}:${i + 1}: ${linea.trim().slice(0, 120)}`);
        });
    }
    expect(malos).toEqual([]);
  });
});
