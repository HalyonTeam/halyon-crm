// CV-179: el onboarding volvía a aparecer cada vez que Maxi entraba a Halyon
// Team. La marca "revisar el onboarding" no se borraba nunca: la app la
// terminaba por /api/super, que no viaja con la empresa del soporte, y la API
// cortaba con "Entrá a la empresa como soporte". Ahora la empresa va en el
// cuerpo, y la marca vence sola a las 2 horas.
import { randomBytes } from 'node:crypto';
process.env.SUPER_ADMIN_UID = `test-super-${randomBytes(4).toString('hex')}`;
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

const maxi = { uid: process.env.SUPER_ADMIN_UID, email: `${process.env.SUPER_ADMIN_UID}@test.halyon` };
let casa;

before(async () => {
  casa = await createWorkspace({ name: 'Casa CV-179', members: [{ role: 'owner' }] });
  await db.from('team_members').insert({ workspace_id: casa.id, email: maxi.email, name: 'Maxi', role: 'owner', status: 'activo', firebase_uid: maxi.uid });
});

after(async () => {
  await db.from('auditoria').delete().eq('actor_uid', maxi.uid);
  await cleanup();
  await stopApi();
});

const marca = async () => (await db.from('workspaces').select('config').eq('id', casa.id).single()).data.config?.revisar_onboarding ?? null;

describe('CV-179: la revisión del onboarding se termina y no vuelve', () => {
  it('terminarla con la empresa en el cuerpo borra la marca', async () => {
    assert.equal((await call('POST', `/api/super/empresas/${casa.id}/revisar-onboarding`, { as: maxi, body: { confirmo: true } })).status, 200);
    assert.ok(await marca());
    const ws = await call('GET', '/api/workspace', { as: maxi, headers: { 'x-halyon-soporte': casa.id } });
    assert.equal(ws.status, 200);
    assert.equal(ws.body.revisar_onboarding ?? ws.body.workspace?.revisar_onboarding, true, 'como soporte la ve');
    const r = await call('POST', '/api/super/revisar-onboarding/listo', { as: maxi, body: { id: casa.id } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(await marca(), null, 'la marca se borró');
    const de = await call('GET', '/api/workspace', { as: maxi, headers: { 'x-halyon-soporte': casa.id } });
    assert.equal(de.body.revisar_onboarding ?? de.body.workspace?.revisar_onboarding, false, 'ya no vuelve');
  });

  it('una marca de hace más de 2 horas ya no muestra la revisión', async () => {
    const { data } = await db.from('workspaces').select('config').eq('id', casa.id).single();
    const vieja = new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString();
    await db.from('workspaces').update({ config: { ...data.config, revisar_onboarding: { desde: vieja, por: maxi.email } } }).eq('id', casa.id);
    const ws = await call('GET', '/api/workspace', { as: maxi, headers: { 'x-halyon-soporte': casa.id } });
    assert.equal(ws.status, 200);
    assert.equal(ws.body.revisar_onboarding ?? ws.body.workspace?.revisar_onboarding, false);
  });

  it('solo el Super Admin la termina', async () => {
    assert.equal((await call('POST', '/api/super/revisar-onboarding/listo', { as: casa.users[0], body: { id: casa.id } })).status, 403);
  });
});
