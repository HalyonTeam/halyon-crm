// FB-G13: al cliente nunca se le nombra el proveedor (ni Kapso ni Zernio).
// Revisa los textos que la API arma para mostrar (errores, avisos, estados):
// si nombran al proveedor, solo pueden ser para el Super Admin.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

const SRC = fileURLToPath(new URL('../src/', import.meta.url));
const archivos = (dir) => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? archivos(join(dir, f)) : f.endsWith('.js') ? [join(dir, f)] : []));
// Rutas que ve solo el Super Admin, y la ventana simulada de local
const SOLO_HALYON = /routes\/(super|super-panel|dev-zernio)\.js$/;
// Campos que terminan en pantalla (respuestas de la API y avisos del CRM)
const CAMPO_VISIBLE = /\b(error|cuerpo|titulo|ultimo_error|texto|ayuda|detalle|mensaje)\s*:\s*(['"`])((?:(?!\2).)*)\2/g;

describe('sin nombre del proveedor ante el cliente (FB-G13)', () => {
  it('ningún texto para el cliente dice Kapso ni Zernio', () => {
    const malos = [];
    for (const f of archivos(SRC)) {
      if (SOLO_HALYON.test(f)) continue;
      const lineas = readFileSync(f, 'utf8').split('\n');
      lineas.forEach((linea, i) => {
        for (const m of linea.matchAll(CAMPO_VISIBLE)) {
          if (!/kapso|zernio/i.test(m[3])) continue;
          // Los avisos al Super Admin sí pueden nombrarlo (lo dice el aviso mismo)
          if (/Super Admin/.test(lineas.slice(Math.max(0, i - 2), i + 3).join('\n'))) continue;
          malos.push(`${f.replace(SRC, '')}:${i + 1}: ${linea.trim().slice(0, 140)}`);
        }
      });
    }
    assert.deepEqual(malos, [], `Textos que nombran al proveedor:\n${malos.join('\n')}`);
  });
});
