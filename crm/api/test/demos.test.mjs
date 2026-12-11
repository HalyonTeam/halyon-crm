// Demos para mostrar a clientes (src/demo): Super Admin los crea y los vuelve
// a cero. Volver a cero borra lo que se tocó en la reunión y deja todo igual
// que el primer día; nunca toca una empresa que no esté marcada demo.
// Usa el demo del almacén (el más rápido de armar).
import { randomBytes } from 'node:crypto';
process.env.SUPER_ADMIN_UID = `test-super-${randomBytes(4).toString('hex')}`;
process.env.IA_MODE = 'simulado';
process.env.EMAIL_MODE = 'simulado';
delete process.env.DEMO_CLAVE;
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

const maxi = { uid: process.env.SUPER_ADMIN_UID, email: `${process.env.SUPER_ADMIN_UID}@test.halyon` };
const WS = 'de000013-0000-4000-8000-000000000000';
let comun;

before(async () => {
  comun = await createWorkspace({ name: 'Empresa común', members: [{ role: 'owner' }] });
});
after(async () => {
  await cleanup();
  await stopApi();
});

const cuantos = async (tabla) => (await db.from(tabla).select('id', { count: 'exact', head: true }).eq('workspace_id', WS)).count;

describe('Demos para clientes', () => {
  it('solo el Super Admin los ve y los arma', async () => {
    const [u] = comun.users;
    assert.equal((await call('GET', '/api/super/demos', { as: u })).status, 403);
    assert.equal((await call('POST', '/api/super/demos/almacen', { as: u })).status, 403);
    const r = await call('GET', '/api/super/demos', { as: maxi });
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.demos.map((d) => d.clave).sort(), ['almacen', 'clases', 'estetica', 'inmobiliaria']);
  });

  it('crea el demo marcado demo, con sus cuentas de prueba y el agente prendido', async () => {
    const r = await call('POST', '/api/super/demos/almacen', { as: maxi });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const { data: w } = await db.from('workspaces').select('config, slug').eq('id', WS).single();
    assert.equal(w.config.demo, true);
    assert.equal(w.slug, 'lomada-almacen');
    assert.equal(await cuantos('products'), 8);
    const { data: cuentas } = await db.from('cuentas_canal').select('proveedor, datos').eq('workspace_id', WS);
    assert.ok(cuentas.length === 2 && cuentas.every((c) => c.proveedor === 'simulado' && c.datos.prueba === true), 'solo cuentas de prueba: nada sale afuera');
    const { data: ia } = await db.from('ai_settings').select('auto_reply_per_waba').eq('workspace_id', WS).single();
    assert.deepEqual(ia.auto_reply_per_waba, { 'prueba:whatsapp': true, 'prueba:instagram': true });
  });

  it('volver a cero borra lo que se agregó y deja todo como el primer día', async () => {
    const contactos = await cuantos('contacts');
    await db.from('contacts').insert({ workspace_id: WS, name: 'Agregado en la reunión', source: 'directo' });
    await db.from('team_members').insert({ workspace_id: WS, email: 'nuevo@ejemplo.test', name: 'Nuevo', role: 'vendedor', status: 'pendiente' });
    await db.from('products').update({ precio: 1 }).eq('workspace_id', WS);
    const r = await call('POST', '/api/super/demos/almacen', { as: maxi });
    assert.equal(r.status, 200);
    assert.equal(await cuantos('contacts'), contactos);
    assert.equal(await cuantos('team_members'), 3);
    const { data: p } = await db.from('products').select('precio').eq('workspace_id', WS);
    assert.ok(p.every((x) => Number(x.precio) > 1), 'los precios vuelven a los del demo');
  });

  it('no toca una empresa que no está marcada demo', async () => {
    const { data: w } = await db.from('workspaces').select('config').eq('id', WS).single();
    await db.from('workspaces').update({ config: { ...w.config, demo: false } }).eq('id', WS);
    try {
      const r = await call('POST', '/api/super/demos/almacen', { as: maxi });
      assert.equal(r.status, 409);
      assert.equal((await db.from('workspaces').select('id').eq('id', WS).maybeSingle()).data?.id, WS, 'sigue ahí');
    } finally {
      await db.from('workspaces').update({ config: { ...w.config, demo: true } }).eq('id', WS);
    }
  });
});
