// CV-193 · Pedidos en los planes: Gratis con Pedidos básico (el menú manda el
// pedido por WhatsApp), Inicial con Pedidos completo y el POS como extra,
// Negocio con el POS y Pro con la cuenta corriente.
process.env.ZERNIO_MODE = 'simulado';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';
import { copiaDelPlan, incluyeDe, planDelCatalogo, planIncluye } from '../src/services/planes.js';

let gratis;
let dueña;

const conPlan = async (ws, id, extras = null) => {
  const plan = await planDelCatalogo(id);
  const { data } = await db.from('workspaces').select('config').eq('id', ws.id).single();
  await db.from('workspaces').update({ config: { ...data.config, plan: copiaDelPlan(plan, extras) } }).eq('id', ws.id);
};

before(async () => {
  gratis = await createWorkspace({ name: 'Almacén gratis', members: [{ role: 'owner' }], extra: { plantillas: ['ventas'], config: { pedidos: { usar: true, web: true, entrega: { retiro: true } } } } });
  [dueña] = gratis.users;
  await conPlan(gratis, 'prueba');
});

after(async () => {
  await cleanup();
  await stopApi();
});

describe('CV-193 · Pedidos en los planes', () => {
  it('"qué incluye" dice lo de Pedidos en cada plan', async () => {
    const lineas = async (id) => incluyeDe(await planDelCatalogo(id)).join(' | ');
    assert.match(await lineas('prueba'), /Pedidos básico/);
    assert.doesNotMatch(await lineas('prueba'), /Pedidos completo|POS|Cuenta corriente/);
    assert.match(await lineas('inicial'), /Pedidos completo/);
    assert.match(await lineas('inicial'), /POS extra: US\$ 9 por mes/);
    assert.doesNotMatch(await lineas('inicial'), /Cuenta corriente/);
    assert.match(await lineas('negocio'), /POS \(caja/);
    assert.doesNotMatch(await lineas('negocio'), /Cuenta corriente/);
    assert.match(await lineas('pro'), /Cuenta corriente/);
  });

  it('el POS sumado como extra en Inicial cuenta como incluido', async () => {
    const inicial = await planDelCatalogo('inicial');
    assert.equal(planIncluye({ plan: copiaDelPlan(inicial) }, 'pos'), false);
    assert.equal(planIncluye({ plan: copiaDelPlan(inicial, { pos: true }) }, 'pos'), true);
    assert.equal(planIncluye({ plan: copiaDelPlan(inicial) }, 'pedidos_completo'), true);
  });

  it('Gratis: la tienda es un menú y el pedido no entra por la web (se manda por WhatsApp)', async () => {
    const slug = (await db.from('workspaces').select('slug').eq('id', gratis.id).single()).data.slug;
    const { data: p } = await db.from('products').insert({ workspace_id: gratis.id, name: 'Pan', precio: 1000, moneda: 'ARS' }).select('id').single();
    const t = await call('GET', `/api/public/tienda/${slug}`);
    assert.equal(t.status, 200);
    assert.equal(t.body.tienda.solo_menu, true);
    const r = await call('POST', `/api/public/tienda/${slug}/pedido`, { body: { nombre: 'Ana', telefono: '2494 111222', entrega: 'retiro', items: [{ product_id: p.id, cantidad: 1 }] } });
    assert.equal(r.status, 403);
    assert.equal(r.body.code, 'solo_menu');
  });

  it('Gratis: no prende el POS ni carga variantes; el agente no toma pedidos', async () => {
    const caja = await call('PUT', '/api/pedidos/ajustes', { as: dueña, body: { caja: true } });
    assert.equal(caja.status, 403);
    assert.equal(caja.body.code, 'plan_no_incluye');
    const v = await call('POST', '/api/products', { as: dueña, body: { name: 'Remera', precio: 100, variantes: [{ nombre: 'S' }] } });
    assert.equal(v.status, 403);
    const { herramientasPara } = await import('../src/services/bot.js');
    const { perfilDe } = await import('../src/services/plantillas.js');
    const { data: w } = await db.from('workspaces').select('*').eq('id', gratis.id).single();
    const nombres = herramientasPara(perfilDe(w)).map((h) => h.function.name);
    assert.ok(!nombres.includes('tomar_pedido'), 'sin Pedidos completo no toma pedidos');
  });

  it('Pedidos a mano siguen andando en Gratis (Pedidos básico)', async () => {
    const r = await call('POST', '/api/pedidos', { as: dueña, body: { entrega: 'retiro', avisar: false, items: [{ nombre: 'Pan casero', cantidad: 2, precio: 1500 }] } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
  });
});
