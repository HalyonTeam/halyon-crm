// T8: en el mostrador queda claro qué pasa al usar la gift card y por qué
// una usada no se vuelve a usar.
import { describe, expect, it } from 'vitest';
import { despuesDeUsar, motivoNoSeUsa, ofrecerCrearGift } from './gift-cards';

const conMonto = { monto: 10000, saldo: 6000, moneda: 'ARS' as const, estado: 'activa' as const, usada_at: null, concepto: null };
const porServicio = { monto: null, saldo: null, moneda: 'ARS' as const, estado: 'activa' as const, usada_at: null, concepto: 'Un corte' };

describe('gift card en el mostrador (T8)', () => {
  it('por un servicio: se usa entera y queda usada', () => {
    expect(despuesDeUsar(porServicio, null)).toEqual({ texto: 'Queda usada: no se puede volver a usar.', boton: 'Usar y dar por usada', termina: true });
  });

  it('con monto: dice cuánto le queda, o que se termina', () => {
    const parte = despuesDeUsar(conMonto, 2000)!;
    expect(parte.termina).toBe(false);
    expect(parte.texto).toMatch(/Le quedan \$\s?4\.000/);
    expect(parte.boton).toMatch(/Descontar \$\s?2\.000/);
    const todo = despuesDeUsar(conMonto, 6000)!;
    expect(todo.termina).toBe(true);
    expect(todo.texto).toMatch(/no se puede volver a usar/);
  });

  it('un monto que no alcanza o vacío no deja confirmar', () => {
    expect(despuesDeUsar(conMonto, 7000)).toBeNull();
    expect(despuesDeUsar(conMonto, 0)).toBeNull();
    expect(despuesDeUsar(conMonto, null)).toBeNull();
  });

  it('una usada, vencida o anulada dice por qué no se usa', () => {
    expect(motivoNoSeUsa(conMonto)).toBeNull();
    expect(motivoNoSeUsa({ ...conMonto, estado: 'usada', usada_at: null })).toBe('Esta gift card ya se usó: no se puede volver a usar.');
    expect(motivoNoSeUsa({ ...conMonto, estado: 'vencida' })).toMatch(/venció/);
    expect(motivoNoSeUsa({ ...conMonto, estado: 'anulada' })).toMatch(/anulada/);
  });
});

describe('primera gift card con la tarjeta apagada (AU-63)', () => {
  it('se ofrece si las gift cards están prendidas, aunque la tarjeta de sellos esté apagada', () => {
    expect(ofrecerCrearGift({ gift_cards: true }, false)).toBe(true);
    expect(ofrecerCrearGift({ gift_cards: false }, false)).toBe(false);
    expect(ofrecerCrearGift({ gift_cards: true }, true)).toBe(false);
  });
});
