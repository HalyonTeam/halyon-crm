import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { textoAvance } from './pasos';

describe('L1 · la barra de pasos dice en qué parte está', () => {
  it('"Paso 1 de 5 · Confirmá tu mail"', () => {
    expect(textoAvance(1, 5, 'Confirmá tu mail')).toBe('Paso 1 de 5 · Confirmá tu mail');
    expect(textoAvance(2, 5)).toBe('Paso 2 de 5');
  });
  it('crear la contraseña dice su parte (CV-108: el registro ya no tiene el paso del código)', () => {
    const leer = (f: string) => readFileSync(new URL(f, import.meta.url), 'utf8');
    expect(leer('../../auth/crear-contrasena-page.tsx')).toMatch(/parte="Creá tu contraseña"/);
    expect(leer('../../auth/registro-page.tsx')).not.toContain('CodigoDeRegistro');
  });
});

describe('L2 y L4', () => {
  it('CV-109 (antes L2): adentro solo queda el primer canal y "¡Listo!", sin volver a pedir lo del alta', () => {
    const src = readFileSync(new URL('../../crm/components/primer-ingreso.tsx', import.meta.url), 'utf8');
    expect(src).toContain('¿Qué conectamos primero?');
    expect(src).not.toContain('EditorHorarios');
    expect(src).toContain('paso={PASO_FINAL_ONBOARDING}');
  });
  it('L4: con un mail que ya tiene cuenta, la pantalla lo dice y ofrece entrar', () => {
    const src = readFileSync(new URL('../../auth/registro-page.tsx', import.meta.url), 'utf8');
    expect(src).toContain('r.ya_tiene_cuenta');
    expect(src).toContain('Ir a entrar');
  });
});
