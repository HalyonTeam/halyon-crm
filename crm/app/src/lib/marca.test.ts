// ON6 (Bloque 18 A): el nombre comercial, el soporte y los dominios salen de
// src/lib/marca.ts (variables VITE_MARCA_*) y de las variables de dirección.
// Maxi todavía está eligiendo el nombre: si alguien lo vuelve a escribir en
// el código, esta prueba lo frena (los comentarios no cuentan).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ATRIBUCION, MARCA, partesDelNombre, tituloDePagina, urlDeLaApp } from './marca';
import { esNombreReservado, problemaDeDireccion } from './nombres-reservados';

const SRC = join(__dirname, '..');
function archivos(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return archivos(p);
    return /\.(ts|tsx)$/.test(n) && !/\.test\.tsx?$/.test(n) ? [p] : [];
  });
}
const sinComentarios = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');

describe('marca en un solo lugar (ON6)', () => {
  it('fuera de marca.ts no quedan el nombre, el soporte ni la web de Halyon escritos', () => {
    const con = archivos(SRC)
      .filter((f) => !f.endsWith('lib/marca.ts'))
      .filter((f) => /Halyon CRM|info@halyon\.team|https:\/\/halyon\.team/.test(sinComentarios(readFileSync(f, 'utf8'))))
      .map((f) => f.slice(SRC.length + 1));
    expect(con).toEqual([]);
  });

  // Copia libre (10/12/2026): quien instala le pone su nombre con VITE_MARCA_NOMBRE. Un texto con el
  // nombre fijo seguiría diciendo «Halyon» en una instalación ajena. No cuentan los nombres de
  // componentes (HalyonFirma), variables (soporteHalyon) ni los encabezados técnicos (X-Halyon-…).
  it('ningún texto de la app nombra la marca a mano', () => {
    const con = archivos(SRC)
      .filter((f) => !f.endsWith('lib/marca.ts'))
      .filter((f) => /(?<![A-Za-z-])Halyon(?![A-Za-z-])/.test(sinComentarios(readFileSync(f, 'utf8'))))
      .map((f) => f.slice(SRC.length + 1));
    expect(con).toEqual([]);
  });

  it('sin variables quedan los valores de hoy', () => {
    expect(MARCA.nombre).toBe('Halyon');
    expect(MARCA.soporte).toBe('soporte@example.com');
    expect(partesDelNombre()).toEqual(['Halyon', '']);
    expect(partesDelNombre('Turnito')).toEqual(['Turnito', '']);
    expect(tituloDePagina('Chats')).toBe('Chats · Halyon');
    expect(tituloDePagina()).toBe('Halyon');
    expect(urlDeLaApp('example.com')).toBe('https://app.example.com');
  });
});

describe('nombres reservados en la app (ON6)', () => {
  it('avisa antes de guardar, con los mismos textos que la API', () => {
    for (const n of ['entrar', 'registro', 'crm', 'precios', 'terminos', 'privacidad', 'api', 'www']) expect(esNombreReservado(n)).toBe(true);
    expect(esNombreReservado('estudio-sol')).toBe(false);
    expect(problemaDeDireccion('registro')).toMatch(/reservada/);
    expect(problemaDeDireccion('Estudio Sol')).toMatch(/minúsculas/);
    expect(problemaDeDireccion('estudio-sol')).toBeNull();
  });
});

describe('atribución del pie (licencia AGPL con atribución)', () => {
  it('es fija a Halyon Team y el pie no usa la empresa configurable', () => {
    expect(ATRIBUCION).toEqual({ nombre: 'Halyon Team', url: 'https://halyon.team' });
    const pie = readFileSync(join(SRC, 'components/brand.tsx'), 'utf8');
    expect(pie).toContain('{ATRIBUCION.nombre}');
    expect(pie).not.toMatch(/MARCA\.(empresa|urlEmpresa)/);
  });
});

describe('quién opera la instalación (auditoría del 08/12/2026)', () => {
  it('sin variables, los términos no nombran a Halyon Team como responsable', () => {
    if (import.meta.env.VITE_MARCA_EMPRESA) return;
    expect(MARCA.empresa).not.toMatch(/halyon/i);
    expect(MARCA.urlEmpresa).not.toMatch(/halyon\.team/);
  });
});
