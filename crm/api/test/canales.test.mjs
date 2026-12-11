// Capa de canales (fase 1 de Zernio): cada charla sale por la cuenta de
// cuentas_canal que la conecta, sea cual sea el proveedor. Con Zernio simulado.
process.env.IA_MODE = 'simulado';

import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';
import { cuentaZernio } from './zernio-sim.mjs';

let ws;
let dueña;
let cuenta;
let charla;

before(async () => {
  ws = await createWorkspace({ name: 'Canales' });
  [dueña] = ws.users;
  cuenta = await cuentaZernio(ws.id);
  // Un cliente que escribió hace un rato (la ventana de 24 h está abierta)
  const { data: m, error } = await db
    .from('mensajes')
    .insert({ workspace_id: ws.id, channel: 'whatsapp', direction: 'inbound', waba_phone: cuenta.clave, contact_phone: '+5492494000001', type: 'text', body: 'hola', status: 'received', sent_at: new Date().toISOString() })
    .select('conversacion_id')
    .single();
  if (error) throw error;
  charla = m.conversacion_id;
});

after(async () => {
  await cleanup();
  await stopApi();
});

describe('capa de canales', () => {
  it('la empresa tiene su WhatsApp en cuentas_canal y la charla sale por esa cuenta', async () => {
    const { data: cuentas } = await db.from('cuentas_canal').select('clave, proveedor, estado').eq('workspace_id', ws.id);
    assert.deepEqual(cuentas, [{ clave: cuenta.clave, proveedor: 'zernio', estado: 'conectada' }]);
    const r = await call('POST', `/api/conversaciones/${charla}/mensajes`, { as: dueña, body: { texto: 'Te respondo por acá' } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const { data: salio } = await db.from('mensajes').select('waba_phone, external_id').eq('conversacion_id', charla).eq('direction', 'outbound').single();
    assert.equal(salio.waba_phone, cuenta.clave);
    assert.ok(salio.external_id, 'queda el id de WhatsApp del mensaje');
  });

  it('escribir primero usa el WhatsApp principal de la empresa', async () => {
    const r = await call('POST', '/api/conversaciones/nueva', {
      as: dueña,
      body: { telefono: '2494000002', plantilla: { nombre: 'hola', idioma: 'es_AR', parametros: [] } },
    });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.conversacion.cuenta, cuenta.clave);
  });

  it('si el número se desconecta, la charla vieja no intenta mandar por él', async () => {
    await db.from('cuentas_canal').update({ estado: 'desconectada', desconectada_at: new Date().toISOString() }).eq('id', cuenta.id);
    const r = await call('POST', `/api/conversaciones/${charla}/mensajes`, { as: dueña, body: { texto: '¿Seguís ahí?' } });
    assert.equal(r.status, 400);
    assert.match(r.body.error, /ya no está conectado/);
    const nueva = await call('POST', '/api/conversaciones/nueva', { as: dueña, body: { telefono: '2494000003', plantilla: { nombre: 'hola', idioma: 'es_AR', parametros: [] } } });
    assert.equal(nueva.status, 400);
  });

  it('cuando vuelve el mismo número, la misma charla sigue andando', async () => {
    await db.from('cuentas_canal').update({ estado: 'conectada', desconectada_at: null }).eq('id', cuenta.id);
    const r = await call('POST', `/api/conversaciones/${charla}/mensajes`, { as: dueña, body: { texto: 'Ya estamos de vuelta' } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
  });
});
