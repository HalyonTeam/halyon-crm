// Bloque 16 · Pipo por rubro y Laboratorio de Pipo (lo que se ve en pantalla;
// la API decide lo mismo y lo cumple).
import { describe, expect, it } from 'vitest';
import type { Accesos } from '@/lib/crm-api';
import { ejemploCliente, pestanaLab, pestanasLab, practicasDe, sugerenciasDelRubro, textoPractica } from './pipo-rubro';

const TODO: Accesos = { charlas: 'editar', contactos: 'editar', embudo: 'editar', proyectos: 'editar', agenda: 'editar', tareas: 'editar', turnos: 'editar' };

describe('practicar según el rubro y el tipo (P4)', () => {
  it('cada empresa practica lo suyo; con dos rubros, los dos', () => {
    expect(practicasDe({ plantillas: ['turnos'], tipo: 'gastronomia' })).toEqual(['gastronomia']);
    expect(practicasDe({ plantillas: ['turnos'], tipo: 'clases' })).toEqual(['clases']);
    expect(practicasDe({ plantillas: ['inmobiliaria'] })).toEqual(['inmobiliaria']);
    expect(practicasDe({ plantillas: ['ventas', 'turnos'], tipo: 'servicios' })).toEqual(['ventas', 'servicios']);
    expect(practicasDe({ plantillas: [] })).toEqual(['ventas']);
  });

  it('ya no dice "un comercio te escribe": dice quién escribe según el rubro, y el semáforo solo donde se vende', () => {
    expect(textoPractica('gastronomia')).toMatch(/alguien que quiere reservar una mesa/);
    expect(textoPractica('gastronomia')).not.toMatch(/semáforo|comercio/);
    expect(textoPractica('clases')).toMatch(/anotarse a una clase/);
    expect(textoPractica('ventas')).toMatch(/semáforo/);
    expect(ejemploCliente({ plantillas: ['turnos'], tipo: 'gastronomia' })).toMatch(/mesa para 4/);
  });
});

describe('quién ve cada parte del Laboratorio (P4)', () => {
  it('practicar es para todos; cómo responde (con la prueba del agente) y la prueba automática, solo dueños y administradores, y cómo responde va primero', () => {
    expect(pestanasLab(false).map((p) => p.id)).toEqual(['practicar']);
    expect(pestanasLab(true).map((p) => p.id)).toEqual(['instrucciones', 'agente', 'practicar']);
  });

  it('una dirección de dueños abierta por ventas cae en practicar; los nombres viejos andan', () => {
    expect(pestanaLab('probar', false)).toBe('practicar');
    expect(pestanaLab('agente', false)).toBe('practicar');
    expect(pestanaLab('probar', true)).toBe('instrucciones');
    expect(pestanaLab('laboratorio', true)).toBe('agente');
    expect(pestanaLab('correcciones', true)).toBe('instrucciones');
    expect(pestanaLab(null, true)).toBe('instrucciones');
    expect(pestanaLab('cualquiera', true)).toBe('instrucciones');
    expect(pestanaLab(null, false)).toBe('practicar');
  });
});

describe('preguntas de la pantalla de inicio de Pipo según el rubro (P1)', () => {
  it('turnos, clases y mesas con sus palabras', () => {
    expect(sugerenciasDelRubro({ plantillas: ['turnos'], tipo: 'servicios' }, TODO)).toContain('¿Quiénes hace rato que no vienen?');
    expect(sugerenciasDelRubro({ plantillas: ['turnos'], tipo: 'clases' }, TODO)[0]).toBe('¿Cómo vienen las clases de hoy?');
    const mesas = sugerenciasDelRubro({ plantillas: ['turnos'], tipo: 'gastronomia' }, TODO);
    expect(mesas).toContain('¿Hay mesa para 4 el sábado a la noche?');
    expect(mesas.join(' ')).not.toMatch(/oportunidad|turno/);
  });

  it('inmobiliaria y ventas; con dos rubros, de los dos', () => {
    expect(sugerenciasDelRubro({ plantillas: ['inmobiliaria'] }, TODO)).toContain('¿Qué departamentos tengo para alquilar?');
    expect(sugerenciasDelRubro({ plantillas: ['ventas'] }, TODO)).toContain('¿Qué oportunidades muevo primero hoy?');
    const mixto = sugerenciasDelRubro({ plantillas: ['ventas', 'turnos'], tipo: 'servicios' }, TODO);
    expect(mixto).toContain('¿Qué turnos tengo hoy?');
    expect(mixto).toContain('¿Qué oportunidades muevo primero hoy?');
  });

  it('no sugiere lo que el rol no ve', () => {
    const sinTurnos = sugerenciasDelRubro({ plantillas: ['turnos'], tipo: 'servicios' }, { ...TODO, turnos: 'no' });
    expect(sinTurnos.join(' ')).not.toMatch(/turnos|vienen/);
    const sinEmbudo = sugerenciasDelRubro({ plantillas: ['inmobiliaria'] }, { ...TODO, embudo: 'no' });
    expect(sinEmbudo.join(' ')).not.toMatch(/A quién le ofrezco/);
  });
});
