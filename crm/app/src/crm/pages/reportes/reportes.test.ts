import { describe, expect, it } from 'vitest';
import type { ReporteTurnos } from '@/lib/crm-api';
import { fraseCorta, montoConDolares, sinPermisoDeReportes, textoDias } from './page';
import { columnaDePlata, fraseTurnos } from './turnos';

const T = { oportunidad: 'oportunidad', oportunidades: 'Oportunidades', venta: 'venta', ventas: 'Ventas' };
const resumen = (n: number, ganadas: number) => ({ resumen: { oportunidades_nuevas: n, ganadas } }) as unknown as Parameters<typeof fraseCorta>[0];

describe('V2 · las cuentas de Reportes cierran y los textos dicen bien', () => {
  it('la frase no dice "de N, cerraste X" (son grupos distintos) y usa el singular', () => {
    expect(fraseCorta(resumen(24, 6), T)).toBe('Entraron 24 oportunidades y cerraste 6 ventas.');
    expect(fraseCorta(resumen(1, 0), T)).toBe('Entró 1 oportunidad y todavía no cerraste ventas.');
    expect(fraseCorta(resumen(0, 0), T)).toBe('En este período no entraron oportunidades.');
  });
  it('menos de un día va en horas', () => {
    expect(textoDias(0.25)).toBe('6 h');
    expect(textoDias(0.01)).toBe('1 h');
    expect(textoDias(3.4)).toBe('3 d');
    expect(textoDias(null)).toBe('—');
  });
  it('los dólares van aparte', () => {
    expect(montoConDolares(0, 100)).toMatch(/US/);
    expect(montoConDolares(1000)).not.toMatch(/US/);
    // CV-162: las demás monedas van aparte, con su código
    expect(montoConDolares(1000, 0, { EUR: 80 })).toMatch(/EUR\s80/);
    expect(montoConDolares(0, 0, { EUR: 80 })).not.toMatch(/\$/);
  });
});

describe('V3 · sin permiso, Reportes no es un error', () => {
  it('una vendedora sin el permiso no lo tiene; con el permiso, sí; el dueño siempre', () => {
    expect(sinPermisoDeReportes({ role: 'vendedor', permisos: { reportes: false } })).toBe(true);
    expect(sinPermisoDeReportes({ role: 'vendedor', permisos: { reportes: true } })).toBe(false);
    expect(sinPermisoDeReportes({ role: 'owner', permisos: { reportes: false } })).toBe(false);
  });
});

describe('M3 y C2 · reportes de mesas y clases', () => {
  const mesas = { resumen: { turnos: 22, atendidos: 4, no_vinieron: 2, personas: 74 }, por_servicio: [{ nombre: 'Mesa 1', turnos: 22, facturado: null, personas: 74 }] } as unknown as ReporteTurnos;
  it('en mesas, la frase suma lo mismo que la tabla (todas las reservas) y habla de personas', () => {
    expect(fraseTurnos(mesas, '30d', { uno: 'reserva', varios: 'reservas' })).toBe('Hubo 22 reservas (74 personas) y faltaron 2.');
  });
  it('sin plata no hay columna "Facturado" (ni "Clase particular $ 0")', () => {
    expect(columnaDePlata(mesas, true)).toBe(false);
    expect(columnaDePlata({ por_servicio: [{ nombre: 'Clase particular', turnos: 3, facturado: 0 }] }, true)).toBe(false);
    expect(columnaDePlata({ por_servicio: [{ nombre: 'Corte', turnos: 3, facturado: 9000 }] }, true)).toBe(true);
    expect(columnaDePlata({ por_servicio: [{ nombre: 'Corte', turnos: 3, facturado: 9000 }] }, false)).toBe(false);
  });
});
