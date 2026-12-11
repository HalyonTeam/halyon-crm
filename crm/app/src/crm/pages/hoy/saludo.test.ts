import { describe, expect, it } from 'vitest';
import type { DatosHoy } from '@/lib/crm-api';
import { cosasDelDia, saludoDeLaHora, titularDelDia } from './saludo';

const T = { reunion: 'reunión', oportunidad: 'oportunidad', oportunidades: 'Oportunidades' };
const ahora = new Date('2026-09-29T09:00:00-03:00');

function datos(extra: Partial<DatosHoy> = {}): DatosHoy {
  return {
    ok: true,
    alcance: 'mio',
    esperan: [],
    reuniones: [],
    tareas: { vencidas: [], hoy: [] },
    oportunidades: { atrasadas: [], sin_paso: [], quietas: [] },
    numeros: { charlas_semana: 0, reuniones_semana: 0, ganadas_mes: 0, abiertas: 0 },
    ...extra,
  } as DatosHoy;
}
const charla = (derivada = false) => ({ id: crypto.randomUUID(), derivada }) as unknown as DatosHoy['esperan'][number];
const opo = (id: string, monto: number | null) => ({ id, monto, moneda: 'ARS' }) as unknown as DatosHoy['oportunidades']['atrasadas'][number];

describe('saludo de Hoy (PR-9)', () => {
  it('cuenta lo que necesita atención con su color fijo, y la agenda aparte', () => {
    const d = datos({
      esperan: [charla(), charla(true)],
      oportunidades: { atrasadas: [opo('a', 500000)], sin_paso: [opo('b', 350000)], quietas: [opo('a', 500000)] },
      reuniones: [{ id: 'r', titulo: 'Demo', inicio: '2026-09-29T10:30:00-03:00', fin: '2026-09-29T11:00:00-03:00' }] as DatosHoy['reuniones'],
    });
    const cosas = cosasDelDia(d, T, ahora);
    expect(cosas.map((c) => [c.tono, c.texto])).toEqual([
      ['rojo', '2 clientes esperan respuesta (1 pide una persona)'],
      ['ambar', expect.stringMatching(/850\.000 sin seguimiento$/)],
      ['gris', 'Reunión a las 10:30'],
    ]);
    expect(titularDelDia(cosas)).toBe('Hay 2 cosas que necesitan tu atención.');
  });

  it('sin montos a la vista, cuenta las oportunidades', () => {
    const cosas = cosasDelDia(datos({ oportunidades: { atrasadas: [opo('a', null)], sin_paso: [], quietas: [] } }), T, ahora);
    expect(cosas[0].texto).toBe('1 oportunidad sin seguimiento');
    expect(titularDelDia(cosas)).toBe('Hay una cosa que necesita tu atención.');
  });

  it('al día: lo dice y sugiere qué hacer', () => {
    expect(titularDelDia([])).toBe('Estás al día. Buen momento para buscar clientes nuevos.');
    // A16: lo mismo que la tarjeta ("2/7"), no "te faltan 5"
    expect(titularDelDia([], { pasos: { hechos: 2, total: 7 } })).toBe('Estás al día. Llevás 2 de 7 pasos para dejar todo listo.');
    expect(titularDelDia([], { pasos: { hechos: 7, total: 7 } })).toBe('Estás al día. Buen momento para buscar clientes nuevos.');
    expect(titularDelDia([{ id: 'agenda', tono: 'gris', texto: 'Turno a las 11:00', link: '/crm/turnos' }], { ventas: false })).toMatch(/Compartí tu página/);
  });

  it('saluda según la hora', () => {
    expect(saludoDeLaHora(new Date(2026, 8, 29, 9))).toBe('Buen día');
    expect(saludoDeLaHora(new Date(2026, 8, 29, 15))).toBe('Buenas tardes');
    expect(saludoDeLaHora(new Date(2026, 8, 29, 22))).toBe('Buenas noches');
  });
});
