// CP-4: la pantalla de inicio de Pipo sale de los datos de Hoy (sin IA):
// tarjetas según lo que pasa en el CRM y preguntas sugeridas a partir de eso.
import { describe, expect, it } from 'vitest';
import type { DatosHoy } from '@/lib/crm-api';
import { armarInicio } from './pipo-inicio';

const base = {
  ok: true,
  alcance: 'mio',
  esperan: [],
  reuniones: [],
  tareas: { vencidas: [], hoy: [] },
  oportunidades: { atrasadas: [], sin_paso: [], quietas: [] },
  numeros: { charlas_semana: 0, reuniones_semana: 0, ganadas_mes: 0, abiertas: 0 },
} as unknown as DatosHoy;

describe('inicio de Pipo (CP-4)', () => {
  it('sin nada pendiente: sin tarjetas y con las preguntas de siempre', () => {
    const r = armarInicio(base);
    expect(r.tarjetas).toEqual([]);
    expect(r.sugerencias).toContain('¿Qué tengo para hoy?');
    expect(r.accesos.map((a) => a.link)).toContain('/crm/hoy');
  });

  it('charlas que esperan y tareas vencidas: tarjetas y preguntas sobre eso', () => {
    const h = {
      ...base,
      esperan: [{ id: 'c1', derivada: true }, { id: 'c2', derivada: false }],
      tareas: { vencidas: [{ id: 't1' }], hoy: [] },
      primeros_pasos: { pasos: [{ id: 'whatsapp', titulo: 'Conectá tu WhatsApp', ayuda: '', link: '/crm/ajustes?seccion=canales', hecho: false }], hechos: 0, total: 1 },
    } as unknown as DatosHoy;
    const r = armarInicio(h);
    expect(r.tarjetas.map((t) => t.id)).toEqual(['charlas', 'tareas']);
    expect(r.tarjetas[0].titulo).toBe('2 charlas esperan respuesta');
    expect(r.tarjetas[0].texto).toMatch(/1 pide hablar con una persona/);
    expect(r.sugerencias[0]).toMatch(/responder primero/);
    expect(r.accesos[0].titulo).toBe('Conectá tu WhatsApp');
  });

  it('suma las preguntas del rubro y siempre "¿Qué podés hacer?" (Bloque 16)', () => {
    const r = armarInicio(base, { delRubro: ['¿Cómo vienen las clases de hoy?', '¿En qué clases queda lugar esta semana?'] });
    expect(r.sugerencias.slice(0, 2)).toEqual(['¿Cómo vienen las clases de hoy?', '¿En qué clases queda lugar esta semana?']);
    expect(r.sugerencias[r.sugerencias.length - 1]).toBe('¿Qué podés hacer?');
    expect(r.sugerencias.join(' ')).not.toMatch(/lo voy a pensar/);
  });

  it('los turnos por confirmar con la palabra del negocio (clases)', () => {
    const h = { ...base, turnos: { hoy: [], por_confirmar: 2, por_confirmar_proximos: [], link: null } } as unknown as DatosHoy;
    const r = armarInicio(h, { turno: { uno: 'clase', varios: 'clases' } });
    expect(r.tarjetas[0].titulo).toBe('2 clases para confirmar');
    expect(r.tarjetas[0].pregunta).toBe('¿Qué clases tengo que confirmar?');
  });

  it('en una inmobiliaria, las oportunidades se llaman consultas', () => {
    const h = { ...base, oportunidades: { atrasadas: [{ id: 'o1' }], sin_paso: [], quietas: [] } } as unknown as DatosHoy;
    const r = armarInicio(h, { oportunidad: { uno: 'consulta', varios: 'consultas' } });
    expect(r.tarjetas[0].titulo).toBe('1 consulta necesita atención');
    expect(r.tarjetas[0].pregunta).toMatch(/Qué consultas necesitan/);
  });
});
