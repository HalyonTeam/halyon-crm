// CV-170 · el agente toma pedidos: ve el catálogo, carga el pedido (confirmado
// solo si pasa el control), no lo carga dos veces y respeta la pausa.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

const bot = await import('../src/services/bot.js');
const { perfilDe } = await import('../src/services/plantillas.js');
const { motivoParaRevisar } = await import('../src/services/pedidos-agente.js');
const { configPedidos } = await import('../src/services/pedidos.js');

let w;
let ws;
let conv;
let contacto;
let empanada;
let sinPrecio;

const cfgPedidos = { usar: true, entrega: { retiro: true, envio: true, costo_envio: 1000 }, pagos: { alias: 'roti.alias' } };
const empresa = async () => (await db.from('workspaces').select('*').eq('id', ws.id).single()).data;
const ctx = async () => ({ ws: ws.id, w: await empresa(), conv, contacto, perfil: null });
const herramienta = async (n, a) => bot._ejecutarHerramienta(n, a, await ctx());

before(async () => {
  ws = await createWorkspace({ name: 'Roti agente CV170', extra: { plantillas: ['ventas'], config: { pedidos: cfgPedidos } } });
  const { data: c } = await db.from('contacts').insert({ workspace_id: ws.id, name: 'Julia Paz', phone: '+5492494000111', source: 'whatsapp' }).select('*').single();
  contacto = c;
  const { data: cv } = await db.from('conversaciones').insert({ workspace_id: ws.id, canal: 'whatsapp', cuenta: 'cuenta:cv170', contacto_ref: '+5492494000111', contact_id: c.id }).select('*').single();
  conv = cv;
  const { data: ps } = await db
    .from('products')
    .insert([
      { workspace_id: ws.id, name: 'Empanada de carne', precio: 1500, moneda: 'ARS', stock: 20 },
      { workspace_id: ws.id, name: 'Torta a pedido', precio: null, moneda: 'ARS' },
    ])
    .select('id, name');
  empanada = ps.find((p) => p.name.startsWith('Empanada')).id;
  sinPrecio = ps.find((p) => p.name.startsWith('Torta')).id;
  w = await empresa();
});

after(async () => {
  await cleanup();
  await stopApi();
});

describe('CV-170 · el agente y los pedidos', () => {
  it('con Pedidos, el agente tiene las herramientas y las instrucciones', () => {
    const perfil = perfilDe(w);
    const nombres = bot.herramientasPara(perfil).map((h) => h.function.name);
    assert.ok(['ver_catalogo', 'tomar_pedido', 'mis_pedidos'].every((n) => nombres.includes(n)), nombres.join(','));
    assert.match(bot.promptPorDefecto(perfil, w), /tomar_pedido/);
    const sin = perfilDe({ ...w, config: { ...w.config, pedidos: { usar: false } } });
    assert.ok(!bot.herramientasPara(sin).some((h) => h.function.name === 'tomar_pedido'));
  });

  it('ver_catalogo trae los productos con su id y busca por palabra', async () => {
    const r = await herramienta('ver_catalogo', { buscar: 'empanadas' });
    assert.equal(r.ok, true);
    assert.equal(r.productos.length, 1);
    assert.equal(r.productos[0].id, empanada);
    assert.equal(r.entrega.envio, true);
  });

  it('el control: tope, stock, confirmación apagada', () => {
    const cfg = configPedidos({ config: { pedidos: { ...cfgPedidos, tope: 10000 } } });
    assert.match(motivoParaRevisar(w, cfg, { total: 20000 }), /tope/);
    assert.match(motivoParaRevisar(w, cfg, { total: 100, faltaStock: 'Empanada' }), /stock/);
    assert.match(motivoParaRevisar(w, configPedidos({ config: { pedidos: { ...cfgPedidos, confirmar_solos: false } } }), { total: 100 }), /apagada/);
    assert.equal(motivoParaRevisar(w, cfg, { total: 100 }), null);
  });

  it('tomar_pedido carga un envío confirmado, con el total, el link y el alias; no lo carga dos veces', async () => {
    const args = { items: [{ producto_id: empanada, cantidad: 6, aclaracion: 'bien doradas' }], entrega: 'envio', direccion: 'Rivadavia 100', pago: 'transferencia' };
    const r = await herramienta('tomar_pedido', args);
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(r.estado, 'confirmado');
    assert.equal(r.total, '$ 10.000');
    assert.match(r.link, /\/pedido\/[a-f0-9]+$/);
    assert.equal(r.alias_para_transferir, 'roti.alias');
    const { data: p } = await db.from('pedidos').select('*, items:pedido_items(*)').eq('workspace_id', ws.id).eq('numero', r.numero).single();
    assert.equal(p.tomado_por, 'agente');
    assert.equal(p.origen, 'whatsapp');
    assert.equal(p.conversacion_id, conv.id);
    assert.equal(p.items[0].nota, 'bien doradas');
    const otra = await herramienta('tomar_pedido', args);
    assert.equal(otra.ya_estaba, true);
    const { count } = await db.from('pedidos').select('id', { count: 'exact', head: true }).eq('workspace_id', ws.id);
    assert.equal(count, 1);
    const { data: aviso } = await db.from('notificaciones').select('titulo').eq('workspace_id', ws.id).eq('tipo', 'pedido');
    assert.match(aviso[0].titulo, /Pedido #1 confirmado/);
  });

  it('sin stock suficiente queda en Nuevo con el motivo; sin precio o sin dirección no se carga', async () => {
    const r = await herramienta('tomar_pedido', { items: [{ producto_id: empanada, cantidad: 50 }], entrega: 'retiro' });
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.match(r.estado, /lo confirma alguien/);
    const { data: p } = await db.from('pedidos').select('estado, revisar_motivo').eq('workspace_id', ws.id).eq('numero', r.numero).single();
    assert.equal(p.estado, 'nuevo');
    assert.match(p.revisar_motivo, /stock/);
    assert.equal((await herramienta('tomar_pedido', { items: [{ producto_id: sinPrecio, cantidad: 1 }], entrega: 'retiro' })).ok, false);
    assert.equal((await herramienta('tomar_pedido', { items: [{ producto_id: empanada, cantidad: 1 }], entrega: 'envio' })).ok, false);
  });

  it('mis_pedidos cuenta en qué están; con los pedidos pausados no toma ninguno', async () => {
    const m = await herramienta('mis_pedidos', {});
    assert.equal(m.pedidos.length, 2);
    assert.ok(m.pedidos.every((p) => p.link.includes('/pedido/')));
    await db.from('workspaces').update({ config: { ...w.config, pedidos: { ...cfgPedidos, pausados: true } } }).eq('id', ws.id);
    const r = await herramienta('tomar_pedido', { items: [{ producto_id: empanada, cantidad: 1 }], entrega: 'retiro' });
    assert.equal(r.ok, false);
    assert.equal(r.error, 'pausados');
  });
});
