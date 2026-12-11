// Auditoría de seguridad del 14/10: el WhatsApp o el mail que un cliente dice
// en un chat de Instagram o Facebook quedan "dichos": sirven para el
// recordatorio, pero no reconocen a nadie. Si no, cualquiera decía el número de
// otra persona y se quedaba con sus charlas, turnos y pedidos.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

const { ejecutar } = await import('../src/services/bot.js');
const { contactoConTelefono } = await import('../src/services/telefono.js');

let w;
let duena;
let atacante;
const NUMERO = '+5492494551177';

before(async () => {
  w = await createWorkspace({ name: 'Datos dichos 14-10', extra: { plantillas: ['ventas'] } });
  [duena] = w.users;
  const { data } = await db.from('contacts').insert({ workspace_id: w.id, name: 'Escribe por Instagram', source: 'instagram', email: 'ya-tenia@example.test' }).select('*').single();
  atacante = data;
});
after(async () => {
  await cleanup();
  await stopApi();
});

describe('registrar_datos desde Instagram', () => {
  it('guarda el WhatsApp dicho, marcado, y no pisa el mail que ya había', async () => {
    const ctx = { ws: w.id, w, conv: { canal: 'instagram' }, contacto: { ...atacante } };
    const r = await ejecutar('registrar_datos', { whatsapp: NUMERO, mail: 'otro@example.test', instagram: 'otra.cuenta' }, ctx);
    assert.equal(r.ok, true);
    assert.deepEqual(r.guardado.sort(), ['instagram', 'phone']);
    const { data } = await db.from('contacts').select('phone, telefono_dicho, email, email_dicho').eq('id', atacante.id).single();
    assert.equal(data.telefono_dicho, true);
    assert.equal(data.email, 'ya-tenia@example.test', 'el mail que ya había queda');
    assert.equal(data.email_dicho, false);
  });

  it('ese número no reconoce a quien escribe por WhatsApp ni a quien reserva con él', async () => {
    assert.equal(await contactoConTelefono(w.id, NUMERO), null);
    assert.equal(await contactoConTelefono(w.id, '2494 15-551177'), null, 'escrito de otra forma tampoco');
  });

  it('el equipo sí lo ve, para no cargar dos veces el mismo contacto', async () => {
    const ya = await contactoConTelefono(w.id, NUMERO, 'id', { conDichos: true });
    assert.equal(ya?.id, atacante.id);
  });

  it('una oportunidad nueva con ese número no queda en la ficha de quien lo dijo', async () => {
    const r = await call('POST', '/api/leads', { as: duena, body: { title: 'Consulta por WhatsApp', contact: { name: 'Dueña real del número', phone: NUMERO } } });
    assert.ok(r.status < 300, JSON.stringify(r.body));
    const { data } = await db.from('leads').select('contact_id').eq('id', r.body.id ?? r.body.lead?.id).single();
    assert.notEqual(data.contact_id, atacante.id);
  });

  it('si el equipo corrige el teléfono a mano, deja de estar marcado', async () => {
    const r = await call('PATCH', `/api/contacts/${atacante.id}`, { as: duena, body: { phone: NUMERO } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const { data } = await db.from('contacts').select('telefono_dicho').eq('id', atacante.id).single();
    assert.equal(data.telefono_dicho, false);
    assert.equal((await contactoConTelefono(w.id, NUMERO))?.id, atacante.id);
  });
});
