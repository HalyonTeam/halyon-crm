import { describe, expect, it } from 'vitest';
import { hayQueElegirNumero, herramientasDeTareas, loPropio, numeroElegido, tareasParaGuardar, textoHorario } from './bot-numero';

const nombre = (t: string) => ({ turnos: 'Turnos', ventas: 'Ventas', atencion: 'Atención al cliente' })[t] ?? t;

describe('bot por número (Bloque 16 bis)', () => {
  it('con un solo número no hay selector: la pantalla queda igual que siempre', () => {
    expect(hayQueElegirNumero([{ id: 'a' }])).toBe(false);
    expect(numeroElegido('a', [{ id: 'a' }])).toBeNull();
    expect(hayQueElegirNumero([{ id: 'a' }, { id: 'b' }])).toBe(true);
  });

  it('el número de la dirección vale solo si es uno de la empresa', () => {
    const cuentas = [{ id: 'a' }, { id: 'b' }];
    expect(numeroElegido('b', cuentas)).toBe('b');
    expect(numeroElegido('otro', cuentas)).toBeNull();
    expect(numeroElegido(null, cuentas)).toBeNull();
  });

  it('elegir todo lo que hace la empresa se guarda como "todo" (hereda si suma un rubro)', () => {
    expect(tareasParaGuardar(['turnos'], ['turnos', 'atencion'])).toEqual(['todo']);
    expect(tareasParaGuardar(['turnos', 'ventas'], ['turnos', 'ventas', 'atencion'])).toEqual(['todo']);
    expect(tareasParaGuardar(['atencion'], ['turnos', 'atencion'])).toEqual(['atencion']);
    expect(tareasParaGuardar(['atencion', 'turnos'], ['turnos', 'atencion'])).toEqual(['turnos', 'atencion']);
  });

  it('las herramientas que se ofrecen son las de sus tareas (más las generales)', () => {
    const todas = [
      { id: 'turnos' as const, tarea: 'turnos' as const, nombre: 'Sacar turnos' },
      { id: 'calificar' as const, tarea: 'ventas' as const, nombre: 'Calificar' },
      { id: 'datos' as const, tarea: null, nombre: 'Guardar datos' },
    ];
    expect(herramientasDeTareas(todas, ['ventas']).map((h) => h.id)).toEqual(['calificar', 'datos']);
    expect(herramientasDeTareas(todas, []).map((h) => h.id)).toEqual(['datos']);
  });

  it('dice en palabras lo propio del número y el horario', () => {
    expect(loPropio({}, nombre)).toEqual([]);
    expect(loPropio({ tareas: ['todo'] }, nombre)).toEqual([]);
    expect(loPropio({ tareas: ['atencion'], saludo: 'Hola', horario: { modo: 'fuera' } }, nombre)).toEqual(['Tarea: Atención al cliente', 'Saludo y cierre propios', 'Responde: solo fuera del horario del negocio']);
    expect(textoHorario({ modo: 'propio', dias: [1, 2, 3, 4, 5], desde: '09:00', hasta: '18:00' })).toBe('Lun a Vie, de 09:00 a 18:00');
    expect(textoHorario({ modo: 'propio', dias: [0, 6], desde: '10:00', hasta: '14:00' })).toBe('Dom, Sáb, de 10:00 a 14:00');
    expect(textoHorario(null)).toBe('Siempre');
  });
});
