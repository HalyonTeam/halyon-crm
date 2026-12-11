// Pasada de seguridad del 2026-09-28: lo que se encontró y se arregló.
// - "Ve solo lo suyo" también en la charla, la bandeja y la IA (la oportunidad
//   de otra persona no se ve) y al escribir primero a un número.
// - La ruta vieja del panel (/api/dashboard) ya no existe.
// - Aprobar una solicitud de acceso no le quita el lugar a otra cuenta.
// - La reserva pública no le completa el mail a un cliente que ya existía.
// - El link para conectar WhatsApp solo lo ven dueños y administradores.
process.env.IA_MODE = 'simulado';

import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { call, cleanup, createWorkspace, db, startApi, stopApi } from './helpers.mjs';
import { cuentaZernio } from './zernio-sim.mjs';

let ws;
let dueña;
let ana; // vendedora
let beto; // vendedor
let contacto;
let leadDeBeto;
let charla;
const TEL = `+549249477${String(Math.floor(Math.random() * 9000) + 1000)}`;

before(async () => {
  ws = await createWorkspace({
    name: 'Seguridad',
    members: [{ role: 'owner', name: 'Dueña' }, { role: 'vendedor', name: 'Ana' }, { role: 'vendedor', name: 'Beto' }],
    extra: { ai_features_enabled: true, config: { equipo: { vendedor_ve: 'lo_suyo' } } },
  });
  [dueña, ana, beto] = ws.users;
  const cuenta = await cuentaZernio(ws.id);
  const { data: c } = await db.from('contacts').insert({ workspace_id: ws.id, name: 'Cliente de Beto', phone: TEL }).select('id').single();
  contacto = c;
  const { data: l } = await db.from('leads').insert({ workspace_id: ws.id, title: 'Venta de Beto', stage: 'nuevo', contact_id: c.id, assigned_to: beto.memberId, proxima_accion: 'Llamar el lunes' }).select('id').single();
  leadDeBeto = l;
  // El cliente escribió y la charla quedó sin asignar (lo normal en la bandeja)
  const { data: m, error } = await db
    .from('mensajes')
    .insert({ workspace_id: ws.id, channel: 'whatsapp', direction: 'inbound', waba_phone: cuenta.clave, contact_phone: TEL, contact_id: c.id, type: 'text', body: 'Hola, ¿cómo va lo mío?', status: 'received', sent_at: new Date().toISOString() })
    .select('conversacion_id')
    .single();
  if (error) throw error;
  charla = m.conversacion_id;
});

after(async () => {
  await cleanup();
  await stopApi();
});

describe('"ve solo lo suyo" en conversaciones y en la IA', () => {
  it('en la charla, Ana no ve la oportunidad de Beto (y Beto sí)', async () => {
    const deAna = await call('GET', `/api/conversaciones/${charla}`, { as: ana });
    assert.equal(deAna.status, 200);
    assert.deepEqual(deAna.body.oportunidades, []);
    const deBeto = await call('GET', `/api/conversaciones/${charla}`, { as: beto });
    assert.deepEqual(deBeto.body.oportunidades.map((o) => o.id), [leadDeBeto.id]);
  });

  it('en la bandeja tampoco aparece, ni con el filtro "con oportunidad"', async () => {
    const lista = await call('GET', '/api/conversaciones', { as: ana });
    const suya = lista.body.conversaciones.find((c) => c.id === charla);
    assert.ok(suya, 'la charla sin asignar la ve');
    assert.equal(suya.oportunidad, null);
    const filtrada = await call('GET', '/api/conversaciones?filtro=con-oportunidad', { as: ana });
    assert.equal(filtrada.body.conversaciones.some((c) => c.id === charla), false);
  });

  it('la IA no recibe ni devuelve la oportunidad de otra persona', async () => {
    const r = await call('POST', `/api/conversaciones/${charla}/analizar`, { as: ana });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.oportunidad_id, null);
    const b = await call('POST', `/api/conversaciones/${charla}/analizar`, { as: beto });
    assert.equal(b.body.oportunidad_id, leadDeBeto.id);
  });

  it('escribir primero a un número con charla de otra persona no deja meterse ni cambia el contacto', async () => {
    await db.from('conversaciones').update({ asignada_a: beto.memberId }).eq('id', charla);
    const r = await call('POST', '/api/conversaciones/nueva', { as: ana, body: { telefono: TEL, plantilla: { nombre: 'hola', idioma: 'es_AR', parametros: [] } } });
    assert.equal(r.status, 409);
    const { data: c } = await db.from('conversaciones').select('contact_id').eq('id', charla).single();
    assert.equal(c.contact_id, contacto.id);
    // Un contacto de otra empresa no se puede usar
    const otra = await createWorkspace({ name: 'Otra' });
    const { data: ajeno } = await db.from('contacts').insert({ workspace_id: otra.id, name: 'Ajeno' }).select('id').single();
    const mal = await call('POST', '/api/conversaciones/nueva', { as: ana, body: { telefono: '2494000999', contact_id: ajeno.id, plantilla: { nombre: 'hola', idioma: 'es_AR', parametros: [] } } });
    assert.equal(mal.status, 400);
  });
});

describe('lo que se sacó o se cerró', () => {
  it('la ruta vieja del panel ya no existe', async () => {
    const r = await call('GET', '/api/dashboard', { as: ana });
    assert.equal(r.status, 404);
  });

  it('aprobar una solicitud con el mail de otra persona del equipo no le quita el lugar', async () => {
    const mail = `real-${randomBytes(3).toString('hex')}@ejemplo.com`;
    await db.from('team_members').insert({ workspace_id: ws.id, firebase_uid: 'uid-real-de-la-persona', email: mail, name: 'Real', role: 'vendedor', roles: ['vendedor'], status: 'activo' });
    const { data: pedido } = await db.from('pending_signups').insert({ workspace_id: ws.id, firebase_uid: 'uid-de-otro', email: mail, status: 'pending' }).select('id').single();
    const r = await call('POST', `/api/team/pending-signups/${pedido.id}/approve`, { as: dueña, body: { role: 'vendedor' } });
    assert.equal(r.status, 409);
    const { data: m } = await db.from('team_members').select('firebase_uid').eq('workspace_id', ws.id).eq('email', mail).single();
    assert.equal(m.firebase_uid, 'uid-real-de-la-persona');
  });

  it('la reserva pública no le carga un mail a un cliente que ya existía', async () => {
    const { contactoPorTelefono } = await import('../src/services/turnos.js');
    const tel = `+549249488${String(Math.floor(Math.random() * 9000) + 1000)}`;
    await db.from('contacts').insert({ workspace_id: ws.id, name: 'Clienta', phone: tel });
    const c = await contactoPorTelefono(ws.id, { nombre: 'Otra persona', telefono: tel, email: 'atacante@ejemplo.com', completarMail: false });
    const { data } = await db.from('contacts').select('email').eq('id', c.id).single();
    assert.equal(data.email, null);
  });

  it('las respuestas de la API no se guardan en caché ni se muestran dentro de otra página', async () => {
    const base = await startApi();
    const r = await fetch(`${base}/health`);
    assert.equal(r.headers.get('cache-control'), 'no-store');
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(r.headers.get('x-frame-options'), 'DENY');
  });
});
