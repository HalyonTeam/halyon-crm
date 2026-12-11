import { describe, expect, it } from 'vitest';
import { enlacesDe } from './pipo-enlaces';

const menu = [
  { id: 'hoy', label: 'Hoy', path: '/crm/hoy' },
  { id: 'conversaciones', label: 'Chats', path: '/crm/chats' },
  { id: 'turnos', label: 'Turnos', path: '/crm/turnos' },
  { id: 'tareas', label: 'Tareas', path: '/crm/tareas' },
];

describe('enlacesDe (botones en las respuestas de Pipo)', () => {
  it('en el orden en que aparecen, hasta dos', () => {
    const r = enlacesDe('Primero, confirmá los 2 turnos pendientes. Después respondé las charlas y mirá las tareas.', menu);
    expect(r.map((x) => x.texto)).toEqual(['Ver turnos', 'Ver chats']);
    expect(r[0].ruta).toBe('/crm/turnos');
  });
  it('usa el nombre del menú (Clases en un negocio de clases)', () => {
    const r = enlacesDe('Tenés 3 clases sin marcar asistencia.', [{ id: 'turnos', label: 'Clases', path: '/crm/turnos' }]);
    expect(r).toEqual([{ id: 'turnos', texto: 'Ver clases', ruta: '/crm/turnos' }]);
  });
  it('sin la sección en el menú, no hay botón', () => {
    expect(enlacesDe('Mirá las oportunidades del embudo.', menu)).toEqual([]);
  });
  it('sin palabras conocidas, nada', () => {
    expect(enlacesDe('¡Hola! ¿En qué te ayudo?', menu)).toEqual([]);
  });
  it('14/10: lleva con el filtro de lo que nombra (vencidas, sin responder, mails sin leer)', () => {
    const m = [
      { id: 'tareas', label: 'Tareas', path: '/crm/tareas' },
      { id: 'conversaciones', label: 'Chats', path: '/crm/chats' },
      { id: 'correo', label: 'Correo', path: '/crm/correo' },
    ];
    expect(enlacesDe('Tenés 3 tareas vencidas.', m)[0].ruta).toBe('/crm/tareas?filtro=vencidas');
    expect(enlacesDe('2 charlas esperan respuesta.', m)[0].ruta).toBe('/crm/chats?filtro=sin-responder');
    expect(enlacesDe('Tenés 4 mails sin leer.', m)[0]).toEqual({ id: 'correo', texto: 'Ver correo', ruta: '/crm/correo?carpeta=sin-leer' });
  });
});
