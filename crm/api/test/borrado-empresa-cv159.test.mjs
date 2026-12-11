// CV-159 · el dueño borra su empresa para siempre: escribiendo el nombre, sin
// un plan que cobre, con 30 días para arrepentirse y después se borra sola.
process.env.EMAIL_MODE = 'simulado';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

const { _mailsSimulados } = await import('../src/lib/email.js');
const { revisarBorrados } = await import('../src/services/borrado-empresa.js');

let w;
let nombre;

before(async () => {
  w = await createWorkspace({ name: 'Borrar CV159', members: [{ role: 'owner' }, { role: 'vendedor' }] });
  nombre = `Borrar CV159 ${w.slug}`;
  await db.from('contacts').insert({ workspace_id: w.id, name: 'Cliente que se va' });
});

after(async () => {
  await db.from('auditoria').delete().eq('detalle->>id', w.id);
  await cleanup();
  await stopApi();
});

describe('CV-159 · borrar la empresa', () => {
  it('solo el dueño, y escribiendo el nombre tal cual', async () => {
    assert.equal((await call('POST', '/api/empresa/borrado', { as: w.users[1], body: { confirmar_nombre: nombre } })).status, 403);
    const mal = await call('POST', '/api/empresa/borrado', { as: w.users[0], body: { confirmar_nombre: 'otra cosa' } });
    assert.equal(mal.status, 400);
    assert.equal(mal.body.code, 'nombre_distinto');
  });

  it('queda programado a 30 días, con mail, y se puede cancelar', async () => {
    const r = await call('POST', '/api/empresa/borrado', { as: w.users[0], body: { confirmar_nombre: nombre.toUpperCase() } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const dias = (new Date(r.body.borrado.borrar_desde) - Date.now()) / 86_400_000;
    assert.ok(dias > 29.9 && dias <= 30, String(dias));
    assert.ok(_mailsSimulados.some((m) => m.plantilla === 'borrado_programado' && m.to === w.users[0].email));
    assert.ok((await call('GET', '/api/workspace', { as: w.users[0] })).body.workspace.borrado);
    // Antes de tiempo no se borra
    await revisarBorrados();
    assert.ok((await db.from('workspaces').select('id').eq('id', w.id).maybeSingle()).data);
    const c = await call('DELETE', '/api/empresa/borrado', { as: w.users[0] });
    assert.equal(c.status, 200);
    assert.equal((await call('GET', '/api/workspace', { as: w.users[0] })).body.workspace.borrado, null);
  });

  it('cumplidos los 30 días se borra todo', async () => {
    await call('POST', '/api/empresa/borrado', { as: w.users[0], body: { confirmar_nombre: nombre } });
    const { data: ws } = await db.from('workspaces').select('config').eq('id', w.id).single();
    await db.from('workspaces').update({ config: { ...ws.config, borrado: { ...ws.config.borrado, borrar_desde: new Date(Date.now() - 1000).toISOString() } } }).eq('id', w.id);
    const r = await revisarBorrados();
    assert.ok(r.borradas >= 1);
    assert.equal((await db.from('workspaces').select('id').eq('id', w.id).maybeSingle()).data, null);
    const { count } = await db.from('contacts').select('*', { count: 'exact', head: true }).eq('workspace_id', w.id);
    assert.equal(count, 0);
  });
});
