// Bloque 6 de la etapa 4 · "Sincronizar con Google Calendar" (A9.2), con el
// Google simulado (GOOGLE_MODE=simulado del .env de desarrollo): las reuniones
// que quedaron solo en el CRM se suben al calendario; una segunda vez no sube
// nada; y solo quien puede cambiar la agenda puede sincronizar.
process.env.GOOGLE_MODE = 'simulado';

import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

let ws;
let dueña;
let lector;

before(async () => {
  ws = await createWorkspace({ name: 'Sincronizar', members: [{ role: 'owner' }, { role: 'viewer' }] });
  [dueña, lector] = ws.users;
  const inicio = new Date(Date.now() + 2 * 86_400_000);
  const fin = new Date(inicio.getTime() + 30 * 60_000);
  const pasada = new Date(Date.now() - 2 * 86_400_000);
  const { error } = await db.from('reuniones').insert([
    { workspace_id: ws.id, titulo: 'Quedó solo en el CRM', inicio: inicio.toISOString(), fin: fin.toISOString(), google_event_id: null, estado: 'agendada' },
    { workspace_id: ws.id, titulo: 'Ya está en Google', inicio: inicio.toISOString(), fin: fin.toISOString(), google_event_id: 'sim-ya', estado: 'agendada' },
    { workspace_id: ws.id, titulo: 'Ya pasó', inicio: pasada.toISOString(), fin: new Date(pasada.getTime() + 1_800_000).toISOString(), google_event_id: null, estado: 'agendada' },
    { workspace_id: ws.id, titulo: 'Cancelada', inicio: inicio.toISOString(), fin: fin.toISOString(), google_event_id: null, estado: 'cancelada' },
  ]);
  if (error) throw error;
});

after(async () => {
  await db.from('reuniones').delete().eq('workspace_id', ws.id);
  await cleanup();
  await stopApi();
});

describe('Sincronizar con Google Calendar (A9.2)', () => {
  it('sube a Google las reuniones que vienen y quedaron solo en el CRM', async () => {
    const r = await call('POST', '/api/reuniones/sincronizar', { as: dueña, body: {} });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.revisadas, 2, 'solo las agendadas que no pasaron');
    assert.equal(r.body.subidas, 1);
    const { data } = await db.from('reuniones').select('titulo, google_event_id, meet_url').eq('workspace_id', ws.id).eq('titulo', 'Quedó solo en el CRM').single();
    assert.match(data.google_event_id, /^sim-/);
    assert.ok(data.meet_url, 'con su link de Meet');
    const { data: pasada } = await db.from('reuniones').select('google_event_id').eq('workspace_id', ws.id).eq('titulo', 'Ya pasó').single();
    assert.equal(pasada.google_event_id, null, 'lo que ya pasó no se sube');
  });

  it('una segunda vez no repite nada', async () => {
    const r = await call('POST', '/api/reuniones/sincronizar', { as: dueña, body: {} });
    assert.equal(r.status, 200);
    assert.equal(r.body.subidas, 0);
  });

  it('solo quien puede cambiar la agenda sincroniza', async () => {
    const r = await call('POST', '/api/reuniones/sincronizar', { as: lector, body: {} });
    assert.equal(r.status, 403);
  });
});
