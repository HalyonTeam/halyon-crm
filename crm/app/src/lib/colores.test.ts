/**
 * Colores con significado fijo (PR-10), revisados en el código:
 *   rojo   = problema, atrasado o error
 *   ámbar  = necesita atención (sin leer, por confirmar, sin seguimiento)
 *   verde  = hecho, conectado o sano
 *   violeta (Halyon) = IA, acción inteligente o destacado; nunca una alerta
 *   gris   = secundario
 * Esta prueba busca en toda la app los usos que rompen la regla.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SRC = fileURLToPath(new URL('..', import.meta.url));

function archivos(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return archivos(p);
    return /\.tsx?$/.test(n) && !/\.test\.tsx?$/.test(n) ? [p] : [];
  });
}

const LINEAS = archivos(SRC).flatMap((p) =>
  readFileSync(p, 'utf8')
    .split('\n')
    .map((texto, i) => ({ donde: `${relative(SRC, p)}:${i + 1}`, texto })),
);

const VIOLETA = /(bg|text|border|ring|fill|stroke)-violeta/;
/** Palabras de alerta o de "sin leer": ahí nunca va el violeta. */
const ALERTA = /no_leidos|sinLeer|sin_leer|sin leer|nuev[oa]s?\b|avisoEnMas|vencid|atrasad|error|falla|Contador|contador|pendiente/i;

describe('colores con significado fijo (PR-10)', () => {
  it('el violeta nunca marca una alerta, algo sin leer o un contador', () => {
    const mal = LINEAS.filter((l) => VIOLETA.test(l.texto) && ALERTA.test(l.texto)).map((l) => `${l.donde}  ${l.texto.trim().slice(0, 120)}`);
    expect(mal).toEqual([]);
  });

  it('los contadores y avisos de "sin leer" no usan violeta en ningún lado', () => {
    for (const archivo of ['crm/layout/components/nav-badges.tsx', 'crm/layout/components/mobile-bars.tsx', 'crm/layout/components/notifications.tsx', 'crm/pages/conversaciones/lista.tsx', 'crm/pages/correo/page.tsx']) {
      const conVioleta = LINEAS.filter((l) => l.donde.startsWith(`${archivo}:`) && VIOLETA.test(l.texto)).map((l) => l.donde);
      expect(conVioleta, archivo).toEqual([]);
    }
  });

  it('el verde es para lo hecho, conectado o sano (no para categorías)', () => {
    const mal = LINEAS.filter((l) => /(bg|text|border)-verde/.test(l.texto) && /fuente === 'turno'|categor/i.test(l.texto)).map((l) => l.donde);
    expect(mal).toEqual([]);
  });

  it('el ámbar es para lo que necesita atención (las notas internas no son alertas)', () => {
    const mal = LINEAS.filter((l) => /(bg|text|border)-ambar/.test(l.texto) && /tipo === 'nota'|interna/i.test(l.texto)).map((l) => l.donde);
    expect(mal).toEqual([]);
  });
});
