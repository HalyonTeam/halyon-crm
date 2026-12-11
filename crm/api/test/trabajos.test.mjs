// Bandeja de trabajos del webhook de WhatsApp (SA-06): lo que se hace
// después del "recibido" (contacto, bot, archivo) no se pierde si la API se
// cae o si algo falla, y no se repite lo que ya salió bien.
process.env.IA_MODE = 'simulado';
process.env.BOT_ESPERA_MS = '0';
process.env.EMAIL_MODE = 'simulado';
process.env.SUPER_ADMIN_UID = `test-super-${Math.random().toString(36).slice(2, 10)}`;

import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';
import { cuentaZernio, mensajeZernio } from './zernio-sim.mjs';

const superAdmin = { uid: process.env.SUPER_ADMIN_UID, email: `${process.env.SUPER_ADMIN_UID}@test.halyon` };
let ws;
let cuenta;
let trabajos;
let ia;

const mandarTexto = (from, texto) => mensajeZernio(cuenta, from, texto, { perfil: 'Carla' });

const charlaDe = async (from) => (await db.from('conversaciones').select('id, contact_id').eq('workspace_id', ws.id).eq('contacto_ref', `+${from}`).single()).data;
const respuestasDelBot = async (convId) => (await db.from('mensajes').select('id', { count: 'exact', head: true }).eq('conversacion_id', convId).eq('sent_by', 'bot')).count;
const trabajoDe = async (convId) => {
  const { data: m } = await db.from('mensajes').select('id').eq('conversacion_id', convId).eq('direction', 'inbound').order('created_at', { ascending: false }).limit(1).single();
  return (await db.from('trabajos').select('*').eq('clave', `mensaje:${m.id}`).single()).data;
};

before(async () => {
  trabajos = await import('../src/services/trabajos.js');
  ia = await import('../src/services/ia.js');
  ws = await createWorkspace({ name: 'Trabajos', extra: { ai_features_enabled: true } });
  cuenta = await cuentaZernio(ws.id, { bot: true });
  await db.from('team_members').insert({ workspace_id: ws.id, email: superAdmin.email, name: 'Super Admin', role: 'owner', status: 'activo', firebase_uid: superAdmin.uid });
});

after(async () => {
  trabajos._pausar?.(false);
  await db.from('trabajos').delete().eq('workspace_id', ws.id);
  await db.from('conversaciones').delete().eq('workspace_id', ws.id);
  await cleanup();
  await stopApi();
});

describe('trabajos después del "recibido" (SA-06)', () => {
  it('si la API se cae justo después de responder, al volver hace lo pendiente una sola vez', async () => {
    trabajos._pausar(true); // "se cayó": nadie procesa
    const from = '5492494111001';
    assert.equal(await mandarTexto(from, 'Hola, quería consultar'), 200);
    const c = await charlaDe(from);
    assert.equal(await respuestasDelBot(c.id), 0);
    const t = await trabajoDe(c.id);
    assert.equal(t.estado, 'pendiente', 'lo que falta quedó guardado');
    trabajos._pausar(false); // "volvió"
    await trabajos.procesarTrabajos();
    assert.equal(await respuestasDelBot(c.id), 1);
    assert.ok((await charlaDe(from)).contact_id, 'creó el contacto');
    assert.equal((await trabajoDe(c.id)).estado, 'hecho');
    await trabajos.procesarTrabajos();
    assert.equal(await respuestasDelBot(c.id), 1, 'no se repite');
  });

  it('si la IA falla, se reintenta más tarde y contesta una vez', async () => {
    const from = '5492494111002';
    ia._fallarIA(1);
    assert.equal(await mandarTexto(from, 'Hola'), 200);
    const c = await charlaDe(from);
    assert.equal(await respuestasDelBot(c.id), 0);
    const t = await trabajoDe(c.id);
    assert.equal(t.estado, 'pendiente');
    assert.match(t.ultimo_error, /error_ia/);
    assert.ok(new Date(t.proximo_at) > new Date(), 'espera antes de reintentar');
    await db.from('trabajos').update({ proximo_at: new Date().toISOString() }).eq('id', t.id);
    await trabajos.procesarTrabajos();
    assert.equal(await respuestasDelBot(c.id), 1);
    assert.equal((await trabajoDe(c.id)).estado, 'hecho');
  });

  it('si se cortó con el agente a mitad de camino y ya había contestado, no contesta de nuevo', async () => {
    const from = '5492494111001';
    const c = await charlaDe(from);
    const t = await trabajoDe(c.id);
    await db.from('trabajos').update({ estado: 'en_curso', tomado_hasta: new Date(Date.now() - 1000).toISOString(), datos: { ...t.datos, pasos: { archivo: true, contacto: true, bot: 'en_curso' } } }).eq('id', t.id);
    await trabajos.procesarTrabajos();
    assert.equal(await respuestasDelBot(c.id), 1);
    assert.equal((await trabajoDe(c.id)).estado, 'hecho');
  });

  it('lo que se agota queda a la vista del Super Admin y se puede reprocesar', async () => {
    await trabajos.encolar({ tipo: 'zernio_mensaje', clave: `prueba:${randomBytes(4).toString('hex')}`, workspaceId: ws.id, datos: { mensaje_id: '00000000-0000-0000-0000-00000000dead' }, maxIntentos: 1 });
    ia._fallarIA(0);
    await trabajos.encolar({ tipo: 'no_existe', clave: `prueba:${randomBytes(4).toString('hex')}`, workspaceId: ws.id });
    await trabajos.procesarTrabajos();
    const lista = await call('GET', '/api/super/trabajos', { as: superAdmin });
    assert.equal(lista.status, 200, JSON.stringify(lista.body));
    const fallido = lista.body.fallidos.find((x) => x.tipo === 'no_existe');
    assert.ok(fallido, 'se ve el fallido');
    // Sin procesar mientras se mira (el reintento dispara una pasada en este mismo proceso)
    trabajos._pausar(true);
    const r = await call('POST', `/api/super/trabajos/${fallido.id}/reintentar`, { as: superAdmin });
    assert.equal(r.status, 200);
    const { data } = await db.from('trabajos').select('estado, intentos').eq('id', fallido.id).single();
    trabajos._pausar(false);
    assert.deepEqual(data, { estado: 'pendiente', intentos: 0 });
    await db.from('trabajos').delete().eq('id', fallido.id);
    const nadie = await call('GET', '/api/super/trabajos', { as: { uid: 'otro-cualquiera' } });
    assert.equal(nadie.status, 403);
  });
});
