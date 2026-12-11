// Instagram armado y apagado: con INSTAGRAM_ACTIVO distinto de "si" no se
// conecta ni se guarda nada; prendido, un DM entra a Conversaciones con su
// contacto y se responde (Meta simulado).
import { createHmac, randomBytes } from 'node:crypto';
process.env.META_APP_SECRET = 'secreto-de-prueba';
process.env.INSTAGRAM_MODE = 'simulado';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, startApi, stopApi } from './helpers.mjs';

let ws;
let dueña;
const igId = `1784${randomBytes(6).toString('hex')}`;
const psid = `99${randomBytes(4).toString('hex')}`;

async function webhook(texto, mid = `m-${randomBytes(5).toString('hex')}`) {
  const cuerpo = JSON.stringify({
    object: 'instagram',
    entry: [{ id: igId, time: Date.now(), messaging: [{ sender: { id: psid }, recipient: { id: igId }, timestamp: Date.now(), message: { mid, text: texto } }] }],
  });
  const base = await startApi();
  const r = await fetch(`${base}/webhooks/meta`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-hub-signature-256': `sha256=${createHmac('sha256', process.env.META_APP_SECRET).update(cuerpo).digest('hex')}` },
    body: cuerpo,
  });
  return { status: r.status, body: await r.json(), mid };
}

before(async () => {
  ws = await createWorkspace({ name: 'Instagram', members: [{ role: 'owner' }] });
  dueña = ws.users[0];
  await db.from('integrations').insert({
    workspace_id: ws.id,
    module_key: 'sales',
    provider: 'instagram',
    status: 'connected',
    config: { ig_user_id: igId, ig_username: 'negocio.prueba', page_id: '1', page_access_token: 'token-de-prueba' },
  });
});

after(async () => {
  delete process.env.INSTAGRAM_ACTIVO;
  await db.from('integrations').delete().eq('workspace_id', ws.id);
  await db.from('conversaciones').delete().eq('workspace_id', ws.id);
  await cleanup();
  await stopApi();
});

describe('Instagram', () => {
  it('apagado: no se conecta ni guarda mensajes', async () => {
    delete process.env.INSTAGRAM_ACTIVO;
    const a = await call('GET', '/api/integrations/meta/auth-url', { as: dueña });
    assert.equal(a.status, 409);
    const s = await call('GET', '/api/integrations/meta/status', { as: dueña });
    assert.equal(s.body.habilitado, false);
    const w = await webhook('Hola, ¿está disponible?');
    assert.equal(w.status, 200);
    assert.equal(w.body.ignorado, true);
    const { count } = await db.from('mensajes').select('id', { count: 'exact', head: true }).eq('workspace_id', ws.id);
    assert.equal(count, 0);
  });

  it('sin firma válida se rechaza', async () => {
    const base = await startApi();
    const r = await fetch(`${base}/webhooks/meta`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-hub-signature-256': 'sha256=00' }, body: '{}' });
    assert.equal(r.status, 401);
  });

  it('prendido: el DM entra a Conversaciones con su contacto y se responde', async () => {
    process.env.INSTAGRAM_ACTIVO = 'si';
    const w = await webhook('Hola, ¿cuánto sale?');
    assert.equal(w.status, 200, JSON.stringify(w.body));
    const repetido = await webhook('Hola, ¿cuánto sale?', w.mid);
    assert.equal(repetido.status, 200);
    const { data: conv } = await db.from('conversaciones').select('id, canal, contact_id, no_leidos').eq('workspace_id', ws.id).single();
    assert.equal(conv.canal, 'instagram');
    assert.ok(conv.contact_id, 'crea el contacto');
    const { data: c } = await db.from('contacts').select('name, instagram, source').eq('id', conv.contact_id).single();
    assert.equal(c.source, 'instagram');
    assert.match(c.name, /^@cliente_/);
    const { count } = await db.from('mensajes').select('id', { count: 'exact', head: true }).eq('workspace_id', ws.id);
    assert.equal(count, 1, 'el repetido no se guarda');

    const r = await call('POST', `/api/conversaciones/${conv.id}/mensajes`, { as: dueña, body: { texto: 'Hola! Te paso los precios.' } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.match(r.body.mensaje.external_id, /^sim-ig-/);
  });
});
