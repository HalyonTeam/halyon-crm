// Charlas de prueba (empresas demo): el modo "Como el cliente" del redactor.
import { describe, expect, it } from 'vitest';
import { modoAlUsarPropuesta, modoEfectivo } from './util';

describe('modo "Como el cliente" (charlas de prueba)', () => {
  it('solo existe si se puede escribir como el cliente: si no, vuelve a Responder', () => {
    expect(modoEfectivo('cliente', { comoCliente: true })).toBe('cliente');
    expect(modoEfectivo('cliente', { comoCliente: false })).toBe('responder');
  });
  it('con la ventana de 24 h cerrada sigue andando (escribir como el cliente la vuelve a abrir)', () => {
    expect(modoEfectivo('cliente', { soloNota: true, comoCliente: true })).toBe('cliente');
    expect(modoEfectivo('responder', { soloNota: true, comoCliente: true })).toBe('nota');
    expect(modoEfectivo('cliente', { soloNota: true, comoCliente: false })).toBe('nota');
  });
  it('lo que propone Pipo es la respuesta del negocio: nunca queda como mensaje del cliente', () => {
    expect(modoAlUsarPropuesta('cliente', '', 'respuesta')).toBe('responder');
    expect(modoAlUsarPropuesta('cliente', 'algo', 'resumen')).toBe('nota');
  });
});
