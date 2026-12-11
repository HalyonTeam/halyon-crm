// DN (Bloque 16): "Encontré información nueva" dato por dato.
import { describe, expect, it } from 'vitest';
import { filasIniciales, modoDeLaFranja, paraGuardar } from './datos-nuevos';

const nuevos = {
  ciudad: { valor: 'Azul', confianza: 'alta' as const, nombre: 'Ciudad' },
  rubro: { valor: 'veterinaria', confianza: 'media' as const, nombre: 'Rubro' },
  presupuesto: { valor: 'hasta $ 400.000', confianza: 'alta' as const, nombre: 'Presupuesto' },
};

describe('DN · dato por dato', () => {
  it('lo seguro viene tildado y lo "por confirmar" destildado', () => {
    const f = filasIniciales(nuevos, { contacto: true, oportunidad: true });
    expect(f.map((x) => [x.campo, x.tildado])).toEqual([
      ['ciudad', true],
      ['rubro', false],
      ['presupuesto', true],
    ]);
  });

  it('lo que el rol no puede cambiar no se tilda ni se manda (15 bis)', () => {
    const f = filasIniciales(nuevos, { contacto: true, oportunidad: false });
    expect(f.find((x) => x.campo === 'presupuesto')).toMatchObject({ puede: false, tildado: false });
    expect(paraGuardar(f.map((x) => ({ ...x, tildado: true })))).toEqual({ ciudad: 'Azul', rubro: 'veterinaria' });
  });

  it('manda solo lo tildado, con el valor corregido y sin vacíos', () => {
    const f = filasIniciales(nuevos, { contacto: true, oportunidad: true }).map((x) => (x.campo === 'ciudad' ? { ...x, valor: '  Azul, Buenos Aires ' } : x.campo === 'presupuesto' ? { ...x, valor: '  ' } : x));
    expect(paraGuardar(f)).toEqual({ ciudad: 'Azul, Buenos Aires' });
  });
});

describe('A19 · sin contacto la franja no ofrece guardar', () => {
  it('sin contacto pide agregarlo a contactos (nunca un "Guardar todo" que falla)', () => {
    expect(modoDeLaFranja(null, true)).toBe('agregar_contacto');
    expect(modoDeLaFranja(undefined, true)).toBe('agregar_contacto');
  });
  it('con contacto muestra los datos para guardar; sin datos, nada', () => {
    expect(modoDeLaFranja('c1', true)).toBe('datos');
    expect(modoDeLaFranja('c1', false)).toBe('oculta');
    expect(modoDeLaFranja(null, false)).toBe('oculta');
  });
});
