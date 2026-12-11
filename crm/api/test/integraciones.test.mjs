// Integraciones: el navegador nunca recibe tokens, contraseñas ni claves
// (auditoría SEG-04). Google e Instagram guardan sus tokens en config.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

const SECRETOS = ['ya29.acceso-google', '1//renovar-google', 'EAAG-token-pagina', 'EAAG-token-usuario', 'clave-del-mail-123', 'sk-proj-clave-openai-XYZ9'];

let ws;
let dueño;

before(async () => {
  ws = await createWorkspace({ name: 'Integraciones', members: [{ role: 'owner' }, { role: 'vendedor' }] });
  [dueño] = ws.users;
  const base = { workspace_id: ws.id, module_key: 'sales', status: 'connected' };
  const { error } = await db.from('integrations').insert([
    { ...base, provider: 'google', api_key: SECRETOS[1], config: { email: 'agenda@test.halyon', access_token: SECRETOS[0], refresh_token: SECRETOS[1], scope: 'calendar', connected_at_ms: 1 } },
    { ...base, provider: 'instagram', api_key: SECRETOS[2], config: { ig_username: 'negocio', page_name: 'Negocio', page_access_token: SECRETOS[2], user_access_token: SECRETOS[3], ig_user_id: '123' } },
    { ...base, provider: 'email-imap', api_key: SECRETOS[4], config: { user: 'hola@test.halyon', imap_host: 'imap.test', imap_port: 993, smtp_host: 'smtp.test', smtp_port: 465 } },
    { ...base, provider: 'openai', api_key: SECRETOS[5], config: { model: 'gpt-5.4-mini' } },
  ]);
  if (error) throw error;
});

after(async () => {
  await db.from('integrations').delete().eq('workspace_id', ws.id);
  await cleanup();
  await stopApi();
});

describe('integraciones sin secretos', () => {
  it('la lista no trae tokens, contraseñas ni claves', async () => {
    const r = await call('GET', '/api/integrations', { as: dueño });
    assert.equal(r.status, 200);
    const texto = JSON.stringify(r.body);
    for (const s of SECRETOS) assert.ok(!texto.includes(s), `se filtró ${s.slice(0, 8)}…`);
    const google = r.body.integrations.find((i) => i.provider === 'google');
    assert.equal(google.config.email, 'agenda@test.halyon');
    assert.equal(google.has_key, true);
    assert.equal(google.api_key_last4, null);
    const ig = r.body.integrations.find((i) => i.provider === 'instagram');
    assert.equal(ig.config.ig_username, 'negocio');
    assert.equal(ig.config.ig_user_id, undefined);
    const ia = r.body.integrations.find((i) => i.provider === 'openai');
    assert.equal(ia.api_key_last4, 'XYZ9');
    assert.equal(ia.config.model, 'gpt-5.4-mini');
  });

  it('guardar una clave de IA tampoco la devuelve', async () => {
    const r = await call('PUT', '/api/integrations/anthropic', { as: dueño, body: { api_key: 'sk-ant-clave-nueva-ABCD', config: { model: 'x', secreto: 'no-sale' } } });
    assert.equal(r.status, 200);
    const texto = JSON.stringify(r.body);
    assert.ok(!texto.includes('sk-ant-clave-nueva'));
    assert.ok(!texto.includes('no-sale'));
    assert.equal(r.body.integration.api_key_last4, 'ABCD');
  });

  it('ventas no ve las integraciones', async () => {
    const r = await call('GET', '/api/integrations', { as: ws.users[1] });
    assert.equal(r.status, 403);
  });
});
