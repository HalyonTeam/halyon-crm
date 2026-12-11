// CH-4: lo que propone Pipo sale aparte y "Usar" no pisa lo que ya estaba escrito.
import { describe, expect, it } from 'vitest';
import { avisarAlPasarAResponder, borradores, guardarBorrador, leerBorrador, modoAlUsarPropuesta, prepararBorrador, usarPropuesta } from './util';

describe('propuesta de Pipo en el editor (CH-4)', () => {
  it('con el editor vacío, la propuesta queda sola', () => {
    expect(usarPropuesta('', 'Hola Ana, ¿cómo estás?', 'respuesta')).toBe('Hola Ana, ¿cómo estás?');
  });
  it('si ya había algo escrito, la propuesta se suma debajo (no lo pisa)', () => {
    expect(usarPropuesta('Te paso el precio', 'Son $ 45.000 por mes.', 'respuesta')).toBe('Te paso el precio\n\nSon $ 45.000 por mes.');
  });
  it('mejorar reemplaza por el mismo texto mejorado', () => {
    expect(usarPropuesta('te paso el presio', 'Te paso el precio.', 'mejora')).toBe('Te paso el precio.');
  });
});

// AU-06: una nota interna a medias no puede terminar mandada al cliente.

describe('borrador por charla con su modo (AU-06)', () => {
  it('una nota a medias vuelve como nota al volver a la charla', () => {
    borradores.clear();
    guardarBorrador('charla-a', { texto: 'Ojo: no le des descuento', modo: 'nota' });
    guardarBorrador('charla-b', { texto: 'Hola!', modo: 'responder' });
    expect(leerBorrador('charla-a')).toEqual({ texto: 'Ojo: no le des descuento', modo: 'nota' });
    expect(leerBorrador('charla-b').modo).toBe('responder');
  });

  it('una charla sin nada escrito arranca en Responder', () => {
    borradores.clear();
    expect(leerBorrador('nueva')).toEqual({ texto: '', modo: 'responder' });
  });

  it('el modo Nota se recuerda aunque todavía no haya texto', () => {
    borradores.clear();
    guardarBorrador('charla-a', { texto: '', modo: 'nota' });
    expect(leerBorrador('charla-a').modo).toBe('nota');
  });

  it('dejar un link listo no convierte en mensaje una nota a medias', () => {
    borradores.clear();
    guardarBorrador('charla-a', { texto: 'Nota para Lucía', modo: 'nota' });
    prepararBorrador('charla-a', 'https://ejemplo.test/producto');
    const b = leerBorrador('charla-a');
    expect(b.modo).toBe('nota');
    expect(b.texto).toContain('Nota para Lucía');
    prepararBorrador('charla-c', 'Te paso el link');
    expect(leerBorrador('charla-c')).toEqual({ texto: 'Te paso el link', modo: 'responder' });
  });

  it('usar una respuesta de Pipo no pasa a Responder si había una nota escrita', () => {
    expect(modoAlUsarPropuesta('nota', 'Nota del equipo', 'respuesta')).toBe('nota');
    expect(modoAlUsarPropuesta('nota', '', 'respuesta')).toBe('responder');
    expect(modoAlUsarPropuesta('responder', 'Hola', 'resumen')).toBe('nota');
    expect(modoAlUsarPropuesta('nota', 'algo', 'mejora')).toBe('nota');
  });

  it('pasar de Nota a Responder con algo escrito pide confirmación', () => {
    expect(avisarAlPasarAResponder('nota', 'algo')).toBe(true);
    expect(avisarAlPasarAResponder('nota', '  ')).toBe(false);
    expect(avisarAlPasarAResponder('responder', 'algo')).toBe(false);
  });
});
