// 14/10: la parte fija de los pedidos queda en el caché de OpenAI (Pipo tardaba más en la
// primera pregunta: el caché duraba unos minutos y la hora iba en el medio de las instrucciones).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { cuerpoRespuestas, cuerpoTexto, pedidoTexto } from '../src/ia/openai.js';

const mensajes = [{ role: 'system', content: 'Instrucciones' }, { role: 'user', content: 'Hola' }];

describe('caché de OpenAI', () => {
  it('Luna: con la clave del pedido, guarda 24 horas (por las dos APIs)', () => {
    const r = cuerpoRespuestas('gpt-6-luna', { mensajes, cacheKey: 'h:asistente:empresa' });
    assert.equal(r.prompt_cache_key, 'h:asistente:empresa');
    assert.equal(r.prompt_cache_retention, '24h');
    const c = cuerpoTexto('gpt-6-luna', { mensajes, cacheKey: 'h:asistente:empresa' });
    assert.equal(c.prompt_cache_retention, '24h');
  });
  it('un modelo sin el caché largo verificado manda solo la clave', () => {
    const r = cuerpoTexto('gpt-4.1-mini', { mensajes, cacheKey: 'h:x:y' });
    assert.equal(r.prompt_cache_key, 'h:x:y');
    assert.equal(r.prompt_cache_retention, undefined);
  });
  it('sin clave no cambia nada, y la clave no pasa de 64 caracteres', () => {
    assert.equal(cuerpoRespuestas('gpt-6-luna', { mensajes }).prompt_cache_key, undefined);
    assert.equal(pedidoTexto('gpt-6-luna', { mensajes, cacheKey: 'x'.repeat(100) }).cuerpo.prompt_cache_key.length, 64);
  });
});
