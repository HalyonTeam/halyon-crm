// CV-30 · avisos al instante: un cambio llega en el momento, solo a su empresa.
process.env.TIEMPO_REAL = 'si';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, ensureEmulatorUser, startApi, stopApi, tokenFor } from './helpers.mjs';
import { seccionDeRuta } from '../src/services/tiempo-real.js';

let a;
let b;
before(async () => {
  a = await createWorkspace({ name: 'Tiempo real A', members: [{ role: 'owner' }, { role: 'admin' }] });
  b = await createWorkspace({ name: 'Tiempo real B', members: [{ role: 'owner' }] });
});
after(async () => {
  await cleanup();
  await stopApi();
});

/** Abre el canal de esa persona y junta lo que llega. */
async function abrir(u) {
  const base = await startApi();
  await ensureEmulatorUser(u.uid, u.email || `${u.uid}@test.halyon`);
  const control = new AbortController();
  const r = await fetch(`${base}/api/eventos`, { signal: control.signal, headers: { authorization: `Bearer ${tokenFor(u.uid, u.email || `${u.uid}@test.halyon`)}` } });
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /text\/event-stream/);
  const eventos = [];
  let fin = false;
  const lector = r.body.getReader();
  const deco = new TextDecoder();
  (async () => {
    let resto = '';
    try {
      for (;;) {
        const { value, done } = await lector.read();
        if (done) break;
        resto += deco.decode(value, { stream: true });
        let i;
        while ((i = resto.indexOf('\n\n')) >= 0) {
          const bloque = resto.slice(0, i);
          resto = resto.slice(i + 2);
          const ev = bloque.match(/^event: (.+)$/m)?.[1];
          const datos = bloque.match(/^data: (.+)$/m)?.[1];
          if (ev) eventos.push({ ev, datos: datos ? JSON.parse(datos) : null });
        }
      }
    } catch {
      /* cerrado */
    }
    fin = true;
  })();
  return { eventos, cerrar: () => control.abort(), terminado: () => fin };
}
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

describe('CV-30 · tiempo real', () => {
  it('qué sección toca cada ruta', () => {
    assert.equal(seccionDeRuta('/api/conversaciones/:id/mensajes'), 'charlas');
    assert.equal(seccionDeRuta('/api/turnos/:id'), 'turnos');
    assert.equal(seccionDeRuta('/api/tasks'), 'tareas');
    assert.equal(seccionDeRuta('/api/leads/:id'), 'ventas');
    assert.equal(seccionDeRuta('/api/algo'), 'todo');
  });

  it('una tarea nueva llega al instante a la otra persona de la empresa, y no a otra empresa', async () => {
    const [duenia, admin] = a.users;
    const canalA = await abrir(admin);
    const canalB = await abrir(b.users[0]);
    await esperar(200);
    assert.ok(canalA.eventos.some((e) => e.ev === 'hola'), 'saluda al abrir');
    const r = await call('POST', '/api/tasks', { as: duenia, body: { title: 'Llamar a Ana' } });
    assert.ok(r.status < 300, JSON.stringify(r.body));
    await esperar(600);
    assert.ok(canalA.eventos.some((e) => e.ev === 'cambio' && e.datos.que === 'tareas'), JSON.stringify(canalA.eventos));
    assert.ok(!canalB.eventos.some((e) => e.ev === 'cambio'), 'la otra empresa no se entera');
    canalA.cerrar();
    canalB.cerrar();
  });

  it('B5: una persona no copa el canal de su empresa con muchas pestañas', async () => {
    const yo = a.users[1];
    const abiertos = [];
    for (let i = 0; i < 6; i++) abiertos.push(await abrir(yo));
    await esperar(200);
    const r = await call('GET', '/api/eventos', { as: yo });
    assert.equal(r.status, 429);
    // La otra persona de la empresa entra igual
    const otra = await abrir(a.users[0]);
    await esperar(200);
    assert.ok(otra.eventos.some((e) => e.ev === 'hola'));
    for (const c of [...abiertos, otra]) c.cerrar();
    await esperar(100);
  });

  it('B5: al sacar a alguien del equipo, su canal se cierra en el momento', async () => {
    const yo = a.users[1];
    const canal = await abrir(yo);
    await esperar(200);
    assert.ok(canal.eventos.some((e) => e.ev === 'hola'));
    const r = await call('DELETE', `/api/team/${yo.memberId}`, { as: a.users[0] });
    assert.ok(r.status < 300, JSON.stringify(r.body));
    await esperar(300);
    assert.equal(canal.terminado(), true, 'el canal se cerró');
    const otra = await call('GET', '/api/eventos', { as: yo });
    assert.ok([401, 403].includes(otra.status), `ya no entra: ${otra.status}`);
  });

  it('con la llave apagada, el canal dice que no está prendido', async () => {
    process.env.TIEMPO_REAL = 'no';
    const r = await call('GET', '/api/eventos', { as: a.users[0] });
    assert.equal(r.status, 200);
    assert.equal(r.body.prendido, false);
    process.env.TIEMPO_REAL = 'si';
  });
});
