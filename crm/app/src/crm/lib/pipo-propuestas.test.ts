// P3 (Bloque 17): las acciones de Pipo se confirman; lo que falta se avisa antes.
import { describe, expect, it } from 'vitest';
import type { PropuestaPipo } from '@/lib/crm-api';
import { aLocal, BOTON, deLocal, faltaAlgo, fechaDeCuando, TITULO } from './pipo-propuestas';

const etapa = (stage: string, motivo?: string): PropuestaPipo => ({
  id: 'x',
  tipo: 'etapa',
  resumen: 'Mover',
  datos: { stage, ...(motivo !== undefined ? { motivo_descarte: motivo } : {}) },
  extra: { oportunidad_id: 'o', oportunidad: 'Web', de: 'Nuevo', etapas: [{ id: 'nuevo', nombre: 'Nuevo', tipo: 'abierta' }, { id: 'descartado', nombre: 'Descartado', tipo: 'perdida' }] },
});

describe('acciones de Pipo con Confirmar', () => {
  it('cada acción tiene su título y su botón de confirmar', () => {
    for (const t of ['tarea', 'nota', 'etapa', 'proximo_paso', 'cita', 'turno', 'clase', 'reserva', 'contacto', 'respuesta'] as const) {
      expect(TITULO[t]).toBeTruthy();
      expect(BOTON[t]).toBeTruthy();
    }
    expect(BOTON.respuesta).toBe('Usar en la respuesta');
  });

  it('descartar una oportunidad pide el motivo antes de confirmar', () => {
    expect(faltaAlgo(etapa('nuevo'))).toBeNull();
    expect(faltaAlgo(etapa('descartado'))).toMatch(/por qué/);
    expect(faltaAlgo(etapa('descartado', 'Le quedó caro'))).toBeNull();
    expect(faltaAlgo(etapa('inventada'))).toMatch(/Elegí la etapa/);
  });

  it('lo vacío no se confirma', () => {
    const tarea: PropuestaPipo = { id: 't', tipo: 'tarea', resumen: '', datos: { title: '  ', due_date: null, contact_id: null, lead_id: null, assigned_to: null, status: 'pendiente', priority: 'media' }, extra: { contacto: null } };
    expect(faltaAlgo(tarea)).toMatch(/qué hay que hacer/);
    const cita: PropuestaPipo = { id: 'c', tipo: 'cita', resumen: '', datos: { titulo: 'Reunión', inicio: new Date(Date.now() - 3600_000).toISOString(), fin: new Date().toISOString(), contact_id: null, lead_id: null, origen: 'manual' }, extra: { contacto: null, cita: 'reunión', minutos: 30 } };
    expect(faltaAlgo(cita)).toMatch(/ya pasó/);
  });

  it('las fechas van y vuelven igual para el selector de fecha y hora', () => {
    const iso = new Date(2026, 9, 5, 10, 30).toISOString();
    expect(aLocal(iso)).toBe('2026-10-05T10:30');
    expect(deLocal('2026-10-05T10:30')).toBe(iso);
    expect(aLocal(null)).toBe('');
    expect(deLocal('')).toBeNull();
  });

  it('"mañana", "en 3 días"… del resumen pasan a un día a las 10', () => {
    const ahora = new Date(2026, 9, 5, 8, 0);
    expect(aLocal(fechaDeCuando('mañana', ahora))).toBe('2026-10-06T10:00');
    expect(aLocal(fechaDeCuando('en 3 días', ahora))).toBe('2026-10-08T10:00');
    expect(aLocal(fechaDeCuando('hoy', ahora))).toBe('2026-10-05T10:00');
    expect(aLocal(fechaDeCuando('hoy', new Date(2026, 9, 5, 15, 0)))).toBe('2026-10-05T16:00');
  });
});
