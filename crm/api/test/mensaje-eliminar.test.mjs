// Eliminar un mensaje de la charla (P19): se borra del CRM (a WhatsApp no se
// le puede borrar lo que ya le llegó al cliente) y la charla muestra el
// anterior como último.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

let ws;
let otra;
let charla;
const ids = [];

before(async () => {
  ws = await createWorkspace({ name: 'Borrar', members: [{ role: 'owner' }, { role: 'viewer' }] });
  otra = await createWorkspace({ name: 'Otra', members: [{ role: 'owner' }] });
  for (const [i, body] of ['Primero', 'Segundo', 'Último'].entries()) {
    const { data } = await db
      .from('mensajes')
      .insert({ workspace_id: ws.id, channel: 'whatsapp', direction: 'inbound', waba_phone: 'cuenta:1', contact_phone: '+5491100001111', external_id: `del-${Date.now()}-${i}`, type: 'text', body, status: 'received', sent_at: new Date(Date.now() - (3 - i) * 60_000).toISOString() })
      .select('id, conversacion_id')
      .single();
    ids.push(data.id);
    charla = data.conversacion_id;
  }
});

after(async () => {
  await db.from('conversaciones').delete().eq('workspace_id', ws.id);
  await cleanup();
  await stopApi();
});

describe('eliminar un mensaje (P19)', () => {
  it('solo lectura no borra y otra empresa no lo ve', async () => {
    assert.equal((await call('DELETE', `/api/conversaciones/${charla}/mensajes/${ids[2]}`, { as: ws.users[1] })).status, 403);
    assert.equal((await call('DELETE', `/api/conversaciones/${charla}/mensajes/${ids[2]}`, { as: otra.users[0] })).status, 404);
  });

  it('lo saca de la charla y la lista muestra el anterior', async () => {
    const r = await call('DELETE', `/api/conversaciones/${charla}/mensajes/${ids[2]}`, { as: ws.users[0] });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const c = await call('GET', `/api/conversaciones/${charla}`, { as: ws.users[0] });
    assert.deepEqual(c.body.mensajes.map((m) => m.body), ['Primero', 'Segundo']);
    const lista = await call('GET', '/api/conversaciones', { as: ws.users[0] });
    assert.equal(lista.body.conversaciones.find((x) => x.id === charla).ultimo_mensaje_texto, 'Segundo');
  });

  it('un mensaje de otra charla no se borra por esta', async () => {
    const r = await call('DELETE', `/api/conversaciones/${charla}/mensajes/00000000-0000-4000-8000-000000000000`, { as: ws.users[0] });
    assert.equal(r.status, 404);
  });
});
