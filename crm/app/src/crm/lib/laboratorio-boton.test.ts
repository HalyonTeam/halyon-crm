import { describe, expect, it } from 'vitest';
import { textoBotonLaboratorio } from './laboratorio-boton';

describe('botón del Laboratorio del agente', () => {
  it('con un número elegido nombra su agente, también al volver a probar', () => {
    expect(textoBotonLaboratorio({ corriendo: false, hayResultado: false, nombreNumero: 'Recepción', casos: 18, pipo: 'Pipo' })).toBe('Probar el agente de Recepción con 18 clientes inventados');
    expect(textoBotonLaboratorio({ corriendo: false, hayResultado: true, nombreNumero: 'Recepción', casos: 18, pipo: 'Pipo' })).toBe('Volver a probar el agente de Recepción');
  });
  it('sin número, como antes', () => {
    expect(textoBotonLaboratorio({ corriendo: false, hayResultado: false, nombreNumero: null, casos: 1, pipo: 'Pipo' })).toBe('Probar mi agente con 1 cliente inventado');
    expect(textoBotonLaboratorio({ corriendo: false, hayResultado: true, nombreNumero: null, casos: 18, pipo: 'Pipo' })).toBe('Volver a probar');
    expect(textoBotonLaboratorio({ corriendo: true, hayResultado: true, nombreNumero: 'Recepción', casos: 18, pipo: 'Pipo' })).toBe('Pipo está probando…');
  });
});
