// Productos y Reservas no aceptan datos de otra empresa (auditoría SEG-02),
// la reserva pública no deja contactos sueltos (SEG-07) y la vista previa de
// links tiene un tiempo total máximo (SEG-06).
process.env.EMAIL_MODE = 'simulado';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { randomBytes } from 'node:crypto';
import { _pedirUnaVez } from '../src/lib/red-segura.js';
import { diaLocal, instante } from '../src/services/turnos.js';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

const MODULOS = { products_enabled: true, reservations_enabled: true };
let a;
let b;
let ajenos; // datos de la empresa B

before(async () => {
  a = await createWorkspace({ name: 'Vinculos A', extra: MODULOS });
  b = await createWorkspace({ name: 'Vinculos B', extra: MODULOS });
  const [{ data: categoria }, { data: recurso }, { data: contacto }] = await Promise.all([
    db.from('product_categories').insert({ workspace_id: b.id, name: 'Secreta de B' }).select('id').single(),
    db.from('resources').insert({ workspace_id: b.id, name: 'Mesa de B' }).select('id').single(),
    db.from('contacts').insert({ workspace_id: b.id, name: 'Cliente de B' }).select('id').single(),
  ]);
  ajenos = { categoria: categoria.id, recurso: recurso.id, contacto: contacto.id };
});

after(async () => {
  for (const t of ['reservations', 'products', 'product_categories', 'resources', 'appointments', 'services']) {
    await db.from(t).delete().in('workspace_id', [a.id, b.id]);
  }
  await cleanup();
  await stopApi();
});

describe('productos y reservas con datos ajenos', () => {
  it('un producto no se cuelga de la categoría de otra empresa', async () => {
    const yo = a.users[0];
    const r = await call('POST', '/api/products', { as: yo, body: { name: 'Mate', category_id: ajenos.categoria } });
    assert.equal(r.status, 404);
    assert.ok(!JSON.stringify(r.body).includes('Secreta de B'));
    const ok = await call('POST', '/api/products', { as: yo, body: { name: 'Mate' } });
    assert.equal(ok.status, 201);
    const cambio = await call('PATCH', `/api/products/${ok.body.product.id}`, { as: yo, body: { category_id: ajenos.categoria } });
    assert.equal(cambio.status, 404);
  });

  // AU-38: la ruta vieja de reservas ya no existe; las del salón (/api/salon) las cubre aislamiento.test
  it('la ruta vieja de reservas ya no existe', async () => {
    const yo = a.users[0];
    const base = { start_at: '2030-01-10T20:00:00Z', end_at: '2030-01-10T22:00:00Z' };
    assert.equal((await call('POST', '/api/reservations', { as: yo, body: { ...base, resource_id: ajenos.recurso } })).status, 404);
    assert.equal((await call('GET', '/api/resources', { as: yo })).status, 404);
  });
});

describe('reserva pública', () => {
  it('si el horario ya no está libre no queda un contacto suelto', async () => {
    const t = await createWorkspace({ name: 'Turnos suelto', extra: { plantillas: ['turnos'] } });
    const dueña = t.users[0];
    await call('PUT', '/api/turnos/config', { as: dueña, body: { horarios: { 1: [['09:00', '12:00']], 2: [['09:00', '12:00']], 3: [['09:00', '12:00']], 4: [['09:00', '12:00']], 5: [['09:00', '12:00']] }, anticipacion_horas: 0 } });
    const s = await call('POST', '/api/turnos/servicios', { as: dueña, body: { name: 'Masaje', duration_minutes: 60 } });
    assert.equal(s.status, 201);
    let d = new Date(Date.now() + 3 * 86_400_000);
    while (new Date(`${diaLocal(d)}T12:00:00Z`).getUTCDay() !== 2) d = new Date(d.getTime() + 86_400_000);
    const inicio = instante(diaLocal(d), 10 * 60).toISOString();
    const ip = () => ({ 'x-forwarded-for': `10.${randomBytes(3).join('.')}` });
    const primero = await call('POST', `/api/public/turnos/${t.slug}/masaje`, { headers: ip(), body: { inicio, nombre: 'Primera', telefono: '2494 111111' } });
    assert.equal(primero.status, 201, JSON.stringify(primero.body));
    const segundo = await call('POST', `/api/public/turnos/${t.slug}/masaje`, { headers: ip(), body: { inicio, nombre: 'Segunda', telefono: '2494 222222' } });
    assert.equal(segundo.status, 409);
    const { data } = await db.from('contacts').select('name').eq('workspace_id', t.id);
    assert.deepEqual(data.map((c) => c.name), ['Primera']);
    await db.from('appointments').delete().eq('workspace_id', t.id);
  });
});

describe('vista previa de links', () => {
  it('un sitio que manda de a poquito se corta en el tiempo total', async () => {
    const servidor = http.createServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'text/html' });
      const goteo = setInterval(() => res.write('a'), 100);
      res.on('close', () => clearInterval(goteo));
    });
    await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
    const url = new URL(`http://127.0.0.1:${servidor.address().port}/`);
    const t0 = Date.now();
    try {
      await assert.rejects(_pedirUnaVez(url, { maxBytes: 300_000, timeoutMs: 800, vence: Date.now() + 800, encabezados: {} }), (e) => e.code === 'TIMEOUT');
      assert.ok(Date.now() - t0 < 2000, `tardó ${Date.now() - t0} ms`);
    } finally {
      servidor.closeAllConnections();
      servidor.close();
    }
  });
});
