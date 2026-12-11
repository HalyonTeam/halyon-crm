// Cuentas de Zernio como conexión real: si se desconectan en Zernio el CRM se
// entera aunque no llegue el aviso, el webhook de la API se registra solo y el
// Super Admin asigna a una empresa una cuenta conectada desde el panel de
// Zernio (mudando el número desde Kapso sin perder las charlas).
import { randomBytes } from 'node:crypto';
process.env.ZERNIO_MODE = 'simulado';
process.env.ZERNIO_WEBHOOK_SECRET = 'secreto-de-prueba';
process.env.SUPER_ADMIN_UID = `test-super-${randomBytes(4).toString('hex')}`;
process.env.EMAIL_MODE = 'simulado';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

// Zernio se carga después de prender el modo simulado (los import de arriba se
// evalúan antes que el cuerpo): así ninguna prueba llega al Zernio de verdad.
const { _simularZernio, _webhooksSimulados, zernioConfig } = await import('../src/lib/zernio.js');
const { asegurarWebhookDeZernio, EVENTOS_WEBHOOK, sincronizarCuentasZernio } = await import('../src/services/zernio-cuentas.js');
if (!zernioConfig.simulado) throw new Error('Estas pruebas tienen que correr con Zernio simulado');

const sufijo = randomBytes(4).toString('hex');
const id = (n) => `zc${sufijo}${n}`;
const maxi = { uid: process.env.SUPER_ADMIN_UID, email: `${process.env.SUPER_ADMIN_UID}@test.halyon` };
let casa;
let a;
let b;

async function cuenta(ws, datos) {
  const fila = { workspace_id: ws, canal: 'whatsapp', nombre: 'WhatsApp', clave: `cuenta:${randomBytes(6).toString('hex')}`, proveedor: 'zernio', estado: 'conectada', ...datos };
  const { data, error } = await db.from('cuentas_canal').insert(fila).select('*').single();
  if (error) throw error;
  return data;
}
const estadoDe = async (fila) => (await db.from('cuentas_canal').select('estado, datos, proveedor, clave, proveedor_cuenta_id').eq('id', fila.id).single()).data;

before(async () => {
  casa = await createWorkspace({ name: 'Casa Zernio', members: [{ role: 'owner' }] });
  await db.from('team_members').insert({ workspace_id: casa.id, email: maxi.email, name: 'Maxi', role: 'owner', status: 'activo', firebase_uid: maxi.uid });
  a = await createWorkspace({ name: 'Empresa A', members: [{ role: 'owner' }] });
  b = await createWorkspace({ name: 'Empresa B', members: [{ role: 'owner' }] });
});

after(async () => {
  await db.from('auditoria').delete().eq('actor_uid', maxi.uid);
  await cleanup();
  await stopApi();
});

describe('Estado de las cuentas de Zernio', () => {
  it('si una cuenta se desconecta en Zernio, en el CRM también (y vuelve si se reconecta)', async () => {
    const sigue = await cuenta(a.id, { proveedor_cuenta_id: id(1) });
    const borrada = await cuenta(a.id, { proveedor_cuenta_id: id(2), nombre: 'WhatsApp Soporte' });
    const volvio = await cuenta(a.id, { proveedor_cuenta_id: id(3), estado: 'vencida' });
    const inactiva = await cuenta(a.id, { proveedor_cuenta_id: id(4), canal: 'instagram', nombre: 'Instagram' });
    _simularZernio({
      cuentas: [
        { _id: id(1), platform: 'whatsapp', username: '+54 9 11 0000-0001', isActive: true },
        { _id: id(3), platform: 'whatsapp', username: '+54 9 11 0000-0003', isActive: true },
        { _id: id(4), platform: 'instagram', username: 'tienda', isActive: false },
      ],
    });
    const r = await sincronizarCuentasZernio({ soloEmpresas: [a.id] });
    assert.deepEqual(r, { revisadas: 4, desconectadas: 1, vencidas: 1, reconectadas: 1 });
    assert.equal((await estadoDe(sigue)).estado, 'conectada');
    assert.equal((await estadoDe(borrada)).estado, 'desconectada');
    const re = await estadoDe(volvio);
    assert.deepEqual({ estado: re.estado, numero: re.datos.numero }, { estado: 'conectada', numero: '+54 9 11 0000-0003' });
    const ig = await estadoDe(inactiva);
    assert.deepEqual({ estado: ig.estado, usuario: ig.datos.usuario }, { estado: 'vencida', usuario: 'tienda' });
    const { data: avisos } = await db.from('notificaciones').select('titulo').eq('workspace_id', a.id);
    assert.ok(avisos.some((x) => x.titulo === 'WhatsApp Soporte se desconectó'));
    assert.ok(avisos.some((x) => x.titulo === 'Instagram se cortó'));
    // Una segunda vuelta no cambia nada
    assert.deepEqual(await sincronizarCuentasZernio({ soloEmpresas: [a.id] }), { revisadas: 3, desconectadas: 0, vencidas: 0, reconectadas: 0 });
  });
});

describe('Webhook de la API en Zernio', () => {
  it('sin dirección pública no registra nada; con una, lo crea una sola vez con todos los eventos', async () => {
    _simularZernio();
    assert.equal(await asegurarWebhookDeZernio({ base: 'http://localhost:3000' }), null);
    assert.equal(await asegurarWebhookDeZernio({ base: 'https://localhost:3000' }), null);
    const r1 = await asegurarWebhookDeZernio({ base: 'https://api.ejemplo.test/' });
    assert.equal(r1.creado, true);
    assert.equal(r1.url, 'https://api.ejemplo.test/webhooks/zernio');
    const r2 = await asegurarWebhookDeZernio({ base: 'https://api.ejemplo.test' });
    assert.equal(r2.creado, false);
    const lista = _webhooksSimulados();
    assert.equal(lista.length, 1);
    assert.deepEqual([...lista[0].events].sort(), [...EVENTOS_WEBHOOK].sort());
    assert.ok(lista[0].events.includes('comment.received'));
    await assert.rejects(() => asegurarWebhookDeZernio({ base: 'https://api.ejemplo.test', secreto: '' }), /ZERNIO_WEBHOOK_SECRET/);
  });
});

describe('Super Admin: cuentas de Zernio', () => {
  it('solo el Super Admin ve y asigna cuentas de Zernio', async () => {
    _simularZernio({ cuentas: [{ _id: id(10), platform: 'whatsapp', username: '+54 9 11 1000-0010', isActive: true, profileId: { _id: 'perfil1' } }] });
    const no = await call('GET', '/api/super/zernio/cuentas', { as: a.users[0] });
    assert.equal(no.status, 403);
    const noAsigna = await call('POST', `/api/super/empresas/${a.id}/zernio`, { as: a.users[0], body: { cuenta: id(10) } });
    assert.equal(noAsigna.status, 403);
    const r = await call('GET', '/api/super/zernio/cuentas', { as: maxi });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(r.body.cuentas.map((c) => [c.id, c.empresa]), [[id(10), null]]);
  });

  it('asigna, no pisa otra empresa sin confirmar, mueve y saca', async () => {
    _simularZernio({ cuentas: [{ _id: id(11), platform: 'instagram', username: 'libreria.sol', displayName: 'Librería Sol', isActive: true, profileId: { _id: 'perfil2' } }] });
    const r = await call('POST', `/api/super/empresas/${a.id}/zernio`, { as: maxi, body: { cuenta: id(11) } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const { data: filaA } = await db.from('cuentas_canal').select('*').eq('workspace_id', a.id).eq('proveedor_cuenta_id', id(11)).single();
    // La cuenta pasa al perfil de Zernio de la empresa (uno por empresa)
    const { data: wa } = await db.from('workspaces').select('config').eq('id', a.id).single();
    assert.ok(wa.config.zernio_perfil_id && wa.config.zernio_perfil_id !== 'perfil2');
    assert.deepEqual({ canal: filaA.canal, nombre: filaA.nombre, estado: filaA.estado, usuario: filaA.datos.usuario, perfil: filaA.proveedor_perfil_id }, { canal: 'instagram', nombre: 'Instagram', estado: 'conectada', usuario: 'libreria.sol', perfil: wa.config.zernio_perfil_id });
    // La empresa la ve en Canales
    const canales = await call('GET', '/api/canales', { as: a.users[0] });
    assert.ok(canales.body.cuentas.some((c) => c.id === filaA.id && c.detalle === '@libreria.sol'));

    const ocupada = await call('POST', `/api/super/empresas/${b.id}/zernio`, { as: maxi, body: { cuenta: id(11) } });
    assert.equal(ocupada.status, 409);
    assert.equal(ocupada.body.code, 'cuenta_ocupada');
    const movida = await call('POST', `/api/super/empresas/${b.id}/zernio`, { as: maxi, body: { cuenta: id(11), mover: true } });
    assert.equal(movida.status, 200);
    assert.equal((await estadoDe(filaA)).estado, 'desconectada');
    const lista = await call('GET', '/api/super/zernio/cuentas', { as: maxi });
    const enB = lista.body.cuentas.find((c) => c.id === id(11)).empresa;
    assert.equal(enB.id, b.id);

    const ajena = await call('DELETE', `/api/super/empresas/${a.id}/zernio/${enB.cuenta_canal_id}`, { as: maxi });
    assert.equal(ajena.status, 404, 'no saca una cuenta de otra empresa');
    const fuera = await call('DELETE', `/api/super/empresas/${b.id}/zernio/${enB.cuenta_canal_id}`, { as: maxi });
    assert.equal(fuera.status, 200);
    const inexistente = await call('POST', `/api/super/empresas/${b.id}/zernio`, { as: maxi, body: { cuenta: id(99) } });
    assert.equal(inexistente.status, 404);
  });
});

describe('Cuentas de ejemplo', () => {
  it('se ven en la bandeja pero no mandan nada, y lo dicen claro', async () => {
    const ig = await cuenta(a.id, { canal: 'instagram', nombre: 'Instagram de ejemplo', proveedor: 'simulado', proveedor_cuenta_id: null });
    await db.from('mensajes').insert({ workspace_id: a.id, channel: 'instagram', direction: 'inbound', waba_phone: ig.clave, contact_phone: `ig:ej${sufijo}`, type: 'text', body: 'Hola, ¿precio?', status: 'received', sent_at: new Date().toISOString() });
    const { data: conv } = await db.from('conversaciones').select('id').eq('workspace_id', a.id).eq('contacto_ref', `ig:ej${sufijo}`).single();
    const r = await call('POST', `/api/conversaciones/${conv.id}/mensajes`, { as: a.users[0], body: { texto: 'hola' } });
    assert.equal(r.status, 400);
    assert.match(r.body.error, /cuenta de ejemplo/);
    const { data: com } = await db
      .from('comentarios')
      .insert({ workspace_id: a.id, cuenta_id: ig.id, plataforma: 'instagram', externo_id: `cm-ej${sufijo}`, post_externo_id: 'post-ej', texto: '¿Precio?' })
      .select('id')
      .single();
    const rc = await call('POST', `/api/comentarios/${com.id}/responder`, { as: a.users[0], body: { texto: 'hola' } });
    assert.deepEqual([rc.status, rc.body.code], [400, 'ejemplo']);
    const ro = await call('POST', `/api/comentarios/${com.id}/ocultar`, { as: a.users[0], body: { ocultar: true } });
    assert.deepEqual([ro.status, ro.body.code], [400, 'ejemplo']);
    // La revisión de Zernio no las toca (no son de Zernio)
    _simularZernio({ cuentas: [] });
    await sincronizarCuentasZernio({ soloEmpresas: [a.id] });
    assert.equal((await estadoDe(ig)).estado, 'conectada');
  });
});

