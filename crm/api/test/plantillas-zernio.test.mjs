// Plantillas de WhatsApp con Zernio (05/10):
//  b) al conectar un WhatsApp por Zernio se piden solas las de su rubro (antes, solo con Kapso);
//  c) "Pedir una nueva" manda solo esa y queda en revisión;
//  d) el estado se actualiza solo (aviso de Zernio y revisión cada 15 minutos)
//     y se le avisa a la empresa cuando Meta aprueba o rechaza, con el motivo en simple.
process.env.ZERNIO_MODE = 'simulado';
process.env.ZERNIO_WEBHOOK_SECRET ||= 'secreto-de-prueba-zernio';

import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomBytes } from 'node:crypto';
import { call, cleanup, createWorkspace, db, startApi, stopApi } from './helpers.mjs';

const SECRETO = process.env.ZERNIO_WEBHOOK_SECRET;
const { _simularZernio, _conectarSimulada, _plantillasSimuladas } = await import('../src/lib/zernio.js');
let w;
let duena;
let cuenta; // la fila de cuentas_canal
let accountId;

async function webhook(evento) {
  const base = await startApi();
  const cuerpo = JSON.stringify(evento);
  const r = await fetch(`${base}/webhooks/zernio`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-zernio-event-id': evento.id, 'x-zernio-signature': createHmac('sha256', SECRETO).update(cuerpo).digest('hex') },
    body: cuerpo,
  });
  const { esperarWebhooksZernio } = await import('../src/routes/zernio.js');
  await esperarWebhooksZernio();
  return r.status;
}

const cambio = (name, status, reason = 'NONE') => ({
  id: `evt_${randomBytes(6).toString('hex')}`,
  event: 'whatsapp.template.status_updated',
  account: { accountId, profileId: 'pf', platform: 'whatsapp', username: '+54 9 249 400-5555' },
  template: { templateId: randomBytes(4).toString('hex'), name, language: 'es_AR', status, reason },
});

const avisos = async () => (await db.from('notificaciones').select('titulo, cuerpo').eq('workspace_id', w.id)).data ?? [];
const anotadas = async () => (await db.from('cuentas_canal').select('datos').eq('id', cuenta).single()).data.datos.plantillas ?? {};
async function hasta(cond, ms = 4000) {
  for (let t = 0; t < ms; t += 50) {
    if (await cond()) return true;
    await new Promise((ok) => setTimeout(ok, 50));
  }
  return false;
}

before(async () => {
  _simularZernio();
  w = await createWorkspace({ name: 'Plantillas Zernio', members: [{ role: 'owner' }], extra: { plantillas: ['turnos'], config: { turnos: { tipo: 'servicios' } } } });
  duena = w.users[0];
});

after(async () => {
  await db.from('notificaciones').delete().eq('workspace_id', w.id);
  await cleanup();
  await stopApi();
});

describe('plantillas de WhatsApp con Zernio', () => {
  it('b) al conectar el WhatsApp se piden solas las de su rubro y quedan en revisión', async () => {
    const r = await call('POST', '/api/canales/conectar', { as: duena, body: { canal: 'whatsapp' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    cuenta = r.body.cuenta.id;
    const { data: fila } = await db.from('cuentas_canal').select('proveedor_perfil_id').eq('id', cuenta).single();
    accountId = _conectarSimulada({ plataforma: 'whatsapp', perfilId: fila.proveedor_perfil_id })._id;
    const ok = await call('POST', `/api/canales/${cuenta}/confirmar`, { as: duena, body: { cuenta_proveedor: accountId } });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    const { CATALOGO, catalogoPara } = await import('../src/services/plantillas-whatsapp.js');
    const { data: ws } = await db.from('workspaces').select('plantillas, config').eq('id', w.id).single();
    const delRubro = catalogoPara(ws).map((p) => p.nombre);
    assert.ok(delRubro.length > 3);
    // Sale en segundo plano (no hace esperar la conexión)
    assert.ok(await hasta(async () => delRubro.every((n) => _plantillasSimuladas().some((p) => p.name === n))), 'se pidieron todas las del rubro');
    // Las que ya estaban aprobadas no se vuelven a pedir; las de otros rubros, tampoco
    assert.equal(_plantillasSimuladas().filter((p) => p.name === 'recordatorio_turno').length, 1);
    assert.ok(!_plantillasSimuladas().some((p) => p.name === 'propiedad_nueva'));
    assert.ok(CATALOGO.length > delRubro.length);
    assert.ok(await hasta(async () => (await anotadas()).confirmacion_turno?.estado === 'en_revision'));
  });

  it('d) Meta la aprueba: Zernio avisa, el estado cambia y la dueña se entera (una sola vez)', async () => {
    assert.equal(await webhook(cambio('confirmacion_turno', 'APPROVED')), 200);
    assert.equal((await anotadas()).confirmacion_turno.estado, 'aprobada');
    const a = (await avisos()).filter((x) => /aprobó la plantilla "Turno confirmado"/.test(x.titulo));
    assert.equal(a.length, 1);
    assert.match(a[0].cuerpo, /Chats|sola/);
    // El mismo aviso otra vez (Zernio reintenta): no se repite
    await webhook(cambio('confirmacion_turno', 'APPROVED'));
    assert.equal((await avisos()).filter((x) => /aprobó la plantilla "Turno confirmado"/.test(x.titulo)).length, 1);
  });

  it('d) Meta la rechaza: el motivo llega en simple', async () => {
    await webhook(cambio('turno_cancelado', 'REJECTED', 'INVALID_FORMAT'));
    const a = (await avisos()).find((x) => /rechazó la plantilla "Turno o reserva cancelada"/.test(x.titulo));
    assert.ok(a);
    assert.match(a.cuerpo, /formato no es válido/);
    assert.match(a.cuerpo, /pedila de nuevo/);
    assert.deepEqual((await anotadas()).turno_cancelado, { estado: 'rechazada', motivo: 'INVALID_FORMAT' });
  });

  it('d) si el aviso no llega, la revisión de cada 15 minutos lo encuentra', async () => {
    _plantillasSimuladas().find((p) => p.name === 'turno_cambiado').status = 'APPROVED';
    const { revisarPlantillasEnRevision } = await import('../src/services/plantillas-estado.js');
    assert.ok((await revisarPlantillasEnRevision()) >= 1);
    assert.equal((await anotadas()).turno_cambiado.estado, 'aprobada');
    assert.ok((await avisos()).some((x) => /aprobó la plantilla "Turno o reserva cambiada"/.test(x.titulo)));
  });

  it('13/10: prender Pedidos (aunque sea de turnos) pide ya "Cómo va tu pedido"', async () => {
    assert.ok(!_plantillasSimuladas().some((p) => p.name === 'pedido_estado'), 'sin Pedidos no se pide');
    const r = await call('PUT', '/api/pedidos/ajustes', { as: duena, body: { usar: true } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.ok(await hasta(async () => _plantillasSimuladas().some((p) => p.name === 'pedido_estado')), 'se pidió la de pedidos');
    assert.ok(await hasta(async () => (await anotadas()).pedido_estado?.estado === 'en_revision'));
    // Guardar otra cosa de Pedidos no la vuelve a pedir
    await call('PUT', '/api/pedidos/ajustes', { as: duena, body: { pausados: true } });
    await new Promise((ok) => setTimeout(ok, 300));
    assert.equal(_plantillasSimuladas().filter((p) => p.name === 'pedido_estado').length, 1);
  });

  it('13/10: prender Fidelización pide ya "Sumó en su tarjeta"', async () => {
    assert.ok(!_plantillasSimuladas().some((p) => p.name === 'fidelidad_sumo'), 'sin Fidelización no se pide');
    const { guardarConfig } = await import('../src/services/config-empresa.js');
    const { data: ws } = await db.from('workspaces').select('config').eq('id', w.id).single();
    const { error } = await guardarConfig(w.id, ws.config, { ...ws.config, fidelidad: { ...(ws.config.fidelidad ?? {}), activa: true } });
    assert.equal(error, null);
    assert.ok(await hasta(async () => _plantillasSimuladas().some((p) => p.name === 'fidelidad_sumo')), 'se pidió la de la tarjeta');
  });

  it('13/10: la revisión de cada hora pide aunque sea el mismo día si hay una básica nueva', async () => {
    const { tocaPedir, catalogoPara } = await import('../src/services/plantillas-whatsapp.js');
    const ws = { plantillas: ['ventas'], config: { pedidos: { usar: true } } };
    const todas = catalogoPara(ws).map((p) => p.nombre);
    assert.ok(todas.includes('pedido_estado'));
    const limite = Date.now() - 24 * 3600_000;
    const hoy = new Date().toISOString();
    assert.equal(tocaPedir({ datos: { plantillas_pedidas_at: hoy, plantillas_basicas: todas } }, ws, limite), false, 'ya pidió todas hoy');
    assert.equal(tocaPedir({ datos: { plantillas_pedidas_at: hoy, plantillas_basicas: todas.filter((n) => n !== 'pedido_estado') } }, ws, limite), true, 'prendió Pedidos después');
    assert.equal(tocaPedir({ datos: { plantillas_pedidas_at: '2026-01-01T00:00:00Z', plantillas_basicas: todas } }, ws, limite), true, 'pasó un día');
    assert.equal(tocaPedir({ datos: {} }, ws, limite), true, 'nunca se pidió');
    // Sin Pedidos ni Fidelización, esas dos no están (vayan del rubro que vayan)
    const sin = catalogoPara({ plantillas: ['turnos'], config: { turnos: { tipo: 'gastronomia' } } }).map((p) => p.nombre);
    assert.ok(!sin.includes('pedido_estado') && !sin.includes('fidelidad_sumo'));
    assert.ok(catalogoPara({ plantillas: ['inmobiliaria'], config: { fidelidad: { activa: true } } }).some((p) => p.nombre === 'fidelidad_sumo'));
  });

  it('c) "Pedir una nueva" manda solo esa y queda en revisión', async () => {
    const antes = _plantillasSimuladas().length;
    const r = await call('POST', '/api/whatsapp/plantillas/pedir', { as: duena, body: { titulo: 'Pedido listo', tipo: 'aviso', texto: 'Hola {{1}}, tu pedido está listo para retirar. Te esperamos.', ejemplos: ['Ana'] } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(_plantillasSimuladas().length, antes + 1);
    assert.equal(r.body.nombre, 'pedido_listo');
    assert.equal((await anotadas()).pedido_listo.estado, 'en_revision');
    assert.equal(r.body.propias.find((p) => p.nombre === 'pedido_listo').estado, 'en_revision');
  });

  it('la primera vez que se ven no avisa de las que ya estaban aprobadas', async () => {
    const { anotarPlantillas } = await import('../src/services/plantillas-estado.js');
    const n = (await avisos()).length;
    await anotarPlantillas(cuenta, [{ nombre: 'una_vieja', status: 'APPROVED' }]);
    assert.equal((await avisos()).length, n);
  });

  it('el webhook de Zernio pide el aviso de plantillas', async () => {
    const { EVENTOS_WEBHOOK } = await import('../src/services/zernio-cuentas.js');
    assert.ok(EVENTOS_WEBHOOK.includes('whatsapp.template.status_updated'));
  });
});
