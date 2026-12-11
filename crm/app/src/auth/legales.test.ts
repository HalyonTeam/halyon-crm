// B9 (Bloque 18 A): para verificar el permiso de Google Calendar, la política
// de privacidad publicada tiene que decir qué se hace con esos datos, con la
// frase de "Uso Limitado" de Google. Términos y privacidad son públicas.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const legales = readFileSync(join(__dirname, 'legales-page.tsx'), 'utf8');
const rutas = readFileSync(join(__dirname, '..', 'providers', 'modules-provider.tsx'), 'utf8');

describe('términos y privacidad (B9)', () => {
  it('/terminos y /privacidad son públicas', () => {
    expect(rutas).toMatch(/path === '\/terminos' \|\| path === '\/privacidad'/);
  });

  it('la privacidad explica Google Calendar: el permiso, para qué, qué no se hace y cómo desconectarlo', () => {
    expect(legales).toMatch(/Google Calendar/);
    expect(legales).toMatch(/calendar\.events/);
    expect(legales).toMatch(/requisitos de Uso Limitado/);
    expect(legales).toMatch(/api-services-user-data-policy/);
    expect(legales).toMatch(/no se usan para entrenar modelos/);
    expect(legales).toMatch(/Lo desconectás cuando quieras/);
  });

  it('es un texto de ejemplo marcado como borrador: lo revisa quien opera la instalación', () => {
    expect(legales).toMatch(/Borrador, revisar/);
    expect(legales).toMatch(/la opera <strong>\{MARCA\.empresa\}<\/strong>/);
  });

  it('no trae nada del negocio de Halyon (beta, cobros, medición de su sitio)', () => {
    expect(legales).not.toMatch(/Dodo|halyon\.app|PostHog|píxel de Meta|Beta\.|República Argentina/);
  });
});
