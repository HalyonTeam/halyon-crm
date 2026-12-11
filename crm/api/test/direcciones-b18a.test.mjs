// Bloque 18 A · ON6: la dirección de la página de cada negocio no puede ser un
// nombre reservado (entrar, registro, crm…). Al crear una empresa con ese
// nombre se le da otra sola; Super Admin no la puede cambiar a una reservada
// ni a una que ya usa otro negocio.
import { randomBytes } from 'node:crypto';
process.env.SUPER_ADMIN_UID = `test-super-${randomBytes(4).toString('hex')}`;
process.env.EMAIL_MODE = 'simulado';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

const { crearEmpresa } = await import('../src/services/empresas.js');
const maxi = { uid: process.env.SUPER_ADMIN_UID, email: `${process.env.SUPER_ADMIN_UID}@test.halyon` };
const creadas = [];
let casa;
let otra;

before(async () => {
  casa = await createWorkspace({ name: 'Casa', members: [] });
  await db.from('team_members').insert({ workspace_id: casa.id, email: maxi.email, name: 'Maxi', role: 'owner', status: 'activo', firebase_uid: maxi.uid });
  otra = await createWorkspace({ name: 'Otra', members: [{ role: 'owner' }] });
});

after(async () => {
  for (const id of creadas) {
    for (const t of ['tenant_modules', 'bot_configs', 'auditoria']) await db.from(t).delete().eq('workspace_id', id);
    await db.from('workspaces').delete().eq('id', id);
  }
  await db.from('auditoria').delete().eq('actor_uid', maxi.uid);
  await cleanup();
  await stopApi();
});

describe('direcciones reservadas (Bloque 18 A, ON6)', () => {
  it('una empresa que se llama como una ruta del producto recibe otra dirección', async () => {
    for (const nombre of ['Entrar', 'Registro', 'Ayuda']) {
      const w = await crearEmpresa({ nombre, plantillas: ['ventas'] });
      creadas.push(w.id);
      assert.notEqual(w.slug, nombre.toLowerCase(), `${nombre} no se queda con /${nombre.toLowerCase()}`);
      assert.match(w.slug, new RegExp(`^${nombre.toLowerCase()}\\d+$`));
    }
  });

  it('Super Admin no puede poner una dirección reservada, mal escrita o de otro negocio', async () => {
    let r = await call('PATCH', `/api/super/empresas/${otra.id}`, { as: maxi, body: { direccion: 'registro' } });
    assert.equal(r.status, 400, JSON.stringify(r.body));
    assert.equal(r.body.code, 'direccion');
    assert.match(r.body.error, /reservada/);
    r = await call('PATCH', `/api/super/empresas/${otra.id}`, { as: maxi, body: { direccion: 'Mi Negocio!' } });
    assert.equal(r.status, 400);
    r = await call('PATCH', `/api/super/empresas/${otra.id}`, { as: maxi, body: { direccion: casa.slug } });
    assert.equal(r.status, 409);
    assert.match(r.body.error, /ya la usa otro negocio/);
    const { data } = await db.from('workspaces').select('slug').eq('id', otra.id).single();
    assert.equal(data.slug, otra.slug, 'no cambió nada');
  });

  it('una dirección libre se guarda y queda en la auditoría', async () => {
    const nueva = `test-dir-${randomBytes(3).toString('hex')}`;
    const r = await call('PATCH', `/api/super/empresas/${otra.id}`, { as: maxi, body: { direccion: nueva } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const { data } = await db.from('workspaces').select('slug').eq('id', otra.id).single();
    assert.equal(data.slug, nueva);
    const { data: aud } = await db.from('auditoria').select('detalle').eq('workspace_id', otra.id).eq('accion', 'cambio').order('created_at', { ascending: false }).limit(1).single();
    assert.equal(aud.detalle.antes.direccion, otra.slug);
    assert.equal(aud.detalle.despues.direccion, nueva);
  });

  it('un dueño común no puede cambiar la dirección por la ruta de Super Admin', async () => {
    const r = await call('PATCH', `/api/super/empresas/${otra.id}`, { as: otra.users[0], body: { direccion: 'otra-cosa' } });
    assert.equal(r.status, 403);
  });
});
