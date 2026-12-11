// Super Admin: archivar y eliminar empresas y personas, para que no quede
// nada dando vueltas (P8).
import { randomBytes } from 'node:crypto';
process.env.SUPER_ADMIN_UID = `test-super-${randomBytes(4).toString('hex')}`;
process.env.EMAIL_MODE = 'simulado';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

const maxi = { uid: process.env.SUPER_ADMIN_UID, email: `${process.env.SUPER_ADMIN_UID}@test.halyon` };
let casa;
let vieja;
let dueñaVieja;

before(async () => {
  casa = await createWorkspace({ name: 'Casa', members: [] });
  await db.from('team_members').insert({ workspace_id: casa.id, email: maxi.email, name: 'Maxi', role: 'owner', status: 'activo', firebase_uid: maxi.uid });
  vieja = await createWorkspace({ name: 'Vieja', members: [{ role: 'owner' }, { role: 'vendedor' }] });
  dueñaVieja = vieja.users[0];
  const { data: c } = await db.from('contacts').insert({ workspace_id: vieja.id, name: 'Cliente viejo' }).select('id').single();
  const { data: l } = await db.from('leads').insert({ workspace_id: vieja.id, title: 'Venta vieja', contact_id: c.id }).select('id').single();
  await db.from('tasks').insert({ workspace_id: vieja.id, title: 'Tarea vieja', status: 'pendiente', priority: 'media', lead_id: l.id });
  await db.from('projects').insert({ workspace_id: vieja.id, name: 'Proyecto viejo', contact_id: c.id });
  await db.from('notas').insert({ workspace_id: vieja.id, contact_id: c.id, texto: 'nota' });
  await db.storage.from('medios').upload(`${vieja.id}/charla/foto.png`, Buffer.from('foto'), { contentType: 'image/png' });
});

after(async () => {
  await db.from('auditoria').delete().eq('actor_uid', maxi.uid);
  await cleanup();
  await stopApi();
});

describe('archivar y eliminar (P8)', () => {
  it('archivar la saca de la lista, la frena y se puede recuperar', async () => {
    const r = await call('POST', `/api/super/empresas/${vieja.id}/archivar`, { as: maxi, body: { motivo: 'Dejó de usarlo' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const lista = await call('GET', '/api/super/empresas', { as: maxi });
    assert.ok(!lista.body.empresas.some((e) => e.id === vieja.id), 'no aparece en la lista');
    const archivadas = await call('GET', '/api/super/empresas?archivadas=1', { as: maxi });
    assert.ok(archivadas.body.empresas.some((e) => e.id === vieja.id && e.archivada_at));
    assert.equal((await call('GET', '/api/contacts', { as: dueñaVieja })).status, 403, 'nadie de adentro entra');
    const volver = await call('POST', `/api/super/empresas/${vieja.id}/desarchivar`, { as: maxi });
    assert.equal(volver.status, 200);
    assert.equal((await call('GET', '/api/contacts', { as: dueñaVieja })).status, 200, 'recuperada, vuelve a andar');
  });

  it('solo se elimina si está archivada y escribiendo su nombre', async () => {
    const sinArchivar = await call('DELETE', `/api/super/empresas/${vieja.id}`, { as: maxi, body: { confirmar_nombre: `Vieja ${vieja.slug}` } });
    assert.equal(sinArchivar.status, 409);
    await call('POST', `/api/super/empresas/${vieja.id}/archivar`, { as: maxi, body: {} });
    const malNombre = await call('DELETE', `/api/super/empresas/${vieja.id}`, { as: maxi, body: { confirmar_nombre: 'otra cosa' } });
    assert.equal(malNombre.status, 400);
    assert.equal((await call('DELETE', `/api/super/empresas/${casa.id}`, { as: maxi, body: { confirmar_nombre: 'Casa' } })).status, 400, 'la propia no');
  });

  it('eliminar borra todo: datos, equipo y archivos, y queda en la auditoría', async () => {
    const r = await call('DELETE', `/api/super/empresas/${vieja.id}`, { as: maxi, body: { confirmar_nombre: `Vieja ${vieja.slug}` } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    for (const t of ['workspaces', 'contacts', 'leads', 'tasks', 'projects', 'notas', 'team_members']) {
      const col = t === 'workspaces' ? 'id' : 'workspace_id';
      const { count } = await db.from(t).select('*', { count: 'exact', head: true }).eq(col, vieja.id);
      assert.equal(count, 0, `quedó algo en ${t}`);
    }
    const { data: archivos } = await db.storage.from('medios').list(`${vieja.id}/charla`);
    assert.equal((archivos ?? []).length, 0, 'se borraron los archivos');
    const { data: aud } = await db.from('auditoria').select('accion, detalle').eq('actor_uid', maxi.uid).eq('accion', 'eliminacion');
    assert.equal(aud.length, 1);
    assert.match(JSON.stringify(aud[0].detalle), /Vieja/);
  });

  it('sacar a una persona de una empresa desde el Super Admin', async () => {
    const otra = await createWorkspace({ name: 'Con gente', members: [{ role: 'owner' }, { role: 'vendedor' }] });
    const [, vendedor] = otra.users;
    const r = await call('DELETE', `/api/super/empresas/${otra.id}/equipo/${vendedor.memberId}`, { as: maxi });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal((await call('GET', '/api/contacts', { as: vendedor })).status, 403, 'deja de entrar al instante');
    const nadie = await call('DELETE', `/api/super/empresas/${otra.id}/equipo/${otra.users[0].memberId}`, { as: otra.users[0] });
    assert.equal(nadie.status, 403);
  });
});
