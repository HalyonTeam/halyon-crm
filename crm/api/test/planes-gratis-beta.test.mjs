// Al pasar a Gratis y al cerrar la beta (05/10). Con Zernio simulado: al pasar
// a Gratis los canales se desconectan (cuestan), las charlas quedan para leer
// y no se puede mandar; al cerrar la beta, los de Beta pasan al Inicial (de la
// beta) con un canal de regalo.
process.env.ZERNIO_MODE = 'simulado';

import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';
import { copiaDelPlan, planDelCatalogo } from '../src/services/planes.js';
import { cerrarLaBeta, vencerPrueba } from '../src/services/prueba.js';

const cuentaConectada = async (ws, canal) => {
  const id = randomUUID();
  const { error } = await db.from('cuentas_canal').insert({ id, workspace_id: ws, canal, nombre: canal, clave: `cuenta:${id}`, proveedor: 'zernio', proveedor_cuenta_id: `acc${id.slice(0, 8)}`, estado: 'conectada' });
  if (error) throw error;
  return id;
};
const charla = async (ws, cuentaId, canal) => {
  const { data, error } = await db.from('conversaciones').insert({ workspace_id: ws, canal, cuenta: `cuenta:${cuentaId}`, contacto_ref: canal === 'whatsapp' ? `+54911${Date.now() % 1e8}` : `ig:${Date.now()}` }).select('id').single();
  if (error) throw error;
  return data.id;
};

describe('Al pasar a Gratis', () => {
  let w;
  let dueña;
  let wa;
  let conv;

  before(async () => {
    const negocio = await planDelCatalogo('negocio');
    w = await createWorkspace({
      name: 'Pasa a Gratis',
      members: [{ role: 'owner' }],
      extra: { ai_features_enabled: true, config: { plan: copiaDelPlan(negocio), prueba: { plan: 'negocio', vuelve_a: 'prueba', hasta: new Date(Date.now() - 1000).toISOString() } } },
    });
    [dueña] = w.users;
    wa = await cuentaConectada(w.id, 'whatsapp');
    await cuentaConectada(w.id, 'instagram');
    conv = await charla(w.id, wa, 'whatsapp');
    const { data } = await db.from('workspaces').select('id, config').eq('id', w.id).single();
    await vencerPrueba(data);
  });

  after(async () => {
    await db.from('conversaciones').delete().eq('workspace_id', w.id);
    await db.from('cuentas_canal').delete().eq('workspace_id', w.id);
    await cleanup();
    await stopApi();
  });

  it('los canales se desconectan (marcados por el plan) y el aviso lo dice', async () => {
    const { data: cuentas } = await db.from('cuentas_canal').select('estado, datos').eq('workspace_id', w.id);
    assert.equal(cuentas.length, 2);
    for (const c of cuentas) {
      assert.equal(c.estado, 'desconectada');
      assert.equal(c.datos?.desconectada_por_plan, true);
    }
    const { data: avisos } = await db.from('notificaciones').select('cuerpo').eq('workspace_id', w.id).eq('tipo', 'plan');
    assert.ok(avisos.some((a) => /se desconectaron/.test(a.cuerpo ?? '')), JSON.stringify(avisos));
  });

  it('Chats queda en el menú para leer lo de antes, pero no se puede mandar', async () => {
    const ws = await call('GET', '/api/workspace', { as: dueña });
    assert.equal(ws.body.workspace?.plan_chats ?? ws.body.plan_chats, false);
    assert.equal(ws.body.workspace?.chats ?? ws.body.chats, true, 'hay charlas de antes');
    const r = await call('POST', `/api/conversaciones/${conv}/mensajes`, { as: dueña, body: { texto: 'Hola' } });
    assert.equal(r.status, 403, JSON.stringify(r.body));
    assert.equal(r.body.code, 'plan_no_incluye');
    assert.match(r.body.error, /no incluye los chats/);
    const leer = await call('GET', `/api/conversaciones/${conv}`, { as: dueña });
    assert.equal(leer.status, 200, 'se puede leer');
  });
});

describe('Cerrar la beta', () => {
  let a;
  let b;
  let otra;

  before(async () => {
    const beta = await planDelCatalogo('beta');
    const negocio = await planDelCatalogo('negocio');
    a = await createWorkspace({ name: 'Beta A', members: [{ role: 'owner' }], extra: { config: { plan: copiaDelPlan(beta) } } });
    b = await createWorkspace({ name: 'Beta B', members: [{ role: 'owner' }], extra: { config: { plan: copiaDelPlan(beta, { usuarios: 1, cuentas: 2 }) } } });
    otra = await createWorkspace({ name: 'No es beta', members: [{ role: 'owner' }], extra: { config: { plan: copiaDelPlan(negocio) } } });
  });

  after(async () => {
    await cleanup();
  });

  it('al cerrar la beta, los de Beta pasan a Gratis y quedan marcados por haber estado; los demás, igual', async () => {
    const pasaron = await cerrarLaBeta(new Date(), { solo: [a.id, b.id, otra.id] });
    const ids = pasaron.map((e) => e.id);
    assert.ok(ids.includes(a.id) && ids.includes(b.id));
    assert.ok(!ids.includes(otra.id));
    const { data } = await db.from('workspaces').select('id, config').in('id', [a.id, b.id, otra.id]);
    const por = Object.fromEntries(data.map((w) => [w.id, w.config]));
    assert.equal(por[a.id].plan.id, 'prueba', 'Gratis (Maxi, 06/10)');
    assert.deepEqual(por[b.id].plan.extras, { usuarios: 0, cuentas: 0 });
    assert.equal(por[a.id].beta?.fue, true);
    assert.ok(por[a.id].beta?.cerrada_at);
    assert.equal(por[otra.id].plan.id, 'negocio');
    const { data: avisos } = await db.from('notificaciones').select('titulo, cuerpo').eq('workspace_id', a.id);
    assert.ok(avisos.some((x) => /beta/.test(x.titulo) && /beneficio/.test(x.cuerpo)));
    assert.equal((await planDelCatalogo('beta')).activo, true, 'con "solo" (las pruebas) la beta no se apaga');
  });
});
