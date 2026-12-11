// ON6 · Nombres reservados: con las páginas en <dominio>/<negocio>, ningún
// negocio puede quedarse con una ruta del producto (entrar, registro, crm…)
// ni con un subdominio de Halyon. Al crear una empresa se salta el nombre
// reservado solo; al cambiar la dirección a mano, se rechaza.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { esNombreReservado, NOMBRES_RESERVADOS, problemaDeDireccion, RUTAS_RESERVADAS } from '../src/lib/nombres-reservados.js';
import { SUBDOMINIOS_RESERVADOS } from '../src/lib/subdominios.js';

describe('nombres reservados para las páginas de los negocios (ON6)', () => {
  it('están los que pidió Maxi y las rutas públicas de la app', () => {
    for (const n of ['crm', 'entrar', 'registro', 'precios', 'ayuda', 'api', 'admin', 'login', 'app', 'www', 'soporte', 'terminos', 'privacidad', 'reservar', 'turno', 'reserva', 'tarjeta', 'regalo', 'fijo', 'producto', 'p', 'super']) {
      assert.ok(esNombreReservado(n), n);
    }
  });

  it('incluye todos los subdominios reservados (la dirección propia negocio.tudominio.com)', () => {
    for (const s of SUBDOMINIOS_RESERVADOS) assert.ok(NOMBRES_RESERVADOS.includes(s), s);
  });

  it('no distingue mayúsculas ni espacios, y deja pasar los nombres de negocios', () => {
    assert.ok(esNombreReservado(' Entrar '));
    assert.ok(esNombreReservado('REGISTRO'));
    for (const n of ['estudio-sol', 'casa-yoga', 'la-esquina', 'crm-peluqueria', 'ayudante']) assert.equal(esNombreReservado(n), false, n);
  });

  it('una dirección reservada, mal escrita o muy corta se explica en simple', () => {
    assert.match(problemaDeDireccion('entrar'), /reservada/);
    assert.match(problemaDeDireccion('Estudio Sol'), /minúsculas/);
    assert.match(problemaDeDireccion('-sol'), /minúsculas/);
    assert.match(problemaDeDireccion('peluquería'), /minúsculas/);
    assert.match(problemaDeDireccion('a'), /al menos 2/);
    assert.equal(problemaDeDireccion('estudio-sol'), null);
  });

  it('la app tiene la misma lista que la API', async () => {
    const { readFileSync } = await import('node:fs');
    const { fileURLToPath } = await import('node:url');
    const texto = readFileSync(fileURLToPath(new URL('../../app/src/lib/nombres-reservados.ts', import.meta.url)), 'utf8');
    const m = texto.match(/export const RUTAS_RESERVADAS = \[([\s\S]*?)\];/);
    assert.ok(m, 'no encontré la lista en la app');
    assert.deepEqual([...m[1].matchAll(/'([a-z0-9-]+)'/g)].map((x) => x[1]), RUTAS_RESERVADAS);
  });

  it('las rutas de la app que existen hoy están todas reservadas', async () => {
    const { readFileSync } = await import('node:fs');
    const { fileURLToPath } = await import('node:url');
    const rutas = readFileSync(fileURLToPath(new URL('../../app/src/providers/modules-provider.tsx', import.meta.url)), 'utf8');
    const primeras = [...rutas.matchAll(/path="\/([a-z]+)/g)].map((m) => m[1]);
    assert.ok(primeras.length > 5);
    for (const r of new Set(primeras)) assert.ok(RUTAS_RESERVADAS.includes(r) || SUBDOMINIOS_RESERVADOS.includes(r), `falta reservar /${r}`);
  });
});
