// Tanda 2 (A4 y A5): lo de Chats cuenta igual en todos lados.
// - /api/conversaciones/no-leidas: "chats" son los chats sin leer (sin mails
//   ni comentarios), "correo" los mails y "comentarios" aparte. Quien no
//   administra cuenta lo suyo y lo de nadie.
// - /api/hoy: "esperan" son las charlas cuyo último mensaje es del cliente
//   (leídas o no: su propia palabra, "esperan respuesta"), con la misma regla
//   de "lo mío". Todo chat sin leer de la persona está también ahí.
// - A5: una charla de Instagram sin contacto trae su nombre (nunca "ig:…").
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

let ws;
let dueño;
let vendedora;
const charlas = {};

async function charla(clave, { canal = 'whatsapp', ref, cuenta, raw, leida = false, respondida = false, asignada = null }) {
  const base = { workspace_id: ws.id, channel: canal, waba_phone: cuenta, contact_phone: ref, type: 'text', sent_at: new Date(Date.now() - 60_000).toISOString() };
  const { data: m, error } = await db
    .from('mensajes')
    .insert({ ...base, direction: 'inbound', body: `Hola (${clave})`, status: 'received', external_id: `wamid.CC${randomBytes(6).toString('hex')}`, raw: raw ?? {} })
    .select('conversacion_id')
    .single();
  if (error) throw error;
  if (respondida) {
    const r = await db.from('mensajes').insert({ ...base, direction: 'outbound', body: 'Te respondo', status: 'sent', sent_at: new Date().toISOString(), external_id: `wamid.CC${randomBytes(6).toString('hex')}` });
    if (r.error) throw r.error;
  }
  const cambio = { asignada_a: asignada };
  if (leida || respondida) Object.assign(cambio, { no_leidos: 0, marcada_no_leida: false });
  await db.from('conversaciones').update(cambio).eq('id', m.conversacion_id);
  charlas[clave] = m.conversacion_id;
}

before(async () => {
  ws = await createWorkspace({ name: 'Contadores', members: [{ role: 'owner', name: 'Maxi' }, { role: 'vendedor', name: 'Lucía' }] });
  [dueño, vendedora] = ws.users;
  const wa = 'cuenta:contadores';
  await charla('sinLeer', { ref: '+5491100004001', cuenta: wa });
  await charla('leidaSinResponder', { ref: '+5491100004002', cuenta: wa, leida: true });
  await charla('respondida', { ref: '+5491100004003', cuenta: wa, respondida: true });
  await charla('delDueño', { ref: '+5491100004004', cuenta: wa, asignada: dueño.memberId });
  await charla('mail', { canal: 'email', ref: 'carla@cliente.test', cuenta: 'email:contadores' });
  await charla('instagram', { canal: 'instagram', ref: 'ig:98765432101', cuenta: 'ig:contadores', raw: { perfil: 'moda.luna' } });
  // Un comentario nuevo de Instagram (va en su pestaña, no suma a Chats)
  const { data: cuenta, error } = await db
    .from('cuentas_canal')
    .insert({ id: randomUUID(), workspace_id: ws.id, canal: 'instagram', nombre: 'Instagram', clave: `prueba:ig:${randomBytes(4).toString('hex')}`, estado: 'conectada', proveedor: 'simulado' })
    .select('id')
    .single();
  if (error) throw error;
  const c = await db.from('comentarios').insert({ workspace_id: ws.id, cuenta_id: cuenta.id, plataforma: 'instagram', externo_id: `c-${randomUUID()}`, post_externo_id: 'post-1', autor_usuario: 'alguien', texto: '¿Precio?', estado: 'nuevo' });
  if (c.error) throw c.error;
});

after(async () => {
  await cleanup();
  await stopApi();
});

describe('A4 · un solo juego de números para Chats', () => {
  it('el dueño: chats sin leer sin mails ni comentarios; el correo y los comentarios aparte', async () => {
    const r = await call('GET', '/api/conversaciones/no-leidas', { as: dueño });
    assert.equal(r.status, 200);
    // sinLeer + delDueño + instagram (la leída, la respondida y el mail no)
    assert.equal(r.body.chats, 3);
    assert.equal(r.body.correo, 1);
    assert.equal(r.body.comentarios, 1);
  });

  it('la vendedora cuenta lo suyo y lo de nadie (no la charla del dueño)', async () => {
    const r = await call('GET', '/api/conversaciones/no-leidas', { as: vendedora });
    assert.equal(r.body.chats, 2);
  });

  it('Hoy cuenta las que esperan respuesta (leídas o no) con la misma regla de "lo mío"', async () => {
    const esperan = async (u) => (await call('GET', '/api/hoy', { as: u })).body.esperan.map((c) => c.id).sort();
    const delDueño = await esperan(dueño);
    const deLucia = await esperan(vendedora);
    // 14/10 (Maxi): los mails no cuentan en Hoy salvo que se prenda en Conexiones → Mail
    assert.deepEqual(delDueño, [charlas.sinLeer, charlas.leidaSinResponder, charlas.delDueño, charlas.instagram].sort());
    assert.deepEqual(deLucia, [charlas.sinLeer, charlas.leidaSinResponder, charlas.instagram].sort());
    assert.ok(!delDueño.includes(charlas.respondida), 'la respondida no espera');
  });

  it('todo chat sin leer de la persona también está en "esperan respuesta" de su Hoy', async () => {
    for (const u of [dueño, vendedora]) {
      const hoy = new Set((await call('GET', '/api/hoy', { as: u })).body.esperan.map((c) => c.id));
      const sinLeer = (await call('GET', '/api/conversaciones?filtro=sin-leer&grupo=chats', { as: u })).body.conversaciones;
      const mias = sinLeer.filter((c) => u === dueño || !c.asignada_a || c.asignada_a === u.memberId);
      for (const c of mias) assert.ok(hoy.has(c.id), `${u.role}: ${c.contacto_ref} sin leer y no está en Hoy`);
    }
  });
});

describe('A5 · nombres de verdad en Hoy', () => {
  it('una charla de Instagram sin contacto trae el nombre del perfil, como en Chats', async () => {
    const hoy = (await call('GET', '/api/hoy', { as: dueño })).body.esperan.find((c) => c.id === charlas.instagram);
    assert.equal(hoy.nombre_sugerido, 'moda.luna');
    const lista = (await call('GET', '/api/conversaciones?grupo=chats', { as: dueño })).body.conversaciones.find((c) => c.id === charlas.instagram);
    assert.equal(lista.nombre_sugerido, hoy.nombre_sugerido);
  });

  it('una de WhatsApp sin perfil no inventa un nombre (la app muestra el teléfono)', async () => {
    const hoy = (await call('GET', '/api/hoy', { as: dueño })).body.esperan.find((c) => c.id === charlas.sinLeer);
    assert.equal(hoy.nombre_sugerido, undefined);
  });
});
