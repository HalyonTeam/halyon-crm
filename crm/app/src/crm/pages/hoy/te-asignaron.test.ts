// Tanda 16: "Te asignaron" en Hoy y los borradores de Pipo en Chats → Comentarios.
import { describe, expect, it } from 'vitest';
import type { Comentario } from '@/lib/crm-api';
import { deAgente } from '../conversaciones/comentarios';
import { ayudaComentarios } from '../ajustes/automatizaciones';
import { queEs } from './te-asignaron';

describe('Te asignaron', () => {
  it('cada cosa con la palabra del rubro', () => {
    const ventas = { oportunidad: 'oportunidad', proyecto: 'proyecto' };
    const inmo = { oportunidad: 'consulta', proyecto: 'propiedad' };
    expect(queEs('tarea', inmo)).toBe('Tarea');
    expect(queEs('oportunidad', ventas)).toBe('Oportunidad');
    expect(queEs('oportunidad', inmo)).toBe('Consulta');
    expect(queEs('proyecto', inmo)).toBe('Propiedad');
  });
});

describe('Comentarios con Pipo', () => {
  const c = (x: Partial<Comentario>) => ({ estado: 'nuevo', agente_estado: null, ...x }) as Comentario;

  it('el borrador o el aviso de Pipo se muestran mientras el comentario espera', () => {
    expect(deAgente(c({ agente_estado: 'borrador' }))).toBe('borrador');
    expect(deAgente(c({ agente_estado: 'para_persona', estado: 'visto' }))).toBe('para_persona');
  });

  it('respondido, oculto, publicado o descartado: ya no hay nada de Pipo para hacer', () => {
    expect(deAgente(c({ agente_estado: 'borrador', estado: 'respondido' }))).toBeNull();
    expect(deAgente(c({ agente_estado: 'para_persona', estado: 'oculto' }))).toBeNull();
    expect(deAgente(c({ agente_estado: 'publicado' }))).toBeNull();
    expect(deAgente(c({ agente_estado: 'descartado' }))).toBeNull();
    expect(deAgente(c({}))).toBeNull();
  });

  it('cada opción del ajuste dice qué pasa', () => {
    expect(ayudaComentarios('apagado')).toMatch(/quedan para el equipo/);
    expect(ayudaComentarios('propone')).toMatch(/publicás, la editás o la descartás/);
    expect(ayudaComentarios('solo')).toMatch(/Quejas, insultos, spam/);
  });
});
