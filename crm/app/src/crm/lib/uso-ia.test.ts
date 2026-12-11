// IA1 (Bloque 18 B): la barra de uso de la IA. El equipo ve el porcentaje;
// los dólares, solo dueños y administradores; y siempre qué pasa al llegar al tope.
import { describe, expect, it } from 'vitest';
import { colorUsoIA, mostrarEnPipo, textosUsoIA, type UsoIA } from './uso-ia';

const base: UsoIA = { prendida: true, porcentaje: 42, estado: 'ok', vuelve_el: '2026-10-01', creditos: { prendidos: false, saldo: null } };

describe('barra de uso de la IA', () => {
  it('dice el porcentaje usado del mes', () => {
    expect(textosUsoIA(base, false).titulo).toBe('Usaste 42 % de la IA incluida este mes');
  });

  it('A24: con algo gastado y menos del 1 %, dice "menos de 1 %" (no "0 %")', () => {
    expect(textosUsoIA({ ...base, porcentaje: 0, menos_de_uno: true }, false).titulo).toBe('Usaste menos de 1 % de la IA incluida este mes');
    expect(textosUsoIA({ ...base, porcentaje: 0 }, false).titulo).toBe('Usaste 0 % de la IA incluida este mes');
  });
  it('quien no administra no ve dólares, aunque llegaran', () => {
    const conUsd = { ...base, usd: { gastado: 4.2, tope: 10, extra: 0 } };
    expect(textosUsoIA(conUsd, false).dolares).toBeNull();
    expect(JSON.stringify(textosUsoIA(conUsd, false))).not.toMatch(/US\$/);
  });

  it('dueños y administradores ven los dólares (y lo extra del mes)', () => {
    const t = textosUsoIA({ ...base, usd: { gastado: 4.2, tope: 10, extra: 2 } }, true);
    expect(t.dolares).toMatch(/US\$ 4,20 de US\$ 10,00/);
    expect(t.dolares).toMatch(/incluye US\$ 2,00 extra/);
  });

  it('siempre explica qué pasa al llegar al tope', () => {
    expect(textosUsoIA(base, false).detalle).toMatch(/Al llegar al 100 %, el agente y Pipo se pausan/);
    expect(textosUsoIA(base, false).detalle).toMatch(/sigue andando/);
  });

  it('en el tope: se pausó, cuándo vuelve y a quién pedirle más', () => {
    const tope = { ...base, porcentaje: 100, estado: 'tope' as const };
    expect(textosUsoIA(tope, false).detalle).toMatch(/Se terminó la IA incluida este mes/);
    expect(textosUsoIA(tope, false).detalle).toMatch(/Vuelve el 1 de octubre/);
    expect(textosUsoIA(tope, false).detalle).toMatch(/quien administra/);
    expect(textosUsoIA(tope, true).detalle).toMatch(/escribinos/);
  });

  it('colores y cuándo aparece en el panel de Pipo', () => {
    expect(colorUsoIA('ok')).toBe('bg-acento');
    expect(colorUsoIA('cerca')).toBe('bg-ambar');
    expect(colorUsoIA('tope')).toBe('bg-rojo-punto');
    expect(mostrarEnPipo(base)).toBe(false);
    expect(mostrarEnPipo({ ...base, estado: 'cerca', porcentaje: 85 })).toBe(true);
    expect(mostrarEnPipo({ ...base, estado: 'tope', porcentaje: 100 })).toBe(true);
    expect(mostrarEnPipo({ ...base, prendida: false, estado: 'apagada' })).toBe(false);
    expect(mostrarEnPipo(null)).toBe(false);
  });
});
