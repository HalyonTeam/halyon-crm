// 14/10 (Maxi): Pipo responde de a poco, como ChatGPT, con OpenAI y con Claude. Misma
// respuesta final que /api/asistente; mientras usa una herramienta, dice qué está mirando.
// IA simulada: no se gasta nada.
process.env.IA_MODE = 'simulado';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, stopApi } from './helpers.mjs';
import { leerEventos } from '../src/ia/openai.js';

let ws;
let sinIA;
let sinPrecios;

/** Los eventos de un text/event-stream ya leído entero: [{ evento, dato }]. */
function eventos(texto) {
  return String(texto)
    .split('\n\n')
    .map((b) => {
      const evento = /^event: (.+)$/m.exec(b)?.[1];
      const dato = /^data: (.+)$/m.exec(b)?.[1];
      return evento ? { evento, dato: dato ? JSON.parse(dato) : null } : null;
    })
    .filter(Boolean);
}

before(async () => {
  ws = await createWorkspace({ name: 'Pipo en vivo', members: [{ role: 'owner' }], extra: { ai_features_enabled: true } });
  sinIA = await createWorkspace({ name: 'Pipo apagado', members: [{ role: 'owner' }], extra: { ai_features_enabled: false } });
  sinPrecios = await createWorkspace({ name: 'Pipo sin precios', members: [{ role: 'owner' }], extra: { ai_features_enabled: true, config: { bot: { sin_precios: true } } } });
});

after(async () => {
  await cleanup();
  await stopApi();
});

describe('Pipo en vivo', () => {
  it('dice qué mira, manda el texto de a pedazos y al final la respuesta completa', async () => {
    const r = await call('POST', '/api/asistente/en-vivo', { as: ws.users[0], body: { mensajes: [{ rol: 'usuario', texto: '¿Qué tengo hoy?' }] } });
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-type'), /text\/event-stream/);
    const ev = eventos(r.body);
    assert.ok(ev.some((e) => e.evento === 'estado' && e.dato.texto === 'Mirando tu día…'), JSON.stringify(ev));
    const pedazos = ev.filter((e) => e.evento === 'texto').map((e) => e.dato.t);
    assert.ok(pedazos.length >= 2, 'el texto llega en más de un pedazo');
    const fin = ev.find((e) => e.evento === 'fin');
    assert.ok(fin?.dato.ok, JSON.stringify(ev));
    assert.equal(pedazos.join(''), fin.dato.texto, 'lo mostrado de a poco es la respuesta final');
  });

  it('da lo mismo que la ruta de siempre', async () => {
    const mensajes = [{ rol: 'usuario', texto: '¿Qué tengo hoy?' }];
    const normal = await call('POST', '/api/asistente', { as: ws.users[0], body: { mensajes } });
    const vivo = eventos((await call('POST', '/api/asistente/en-vivo', { as: ws.users[0], body: { mensajes } })).body).find((e) => e.evento === 'fin');
    assert.equal(vivo.dato.texto, normal.body.texto);
  });

  it('con la IA apagada avisa con un evento de error', async () => {
    const r = await call('POST', '/api/asistente/en-vivo', { as: sinIA.users[0], body: { mensajes: [{ rol: 'usuario', texto: 'Hola' }] } });
    const error = eventos(r.body).find((e) => e.evento === 'error');
    assert.equal(error?.dato.status, 409);
  });

  it('con "no dar precios" también va de a poco, con la respuesta final que vale', async () => {
    const r = await call('POST', '/api/asistente/en-vivo', { as: sinPrecios.users[0], body: { mensajes: [{ rol: 'usuario', texto: '¿Qué tengo hoy?' }] } });
    const ev = eventos(r.body);
    assert.ok(ev.find((e) => e.evento === 'fin')?.dato.ok, JSON.stringify(ev));
    for (const e of ev.filter((x) => x.evento === 'texto')) assert.doesNotMatch(e.dato.t, /\$\s?\d/);
  });

  it('el filtro de precios tapa un precio aunque llegue cortado en pedazos', async () => {
    const { enVivoSinPrecios } = await import('../src/services/asistente.js');
    const vistos = [];
    const f = enVivoSinPrecios({ texto: (t) => vistos.push(t), reiniciar: () => vistos.push('|') }, '(precio)');
    for (const p of ['El plan sale ', '$', ' 15', '.000 por mes ', 'y el otro $20.000 ', 'listo y $', '9']) f.texto(p);
    f.terminar();
    assert.equal(vistos.join(''), 'El plan sale (precio) por mes y el otro (precio) listo y (precio)');
  });

  it('sin login, nada', async () => {
    const r = await call('POST', '/api/asistente/en-vivo', { body: { mensajes: [{ rol: 'usuario', texto: 'Hola' }] } });
    assert.equal(r.status, 401);
  });
});

describe('lectura de eventos de OpenAI', () => {
  it('arma cada evento aunque llegue cortado en pedazos', async () => {
    const partes = ['data: {"type":"a","n":1}\n\nda', 'ta: {"type":"b","n":2}\n', '\ndata: [DONE]\n\n'];
    const flujo = new ReadableStream({ start(c) { for (const p of partes) c.enqueue(new TextEncoder().encode(p)); c.close(); } });
    const vistos = [];
    await leerEventos(flujo, (e) => vistos.push(e.type));
    assert.deepEqual(vistos, ['a', 'b']);
  });
});
