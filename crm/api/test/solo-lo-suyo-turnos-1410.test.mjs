// Auditoría de seguridad del 14/10: con "solo lo suyo", un profesional ve sus
// turnos y los sin asignar, nunca los de un compañero. Tampoco en el calendario
// con la ficha en pausa, en Hoy ("por confirmar"), en "Entró recién", en la
// campana ni en el celular. Y Hoy y el Pipo de la mañana respetan las
// secciones del rol (Pedidos, Chats).
process.env.IA_MODE = 'simulado';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

const { avisar } = await import('../src/services/notificaciones.js');
const { puedeVerAviso } = await import('../src/services/avisos-push.js');
const { recortarHoy } = await import('../src/routes/hoy.js');

let w;
let ana; // atiende, ve solo lo suyo
let recepcion; // no atiende: ve todos los turnos
let fichaAna;
let fichaBeto;
const turnos = {};

before(async () => {
  w = await createWorkspace({
    name: 'Lo suyo turnos 14-10',
    members: [{ role: 'owner' }, { role: 'operador', name: 'Ana' }, { role: 'operador', name: 'Recepción' }],
    extra: { plantillas: ['turnos'], appointments_enabled: true, config: { equipo: { vendedor_ve: 'lo_suyo' } } },
  });
  [, ana, recepcion] = w.users;
  ({ data: fichaAna } = await db.from('staff_members').insert({ workspace_id: w.id, name: 'Ana', team_member_id: ana.memberId, active: true }).select('id').single());
  ({ data: fichaBeto } = await db.from('staff_members').insert({ workspace_id: w.id, name: 'Beto', active: true }).select('id').single());
  const { data: srv } = await db.from('services').insert({ workspace_id: w.id, name: 'Corte', slug: `corte-${randomBytes(3).toString('hex')}`, duration_minutes: 30, active: true }).select('id').single();
  const base = new Date(Date.now() + 3 * 86_400_000);
  base.setUTCHours(13, 0, 0, 0);
  const t = (n, ficha, nombre, status = 'confirmed') => ({ workspace_id: w.id, service_id: srv.id, staff_member_id: ficha, contact_name_snapshot: nombre, contact_phone_snapshot: '+5492494000000', start_at: new Date(base.getTime() + n * 3_600_000).toISOString(), end_at: new Date(base.getTime() + n * 3_600_000 + 1_800_000).toISOString(), status, source: 'web', token: randomBytes(12).toString('hex') });
  const { data } = await db.from('appointments').insert([t(0, fichaAna.id, 'De Ana', 'pending_confirmation'), t(1, fichaBeto.id, 'De Beto', 'pending_confirmation'), t(2, null, 'Sin asignar', 'pending_confirmation')]).select('id, contact_name_snapshot');
  for (const x of data) turnos[x.contact_name_snapshot] = x.id;
});

after(async () => {
  await cleanup();
  await stopApi();
});

describe('"solo lo suyo" en turnos', () => {
  it('Hoy: "por confirmar" no trae los de otro profesional', async () => {
    const r = await call('GET', '/api/hoy', { as: ana });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const nombres = (r.body.turnos?.por_confirmar_proximos ?? r.body.por_confirmar_proximos ?? []).map((x) => x.contact ?? x.contact_name_snapshot ?? x.nombre);
    assert.ok(!JSON.stringify(r.body).includes('De Beto'), JSON.stringify(nombres));
    const rec = await call('GET', '/api/hoy', { as: recepcion });
    assert.ok(JSON.stringify(rec.body).includes('De Beto'), 'quien no atiende los ve todos');
  });

  it('"Entró recién" no trae los de otro profesional (ni en la cuenta)', async () => {
    const r = await call('GET', '/api/turnos/nuevos', { as: ana });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.ok(!JSON.stringify(r.body).includes('De Beto'));
    assert.equal(r.body.total, 2, 'el suyo y el sin asignar');
    const rec = await call('GET', '/api/turnos/nuevos', { as: recepcion });
    assert.equal(rec.body.total, 3);
  });

  it('la campana no muestra los avisos de turnos de otro profesional', async () => {
    await avisar({ workspaceId: w.id, tipo: 'turno', titulo: 'Turno nuevo: Cliente Nuevo De Beto', cuerpo: 'Corte', link: '/crm/turnos', ficha: fichaBeto.id });
    await avisar({ workspaceId: w.id, tipo: 'turno_cambio', titulo: 'Cliente Cambio De Beto canceló su turno', cuerpo: 'Corte', link: '/crm/turnos', ficha: fichaBeto.id });
    await avisar({ workspaceId: w.id, tipo: 'turno', titulo: 'Turno nuevo: Cliente De Ana', cuerpo: 'Corte', link: '/crm/turnos', ficha: fichaAna.id });
    const r = await call('GET', '/api/notificaciones', { as: ana });
    const titulos = r.body.avisos.map((a) => a.titulo);
    assert.ok(titulos.includes('Turno nuevo: Cliente De Ana'));
    assert.ok(!titulos.some((t) => t.includes('De Beto')), JSON.stringify(titulos));
    const rec = await call('GET', '/api/notificaciones', { as: recepcion });
    assert.ok(rec.body.avisos.some((a) => a.titulo.includes('Nuevo De Beto')), 'quien no atiende, sí');
    const novedades = await call('GET', '/api/turnos/nuevos', { as: ana });
    assert.ok(!JSON.stringify(novedades.body.cambios).includes('De Beto'), 'ni en las novedades de Hoy');
  });

  it('al celular tampoco', () => {
    const config = { equipo: { vendedor_ve: 'lo_suyo' } };
    const evento = { tipo: 'turno', ficha: fichaBeto.id };
    assert.equal(puedeVerAviso({ id: ana.memberId, role: 'operador', ficha: fichaAna.id }, config, evento), false);
    assert.equal(puedeVerAviso({ id: recepcion.memberId, role: 'operador', ficha: null }, config, evento), true);
    assert.equal(puedeVerAviso({ id: ana.memberId, role: 'operador', ficha: fichaAna.id }, {}, evento), true, 'si la empresa ve todo, le llega');
  });

  it('el calendario con la ficha en pausa sigue trayendo solo lo suyo', async () => {
    await db.from('staff_members').update({ active: false }).eq('id', fichaAna.id);
    try {
      const tok = randomBytes(18).toString('hex');
      await db.from('team_members').update({ calendario_token: tok }).eq('id', ana.memberId);
      const r = await call('GET', `/api/public/calendario/${tok}.ics`);
      assert.equal(r.status, 200);
      const ics = typeof r.body === 'string' ? r.body : JSON.stringify(r.body);
      assert.ok(!ics.includes('De Beto'));
    } finally {
      await db.from('staff_members').update({ active: true }).eq('id', fichaAna.id);
    }
  });
});

describe('Hoy y el Pipo de la mañana con las secciones del rol', () => {
  it('sin la sección de Pedidos (Proyectos), Hoy no trae pedidos', () => {
    const h = { numeros: {}, pedidos: { para_confirmar: [{ cliente: 'Cliente Del Pedido', total: 12345 }], vendido_hoy: 12345 } };
    assert.equal(recortarHoy(h, { proyectos: 'no' }).pedidos, undefined);
    assert.ok(recortarHoy(h, { proyectos: 'editar' }).pedidos);
  });

  it('el Pipo de la mañana no cuenta las charlas a un rol sin Chats', async () => {
    const v = await createWorkspace({ name: 'Pipo sin chats', members: [{ role: 'owner' }, { role: 'vendedor', name: 'Vale' }], extra: { plantillas: ['ventas'] } });
    const [dueña, vale] = v.users;
    const { data: c } = await db.from('contacts').insert({ workspace_id: v.id, name: 'Cliente De La Charla' }).select('id').single();
    await db.from('conversaciones').insert({ workspace_id: v.id, canal: 'whatsapp', cuenta: 'prueba', contacto_ref: '+5492494009988', contact_id: c.id, estado: 'abierta', ultimo_mensaje_direccion: 'inbound', ultimo_entrante_at: new Date().toISOString(), ultimo_mensaje_at: new Date().toISOString() });
    const roles = await call('PUT', '/api/roles/vendedor', { as: dueña, body: { secciones: { charlas: 'no' } } });
    assert.ok(roles.status < 300, JSON.stringify(roles.body));
    const r = await call('GET', '/api/hoy/pipo', { as: vale });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.ok(!String(r.body.texto ?? '').includes('Cliente De La Charla'), r.body.texto);
    assert.ok(!/esperan? tu respuesta/.test(String(r.body.texto ?? '')), r.body.texto);
    // Verificación final: "Oportunidades para recuperar" tampoco agrupa por charlas que esperan
    await db.from('leads').insert({ workspace_id: v.id, title: 'Oportunidad de la charla', stage: 'nuevo', contact_id: c.id });
    const rec = await call('GET', '/api/hoy/recuperar', { as: vale });
    assert.equal(rec.status, 200, JSON.stringify(rec.body));
    assert.equal(rec.body.grupos.find((g) => g.id === 'esperan')?.cantidad, 0);
    const deLaDuena = await call('GET', '/api/hoy/recuperar', { as: dueña });
    assert.equal(deLaDuena.body.grupos.find((g) => g.id === 'esperan')?.cantidad, 1, 'quien ve Chats, sí');
  });
});
