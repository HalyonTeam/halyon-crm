import { describe, expect, it } from 'vitest';
import { sinMarcar, textoDeLaTarjeta, textoVerHistorial } from './turnos-del-cliente';

describe('T1 · la ficha del cliente no se contradice', () => {
  it('la tarjeta dice qué suma y cuántos quedaron sin marcar', () => {
    const t = { uno: 'turno', varios: 'turnos' };
    expect(textoDeLaTarjeta(0, t)).toBe('Suman las visitas que marcás como "Vino".');
    expect(textoDeLaTarjeta(3, t)).toBe('Suman las visitas que marcás como "Vino". Tenés 3 turnos que ya pasaron sin marcar.');
  });
  it('"Ver los últimos 20 (de 66)" cuando no se muestran todos', () => {
    expect(textoVerHistorial(66, 20)).toBe('Ver los últimos 20 (de 66)');
    expect(textoVerHistorial(8, 20)).toBe('Ver el historial (8)');
  });
  it('lo que pasó y nadie marcó cuenta como "Sin marcar"', () => {
    expect(sinMarcar('confirmed')).toBe(true);
    expect(sinMarcar('completed')).toBe(false);
    expect(sinMarcar('no_show')).toBe(false);
  });
});
