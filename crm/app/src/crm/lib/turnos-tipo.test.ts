import { describe, expect, it } from 'vitest';
import { anotadosAClases, negocioDeEjemplo, ORDEN_TIPOS, seAnotaEn, tipoDe, TIPOS } from './turnos-tipo';
import { navPara } from '@/crm/config/nav';

describe('tipos de negocio de turnos (T1, Bloque 12)', () => {
  it('sin elegir, es turnos de a uno; uno desconocido también', () => {
    expect(tipoDe(null)).toBe('servicios');
    expect(tipoDe({ tipo_negocio: null } as never)).toBe('servicios');
    expect(tipoDe({ tipo_negocio: 'consultorio' } as never)).toBe('servicios');
    expect(tipoDe({ tipo_negocio: 'gastronomia' } as never)).toBe('gastronomia');
  });

  it('cada tipo tiene su nombre de sección y sus palabras', () => {
    expect(ORDEN_TIPOS.map((t) => TIPOS[t].seccion)).toEqual(['Turnos', 'Clases', 'Reservas']);
    expect(ORDEN_TIPOS.map((t) => TIPOS[t].uno)).toEqual(['turno', 'clase', 'reserva']);
  });

  it('el menú llama a la sección según el tipo de negocio', () => {
    const f = { hasSales: false, hasAppointments: true };
    const nombre = (seccion?: string) => navPara(f, 'owner', undefined, undefined, undefined, seccion ? { label: seccion } : undefined).find((i) => i.id === 'turnos')?.label;
    expect(nombre()).toBe('Turnos');
    expect(nombre(TIPOS.clases.seccion)).toBe('Clases');
    expect(nombre(TIPOS.gastronomia.seccion)).toBe('Reservas');
  });

  it('a una clase se anota gente mientras no termine y le quede lugar', () => {
    const ahora = new Date('2026-09-29T12:20:00Z').getTime();
    const clase = (fin: string, lugares: number) => ({ fin, lugares });
    expect(seAnotaEn(clase('2026-09-29T21:00:00Z', 3), ahora)).toBe(true);
    expect(seAnotaEn(clase('2026-09-29T12:50:00Z', 2), ahora), 'ya empezó, pero no terminó').toBe(true);
    expect(seAnotaEn(clase('2026-09-29T12:00:00Z', 2), ahora), 'ya terminó').toBe(false);
    expect(seAnotaEn(clase('2026-09-29T21:00:00Z', 0), ahora), 'completa').toBe(false);
  });

  it('los anotados del día son los de las clases: no cuentan los turnos de una persona ni quien faltó', () => {
    const t = (cupo: number | null, status: string) => ({ status, service: { cupo } }) as never;
    expect(anotadosAClases([t(6, 'confirmed'), t(6, 'completed'), t(6, 'pending_confirmation'), t(null, 'confirmed'), t(1, 'confirmed'), t(6, 'no_show'), t(6, 'cancelled')])).toBe(3);
    expect(anotadosAClases([])).toBe(0);
  });

  it('el ejemplo del saludo del agente nombra al negocio según su tipo', () => {
    expect(negocioDeEjemplo('turnos', 'servicios')).toBe('la peluquería');
    expect(negocioDeEjemplo('turnos', 'clases')).toBe('el estudio');
    expect(negocioDeEjemplo('turnos', 'gastronomia')).toBe('el restaurante');
    expect(negocioDeEjemplo('ventas', 'gastronomia')).toBe('la empresa');
    expect(negocioDeEjemplo(null, 'servicios')).toBe('la empresa');
  });
});
