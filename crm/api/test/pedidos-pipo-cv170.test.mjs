// CV-170 · Pipo en Pedidos: la pantalla, cómo vienen los pedidos y las
// propuestas de cargar un pedido o moverlo (nunca las hace solo).
process.env.IA_MODE = 'simulado';
process.env.ZERNIO_MODE = 'simulado';
process.env.EMAIL_MODE = 'simulado';

import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

const { pantallaPermitida } = await import('../src/services/pipo-pantalla.js');
const { perfilDe } = await import('../src/services/plantillas.js');

const pedir = (as, texto, contexto = {}) => call('POST', '/api/asistente', { as, body: { modo: 'ayuda', mensajes: [{ rol: 'usuario', texto }], contexto } });

let w;
let sin;
let empanada;

before(async () => {
  w = await createWorkspace({ name: 'Roti Pipo CV170', members: [{ role: 'owner' }, { role: 'vendedor' }], extra: { plantillas: ['ventas'], sales_enabled: true, ai_features_enabled: true, config: { pedidos: { usar: true } } } });
  sin = await createWorkspace({ name: 'Sin pedidos Pipo CV170', extra: { plantillas: ['ventas'], sales_enabled: true, ai_features_enabled: true } });
  const { data } = await db.from('products').insert([{ workspace_id: w.id, name: 'Empanada de carne', precio: 1500, moneda: 'ARS' }]).select('id').single();
  empanada = data.id;
  const r = await call('POST', '/api/pedidos', { as: w.users[0], body: { cliente_nombre: 'Juan', items: [{ product_id: empanada, cantidad: 12 }], estado: 'nuevo' } });
  assert.equal(r.status, 201, JSON.stringify(r.body));
});

after(async () => {
  await cleanup();
  await stopApi();
});

describe('CV-170 · Pipo en Pedidos', () => {
  it('la pantalla Pedidos vale solo con Pedidos prendido', async () => {
    const { data: ww } = await db.from('workspaces').select('*').eq('id', w.id).single();
    const { data: ss } = await db.from('workspaces').select('*').eq('id', sin.id).single();
    assert.equal(pantallaPermitida('pedidos', { user: { role: 'owner' }, accesos: null, perfil: perfilDe(ww) }), 'pedidos');
    assert.equal(pantallaPermitida('pedidos', { user: { role: 'owner' }, accesos: null, perfil: perfilDe(ss) }), 'general');
    assert.equal(pantallaPermitida('pedidos', { user: { role: 'vendedor' }, accesos: { proyectos: 'no' }, perfil: perfilDe(ww) }), 'general');
  });

  it('cómo vienen los pedidos: con los números reales', async () => {
    const r = await pedir(w.users[0], '¿Cómo vienen los pedidos hoy?', { pantalla: 'pedidos' });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.match(r.body.texto, /1 pedidos en curso, 1 para confirmar/);
    assert.match(r.body.texto, /Empanada de carne \(12\)/);
  });

  it('propone cargar un pedido con el catálogo y el total (no lo carga)', async () => {
    const antes = (await db.from('pedidos').select('id', { count: 'exact', head: true }).eq('workspace_id', w.id)).count;
    const r = await pedir(w.users[1], 'Anotá un pedido de 6 empanadas para Pedro, retira a las 21', { pantalla: 'pedidos' });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const p = r.body.propuestas?.[0];
    assert.equal(p?.tipo, 'pedido', JSON.stringify(r.body));
    assert.equal(p.datos.items[0].product_id, empanada);
    assert.equal(p.datos.items[0].cantidad, 6);
    assert.equal(p.extra.total, 9000);
    assert.equal((await db.from('pedidos').select('id', { count: 'exact', head: true }).eq('workspace_id', w.id)).count, antes, 'no se cargó nada');
  });

  it('propone mover un pedido; sin Pedidos no hay propuesta', async () => {
    const r = await pedir(w.users[0], 'Pasá el pedido #1 a en camino porque salió', { pantalla: 'pedidos' });
    // #1 retira: "En camino" no vale para retiro
    assert.ok(!r.body.propuestas?.length, JSON.stringify(r.body));
    const ok = await pedir(w.users[0], 'El pedido #1 ya está listo', { pantalla: 'pedidos' });
    assert.equal(ok.body.propuestas?.[0]?.tipo, 'estado_pedido', JSON.stringify(ok.body));
    assert.equal(ok.body.propuestas[0].datos.estado, 'listo');
    const s = await pedir(sin.users[0], 'Anotá un pedido de 6 empanadas para Pedro', {});
    assert.ok(!s.body.propuestas?.length);
  });
});
