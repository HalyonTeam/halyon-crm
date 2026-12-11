// CV-13 · lo que el cliente cancela o mueve va en Hoy ("Novedades de turnos")
// además de la campana, y verlo en un lado lo deja visto en el otro.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { call, cleanup, createWorkspace, db, startApi, stopApi } from './helpers.mjs';

let pelu;
let dueña;
let token;
before(async () => {
  pelu = await createWorkspace({ name: 'Pelu CV13', members: [{ role: 'owner', name: 'Dueña' }], extra: { plantillas: ['turnos'], sales_enabled: false, appointments_enabled: true, primary_module: 'appointments' } });
  dueña = pelu.users[0];
  const { data: s } = await db.from('services').insert({ workspace_id: pelu.id, name: 'Corte', slug: 'corte', duration_minutes: 30, price: 8000, currency: 'ARS', active: true }).select('id').single();
  token = randomBytes(12).toString('base64url');
  const ini = new Date(Date.now() + 3 * 86_400_000);
  const { error } = await db.from('appointments').insert({ workspace_id: pelu.id, service_id: s.id, contact_name_snapshot: 'Clienta Cancela', start_at: ini.toISOString(), end_at: new Date(ini.getTime() + 1_800_000).toISOString(), status: 'confirmed', source: 'web', token, visto_at: new Date().toISOString() });
  assert.equal(error, null, JSON.stringify(error));
});
after(async () => {
  await db.from('notificaciones').delete().eq('workspace_id', pelu.id);
  await db.from('appointments').delete().eq('workspace_id', pelu.id);
  await db.from('services').delete().eq('workspace_id', pelu.id);
  await cleanup();
  await stopApi();
});

describe('CV-13 · Novedades de turnos en Hoy', () => {
  it('la cancelación del cliente aparece en Hoy y, vista ahí, queda leída en la campana', async () => {
    const base = await startApi();
    const c = await fetch(`${base}/api/public/turno/${token}/cancelar`, { method: 'POST' });
    assert.equal(c.status, 200);
    const n = await call('GET', '/api/turnos/nuevos', { as: dueña });
    assert.equal(n.status, 200, JSON.stringify(n.body));
    const cambio = n.body.cambios.find((x) => /Clienta Cancela canceló su turno/.test(x.titulo));
    assert.ok(cambio, JSON.stringify(n.body.cambios));
    assert.match(cambio.link, /&turno=/);
    // Verlo en Hoy
    const v = await call('POST', '/api/turnos/nuevos/visto', { as: dueña, body: { cambios: [cambio.id], solo_cambios: true } });
    assert.equal(v.status, 200, JSON.stringify(v.body));
    assert.equal((await call('GET', '/api/turnos/nuevos', { as: dueña })).body.cambios.length, 0);
    const campana = await call('GET', '/api/notificaciones', { as: dueña });
    const enCampana = (campana.body.avisos ?? campana.body.notificaciones ?? campana.body.items ?? []).find((x) => x.id === cambio.id);
    assert.ok(enCampana, 'sigue en la campana');
    assert.ok(enCampana.leida || enCampana.leida_at, `en la campana queda leído: ${JSON.stringify(enCampana)}`);
  });
});
