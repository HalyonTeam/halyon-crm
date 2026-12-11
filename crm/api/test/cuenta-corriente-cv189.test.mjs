// CV-189 · cuenta corriente de clientes: vender a cuenta (con límite), pagos
// parciales y adelantados, ajustes, estado de cuenta y el cierre del día.
process.env.ZERNIO_MODE = 'simulado';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

let w;
let dueña;
let vendedor;
let juan;
let pizza;

before(async () => {
  w = await createWorkspace({
    name: 'Almacén cuentas',
    members: [{ role: 'owner' }, { role: 'vendedor' }],
    extra: { plantillas: ['ventas'], config: { pedidos: { usar: true, caja: true } } },
  });
  [dueña, vendedor] = w.users;
  const { data: c } = await db.from('contacts').insert({ workspace_id: w.id, name: 'Juan Pérez', phone: '+5492494222001', module_key: 'sales' }).select('id').single();
  juan = c.id;
  const { data: p } = await db.from('products').insert({ workspace_id: w.id, name: 'Docena de facturas', precio: 10000, moneda: 'ARS' }).select('id').single();
  pizza = p.id;
});

after(async () => {
  await cleanup();
  await stopApi();
});

const aCuenta = (extra = {}) => ({ contact_id: juan, entrega: 'retiro', origen: 'mostrador', estado: 'entregado', a_cuenta: true, avisar: false, items: [{ product_id: pizza, cantidad: 3 }], ...extra });
const cuenta = async (as = dueña) => (await call('GET', `/api/contacts/${juan}/cuenta`, { as })).body;

describe('CV-189 · cuenta corriente', () => {
  it('sin habilitar, no se vende a cuenta (y el pedido no queda)', async () => {
    const r = await call('POST', '/api/pedidos', { as: vendedor, body: aCuenta() });
    assert.equal(r.status, 400);
    assert.equal(r.body.code, 'cuenta_no_habilitada');
    const { count } = await db.from('pedidos').select('id', { count: 'exact', head: true }).eq('workspace_id', w.id);
    assert.equal(count, 0);
  });

  it('solo el dueño o un admin la habilita y pone el límite', async () => {
    assert.equal((await call('PUT', `/api/contacts/${juan}/cuenta`, { as: vendedor, body: { habilitada: true } })).status, 403);
    const r = await call('PUT', `/api/contacts/${juan}/cuenta`, { as: dueña, body: { habilitada: true, limite: 50000 } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual([r.body.habilitada, r.body.limite, r.body.saldo], [true, 50000, 0]);
  });

  it('la venta a cuenta suma a lo que debe y queda "a cuenta" en el pedido', async () => {
    const r = await call('POST', '/api/pedidos', { as: vendedor, body: aCuenta() });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.pedido.pago_forma, 'cuenta');
    assert.equal(r.body.pedido.pagado, false);
    const c = await cuenta();
    assert.equal(c.saldo, 30000);
    assert.equal(c.movimientos[0].tipo, 'cargo');
    assert.match(c.movimientos[0].nota, /Pedido #/);
  });

  it('si pasa el límite no se vende (salvo que el dueño lo autorice)', async () => {
    const r = await call('POST', '/api/pedidos', { as: vendedor, body: aCuenta() });
    assert.equal(r.body.code, 'cuenta_limite');
    assert.equal((await call('POST', '/api/pedidos', { as: vendedor, body: aCuenta({ forzar_limite: true }) })).status, 403);
    const ok = await call('POST', '/api/pedidos', { as: dueña, body: aCuenta({ forzar_limite: true }) });
    assert.equal(ok.status, 201, JSON.stringify(ok.body));
    assert.equal((await cuenta()).saldo, 60000);
  });

  it('dos ventas al mismo tiempo no pasan juntas el límite', async () => {
    await call('PUT', `/api/contacts/${juan}/cuenta`, { as: dueña, body: { limite: 90000 } });
    const [a, b] = await Promise.all([call('POST', '/api/pedidos', { as: vendedor, body: aCuenta() }), call('POST', '/api/pedidos', { as: vendedor, body: aCuenta() })]);
    assert.deepEqual([a.status, b.status].sort(), [201, 400]);
    assert.equal((await cuenta()).saldo, 90000);
  });

  it('un pago parcial resta, y con el mismo número de operación no se anota dos veces', async () => {
    const operacion = randomUUID();
    const r = await call('POST', `/api/contacts/${juan}/cuenta/movimientos`, { as: vendedor, body: { monto: 40000, forma: 'efectivo', operacion } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.saldo, 50000);
    const otra = await call('POST', `/api/contacts/${juan}/cuenta/movimientos`, { as: vendedor, body: { monto: 40000, forma: 'efectivo', operacion } });
    assert.equal(otra.body.repetido, true);
    assert.equal(otra.body.saldo, 50000);
  });

  it('el ajuste lo hace el dueño, con una nota; anular deja el movimiento tachado', async () => {
    assert.equal((await call('POST', `/api/contacts/${juan}/cuenta/movimientos`, { as: vendedor, body: { monto: 1000, ajuste: 'resta', nota: 'Redondeo', operacion: randomUUID() } })).status, 403);
    assert.equal((await call('POST', `/api/contacts/${juan}/cuenta/movimientos`, { as: dueña, body: { monto: 1000, ajuste: 'resta', operacion: randomUUID() } })).status, 400, 'sin nota');
    const r = await call('POST', `/api/contacts/${juan}/cuenta/movimientos`, { as: dueña, body: { monto: 1000, ajuste: 'resta', nota: 'Redondeo', operacion: randomUUID() } });
    assert.equal(r.body.saldo, 49000);
    const anulado = await call('POST', `/api/cuenta/movimientos/${r.body.movimientos[0].id}/anular`, { as: dueña });
    assert.equal(anulado.body.saldo, 50000);
    assert.ok(anulado.body.movimientos[0].anulado_at);
  });

  it('cancelar un pedido a cuenta saca su cargo', async () => {
    const { data: p } = await db.from('pedidos').select('id, total').eq('workspace_id', w.id).eq('pago_forma', 'cuenta').order('created_at', { ascending: false }).limit(1).single();
    const r = await call('POST', `/api/pedidos/${p.id}/estado`, { as: dueña, body: { estado: 'cancelado', avisar: false } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal((await cuenta()).saldo, 50000 - Number(p.total));
  });

  it('quién debe más, el estado de cuenta en texto y el cierre del día', async () => {
    const d = await call('GET', '/api/cuenta/deudores', { as: dueña });
    assert.equal(d.status, 200);
    assert.equal(d.body.deudores[0].contacto.name, 'Juan Pérez');
    const e = await call('POST', `/api/contacts/${juan}/cuenta/enviar`, { as: vendedor });
    assert.equal(e.status, 200, JSON.stringify(e.body));
    assert.match(e.body.texto, /estado de cuenta/);
    assert.match(e.body.texto, /Saldo a pagar/);
    const c = await call('GET', '/api/pedidos/cierre', { as: dueña });
    assert.equal(c.status, 200, JSON.stringify(c.body));
    assert.equal(c.body.pagos_de_cuentas.total, 40000);
    assert.equal(c.body.por_forma.efectivo, 40000);
    assert.equal(c.body.entregados_sin_cobrar.cantidad, 0, 'lo vendido a cuenta no figura como "sin cobrar"');
    assert.equal(c.body.a_cuenta.cantidad, 2, 'tres a cuenta, uno cancelado');
  });

  it('un pedido a cuenta no se cobra aparte ni se le cambia la forma de pago', async () => {
    const { data: p } = await db.from('pedidos').select('id').eq('workspace_id', w.id).eq('pago_forma', 'cuenta').neq('estado', 'cancelado').limit(1).single();
    assert.equal((await call('POST', `/api/pedidos/${p.id}/cobrar`, { as: dueña, body: { pago_forma: 'efectivo' } })).status, 409);
    assert.equal((await call('PATCH', `/api/pedidos/${p.id}`, { as: dueña, body: { pago_forma: 'efectivo' } })).status, 409);
  });

  it('Pipo sabe quién debe (con lo que suma la base)', async () => {
    const { ejecutarDelRubro } = await import('../src/services/pipo-rubro.js');
    const { perfilDe } = await import('../src/services/plantillas.js');
    const { data: ws } = await db.from('workspaces').select('*').eq('id', w.id).single();
    const r = await ejecutarDelRubro('quien_me_debe', {}, { ws: w.id, perfil: perfilDe(ws), accesos: null, modulos: {} });
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(r.clientes_que_deben[0].cliente, 'Juan Pérez');
    assert.match(r.total_que_te_deben, /^\$ /);
  });
});

