// Recordatorio de turnos: sale por WhatsApp (texto en 24 h o plantilla aprobada) o por mail, una sola
// vez, a las horas que eligió la empresa, y se puede apagar.
process.env.EMAIL_MODE = 'simulado';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';
import { cuentaZernio } from './zernio-sim.mjs';
import { mandarRecordatorio, recordarTurnos } from '../src/services/recordatorio-turnos.js';
const zernio = await import('../src/lib/zernio.js');
const trabajos = await import('../src/services/trabajos.js').catch(() => ({}));

const HORA = 3_600_000;
let conWa;
let sinWa;
let apagado;

async function turno(ws, horas, contacto) {
  const { data: c } = await db.from('contacts').insert({ workspace_id: ws.id, name: contacto.name, phone: contacto.phone, email: contacto.email ?? null, source: 'otro' }).select('id').single();
  const ini = new Date(Date.now() + horas * HORA);
  const { data, error } = await db
    .from('appointments')
    .insert({ workspace_id: ws.id, contact_id: c.id, contact_name_snapshot: contacto.name, contact_phone_snapshot: contacto.phone, start_at: ini.toISOString(), end_at: new Date(ini.getTime() + HORA).toISOString(), status: 'confirmed', source: 'web', token: `tok${Math.random().toString(36).slice(2, 14)}` })
    .select('id')
    .single();
  if (error) throw error;
  return data.id;
}
const recordado = async (id) => (await db.from('appointments').select('recordado_at').eq('id', id).single()).data.recordado_at;

before(async () => {
  conWa = await createWorkspace({ name: 'Con WhatsApp', extra: { plantillas: ['turnos'] } });
  await cuentaZernio(conWa.id);
  sinWa = await createWorkspace({ name: 'Sin WhatsApp', extra: { plantillas: ['turnos'], config: { turnos: { recordatorio: { activo: true, horas: 48 } } } } });
  apagado = await createWorkspace({ name: 'Apagado', extra: { plantillas: ['turnos'], config: { turnos: { recordatorio: { activo: false, horas: 24 } } } } });
});

after(async () => {
  await db.from('appointments').delete().in('workspace_id', [conWa.id, sinWa.id, apagado.id]);
  await db.from('integrations').delete().in('workspace_id', [conWa.id, sinWa.id, apagado.id]);
  await db.from('trabajos').delete().like('clave', 'recordatorio:%').in('workspace_id', [conWa.id, sinWa.id, apagado.id]);
  await cleanup();
  await stopApi();
});

describe('recordatorio de turnos', () => {
  it('por WhatsApp, 24 h antes, una sola vez y queda en la charla', async () => {
    const pronto = await turno(conWa, 20, { name: 'Ana Gómez', phone: '+5492494000001' });
    const lejos = await turno(conWa, 30, { name: 'Bea Paz', phone: '+5492494000002' });
    await recordarTurnos();
    assert.ok(await recordado(pronto), 'el de mañana se recuerda');
    assert.equal(await recordado(lejos), null, 'el de pasado mañana todavía no');
    const { data: msgs } = await db.from('mensajes').select('type, body, contact_phone').eq('workspace_id', conWa.id);
    assert.equal(msgs.length, 1);
    assert.equal(msgs[0].type, 'template');
    assert.match(msgs[0].body, /^Hola Ana, te recordamos tu turno/);
    assert.match(msgs[0].body, /\/turno\/tok/);
    await recordarTurnos();
    const { count } = await db.from('mensajes').select('id', { count: 'exact', head: true }).eq('workspace_id', conWa.id);
    assert.equal(count, 1, 'no se repite');
  });

  it('sin WhatsApp va por mail (su casilla), con las horas que eligió la empresa', async () => {
    await db.from('integrations').insert({ workspace_id: sinWa.id, module_key: 'appointments', provider: 'email-imap', api_key: 'clave', config: { user: 'turnos@sinwa.test', imap_host: 'imap.sinwa.test', imap_port: 993, smtp_host: 'smtp.sinwa.test', smtp_port: 465 } });
    const id = await turno(sinWa, 40, { name: 'Caro Ruiz', phone: '+5492494000003', email: 'caro@example.com' });
    await recordarTurnos();
    assert.ok(await recordado(id));
  });

  it('sin mail propio no sale por la casilla de Halyon (SA-08)', async () => {
    const t = { id: 'x', start_at: new Date(Date.now() + 5 * HORA).toISOString(), token: 'tokx', contact: { name: 'Eva', email: 'eva@example.com' }, service: { name: 'Corte' } };
    const w = { id: conWa.id, name: 'Sin casilla', sin_whatsapp: true }; // sin WhatsApp y sin casilla propia
    assert.equal(await mandarRecordatorio(t, w), null);
  });

  it('con mail propio sale por su casilla (SA-08)', async () => {
    await db.from('integrations').insert({ workspace_id: apagado.id, module_key: 'appointments', provider: 'email-imap', api_key: 'clave', config: { user: 'turnos@negocio.test', imap_host: 'imap.negocio.test', imap_port: 993, smtp_host: 'smtp.negocio.test', smtp_port: 465 } });
    const t = { id: 'y', start_at: new Date(Date.now() + 5 * HORA).toISOString(), token: 'toky', contact: { name: 'Flor', email: 'flor@example.com' }, service: { name: 'Corte' } };
    const w = { id: apagado.id, name: 'Apagado', sin_whatsapp: true };
    assert.equal(await mandarRecordatorio(t, w), 'mail');
  });

  it('si WhatsApp falla, se reintenta más tarde y sale una sola vez (SA-09)', async () => {
    const id = await turno(conWa, 10, { name: 'Gina Luz', phone: '+5492494000011' });
    zernio._fallarEnviosZernio(1);
    await recordarTurnos();
    assert.equal(await recordado(id), null, 'no se marca como recordado si no salió');
    const { data: t } = await db.from('trabajos').select('id, estado, ultimo_error').like('clave', `recordatorio:${id}:%`).maybeSingle();
    assert.equal(t?.estado, 'pendiente');
    await db.from('trabajos').update({ proximo_at: new Date().toISOString() }).eq('id', t.id);
    await trabajos.procesarTrabajos();
    assert.ok(await recordado(id));
    const { count } = await db.from('mensajes').select('id', { count: 'exact', head: true }).eq('workspace_id', conWa.id).eq('contact_phone', '+5492494000011');
    assert.equal(count, 1, 'una sola vez');
  });

  it('sin canal para recordar queda a la vista en el turno (SA-09)', async () => {
    const sinNada = await createWorkspace({ name: 'Sin canal', extra: { plantillas: ['turnos'], config: { turnos: { recordatorio: { activo: true, horas: 24 } } } } });
    const id = await turno(sinNada, 5, { name: 'Hugo Paz', phone: '+5492494000012', email: 'hugo@example.com' });
    await recordarTurnos();
    const { data } = await db.from('appointments').select('recordado_at, recordatorio_estado').eq('id', id).single();
    assert.equal(data.recordado_at, null);
    assert.equal(data.recordatorio_estado, 'sin_canal');
    await db.from('appointments').delete().eq('workspace_id', sinNada.id);
  });

  it('un turno que se movió no recibe el recordatorio viejo (SA-09)', async () => {
    const id = await turno(conWa, 12, { name: 'Iris Sol', phone: '+5492494000013' });
    trabajos._pausar(true);
    await recordarTurnos();
    const nueva = new Date(Date.now() + 40 * HORA);
    await db.from('appointments').update({ start_at: nueva.toISOString(), end_at: new Date(nueva.getTime() + HORA).toISOString(), recordado_at: null }).eq('id', id);
    trabajos._pausar(false);
    await trabajos.procesarTrabajos();
    const { count } = await db.from('mensajes').select('id', { count: 'exact', head: true }).eq('workspace_id', conWa.id).eq('contact_phone', '+5492494000013');
    assert.equal(count, 0, 'no le llegó el del horario viejo');
    assert.equal(await recordado(id), null);
  });

  it('apagado no se manda', async () => {
    const id = await turno(apagado, 5, { name: 'Dani Sol', phone: '+5492494000004' });
    await recordarTurnos();
    assert.equal(await recordado(id), null);
  });

  it('se configura desde Turnos (solo horas permitidas)', async () => {
    const dueña = conWa.users[0];
    const r = await call('PUT', '/api/turnos/config', { as: dueña, body: { recordatorio: { activo: true, horas: 4 } } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(r.body.config.recordatorio, { activo: true, horas: 4 });
    assert.equal(r.body.whatsapp, true);
    const malo = await call('PUT', '/api/turnos/config', { as: dueña, body: { recordatorio: { activo: true, horas: 7 } } });
    assert.equal(malo.status, 400);
  });
});
