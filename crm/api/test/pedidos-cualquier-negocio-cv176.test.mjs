// CV-176 · Pedidos en cualquier negocio: un restaurante que se anotó para
// reservas de mesa y prende Pedidos también toma pedidos por el agente. Sin
// Pedidos, nada cambia; la atención al cliente no toma pedidos.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

const bot = await import('../src/services/bot.js');
const { perfilDe } = await import('../src/services/plantillas.js');

const resto = (extra = {}) => ({
  name: 'Bistró CV176',
  plantillas: ['turnos'],
  config: { turnos: { tipo: 'gastronomia' }, ...extra },
});
const nombres = (w) => bot.herramientasPara(perfilDe(w)).map((h) => h.function.name);

describe('CV-176 · Pedidos en un negocio de reservas', () => {
  it('con Pedidos prendido, el agente reserva mesas y además toma pedidos', () => {
    const w = resto({ pedidos: { usar: true, entrega: { retiro: true, envio: true } } });
    const hs = nombres(w);
    for (const n of ['mesas_libres', 'reservar_mesa', 'ver_catalogo', 'tomar_pedido', 'mis_pedidos']) assert.ok(hs.includes(n), `falta ${n}`);
    const prompt = bot.promptPorDefecto(perfilDe(w), w);
    assert.match(prompt, /ver_catalogo/);
    assert.match(prompt, /tomás pedidos/);
    assert.match([bot.reglasFijas(perfilDe(w), w)].flat().join('\n'), /Pedidos: ofrecé solo productos/);
  });

  it('sin Pedidos, el restaurante sigue igual (solo reservas)', () => {
    const hs = nombres(resto());
    assert.ok(hs.includes('reservar_mesa'));
    assert.ok(!hs.includes('tomar_pedido'));
    assert.doesNotMatch(bot.promptPorDefecto(perfilDe(resto()), resto()), /ver_catalogo/);
  });

  it('un negocio de turnos con Pedidos también los toma', () => {
    const w = { name: 'Estética CV176', plantillas: ['turnos'], config: { pedidos: { usar: true } } };
    const hs = nombres(w);
    assert.ok(hs.includes('sacar_turno') && hs.includes('tomar_pedido'));
  });
});
