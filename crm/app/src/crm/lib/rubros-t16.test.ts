import { describe, expect, it } from 'vitest';
import { etapaDeCita, tieneCitaPorVenir, type Etapa } from './embudo';
import { navPara } from '@/crm/config/nav';
import { opcionesDePropiedad, tituloDeCita } from '@/crm/components/reunion-form';
import { textoNoVino, turnoEnTexto } from '@/crm/components/sumar-sello';

const ETAPAS: Etapa[] = [
  { id: 'nuevo', nombre: 'Consulta nueva', tipo: 'abierta', rol: 'nuevo' },
  { id: 'interesado', nombre: 'Interesado', tipo: 'abierta', rol: 'interesado' },
  { id: 'visita', nombre: 'Visita agendada', tipo: 'abierta', rol: 'reunion' },
  { id: 'cerrada', nombre: 'Operación cerrada', tipo: 'ganada' },
];

describe('I3 · pasar a "Visita agendada" abre el formulario', () => {
  it('la etapa de la cita es la del rol "reunion" (o, si no tiene rol, la de id "visita")', () => {
    expect(etapaDeCita(ETAPAS)?.id).toBe('visita');
    expect(etapaDeCita(ETAPAS.map(({ rol: _r, ...e }) => e))?.id).toBe('visita');
    expect(etapaDeCita(ETAPAS.filter((e) => e.id !== 'visita'))).toBeNull();
  });

  it('solo si no tiene una visita por venir', () => {
    const ahora = Date.parse('2026-10-09T12:00:00Z');
    expect(tieneCitaPorVenir([], ahora)).toBe(false);
    expect(tieneCitaPorVenir([{ inicio: '2026-10-08T12:00:00Z', estado: 'agendada' }], ahora)).toBe(false);
    expect(tieneCitaPorVenir([{ inicio: '2026-10-10T12:00:00Z', estado: 'cancelada' }], ahora)).toBe(false);
    expect(tieneCitaPorVenir([{ inicio: '2026-10-10T12:00:00Z', estado: 'agendada' }], ahora)).toBe(true);
  });
});

describe('I4 · la visita dice a qué propiedad es', () => {
  it('el título lleva la propiedad, como cuando la agenda el agente', () => {
    expect(tituloDeCita('Visita', 'Franco', 'Depto San Martín 845')).toBe('Visita a Depto San Martín 845 con Franco');
    expect(tituloDeCita('Visita', 'Franco')).toBe('Visita con Franco');
    expect(tituloDeCita('Reunión')).toBe('Reunión');
  });

  it('primero las que le pueden servir, después el resto de la cartera (sin repetir)', () => {
    const sugeridas = [{ id: 'b', nombre: 'Casa B' }];
    const cartera = [{ id: 'a', nombre: 'Depto A' }, { id: 'b', nombre: 'Casa B' }];
    expect(opcionesDePropiedad(sugeridas, cartera).map((p) => p.id)).toEqual(['b', 'a']);
  });
});

describe('Proyectos fuera del menú en una empresa que vende productos', () => {
  const ids = (xs: { id: string }[]) => xs.map((x) => x.id);
  it('apagado no va en el menú; sin el dato, sí', () => {
    expect(ids(navPara({ hasSales: true, hasAppointments: false, proyectos: false }, 'owner'))).not.toContain('proyectos');
    expect(ids(navPara({ hasSales: true, hasAppointments: false }, 'owner'))).toContain('proyectos');
  });
});

describe('T1 · "¿Vino a este turno?" antes de sellar', () => {
  const t = { tipo: 'turno' as const, id: 't1', que: 'Corte', inicio: '2026-10-09T13:00:00Z', cuando: 'jueves 9 de octubre, 10:00' };
  it('muestra el turno y, si no vino, avisa que no se sumó', () => {
    expect(turnoEnTexto(t)).toBe('Corte · jueves 9 de octubre, 10:00');
    expect(textoNoVino(t)).toBe('Quedó como que no vino a su turno (jueves 9 de octubre, 10:00). No se sumó en la tarjeta.');
    expect(textoNoVino({ ...t, tipo: 'reserva' })).toMatch(/a su reserva/);
  });
});
