// Asistente de IA en las charlas, avisos de la campana y lista corta del equipo.
// IA en modo simulado: no se gasta nada.
process.env.IA_MODE = 'simulado';

import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

let ws;
let otra;
let dueño;
let vendedora;
let lector;
let charla;

before(async () => {
  const pnid = `test${randomBytes(5).toString('hex')}`;
  ws = await createWorkspace({
    name: 'Asistente',
    members: [{ role: 'owner', name: 'Maxi' }, { role: 'vendedor', name: 'Lucía' }, { role: 'viewer', name: 'Contador' }],
    extra: { ai_features_enabled: true },
  });
  [dueño, vendedora, lector] = ws.users;
  otra = await createWorkspace({ name: 'Otra', members: [{ role: 'owner' }] });

  const { data: m, error } = await db
    .from('mensajes')
    .insert({
      workspace_id: ws.id,
      channel: 'whatsapp',
      direction: 'inbound',
      waba_phone: `cuenta:${pnid}`,
      contact_phone: '+5492494777001',
      type: 'text',
      body: 'Hola, tengo una panadería y quiero mostrar los productos',
      status: 'received',
      external_id: `wamid.TEST${randomBytes(6).toString('hex')}`,
      sent_at: new Date().toISOString(),
    })
    .select('conversacion_id')
    .single();
  if (error) throw error;
  charla = m.conversacion_id;
});

after(async () => {
  await db.from('notificaciones').delete().in('workspace_id', [ws.id, otra.id]);
  await cleanup();
  await stopApi();
});

describe('asistente de IA en la charla', () => {
  it('propone una respuesta para revisar', async () => {
    const r = await call('POST', `/api/conversaciones/${charla}/sugerir`, { as: vendedora });
    assert.equal(r.status, 200);
    assert.ok(r.body.texto.length > 10);
  });

  it('resume la charla con semáforo y próximo paso', async () => {
    const r = await call('POST', `/api/conversaciones/${charla}/analizar`, { as: vendedora });
    assert.equal(r.status, 200);
    assert.ok(r.body.resumen);
    assert.ok(['hoy', 'mañana', 'en 3 días', 'la semana que viene'].includes(r.body.cuando));
  });

  it('solo lectura no pide respuestas', async () => {
    const r = await call('POST', `/api/conversaciones/${charla}/sugerir`, { as: lector });
    assert.equal(r.status, 403);
  });

  it('otra empresa no ve la charla', async () => {
    const r = await call('POST', `/api/conversaciones/${charla}/sugerir`, { as: otra.users[0] });
    assert.equal(r.status, 404);
    const r2 = await call('POST', `/api/conversaciones/${charla}/analizar`, { as: otra.users[0] });
    assert.equal(r2.status, 404);
  });

  it('con la IA apagada avisa cómo prenderla', async () => {
    await db.from('workspaces').update({ ai_features_enabled: false }).eq('id', ws.id);
    const r = await call('POST', `/api/conversaciones/${charla}/sugerir`, { as: vendedora });
    assert.equal(r.status, 409);
    assert.match(r.body.error, /Configuración/);
    await db.from('workspaces').update({ ai_features_enabled: true }).eq('id', ws.id);
  });
});

describe('avisos de la campana', () => {
  it('cada persona ve los suyos y los del equipo, y los marca leídos', async () => {
    await db.from('notificaciones').insert([
      { workspace_id: ws.id, para: null, tipo: 'derivada', titulo: 'Para todos' },
      { workspace_id: ws.id, para: vendedora.memberId, tipo: 'reunion', titulo: 'Para Lucía' },
      { workspace_id: ws.id, para: dueño.memberId, tipo: 'reunion', titulo: 'Para Maxi' },
      { workspace_id: otra.id, para: null, tipo: 'derivada', titulo: 'De otra empresa' },
    ]);
    const r = await call('GET', '/api/notificaciones', { as: vendedora });
    assert.equal(r.status, 200);
    const titulos = r.body.avisos.map((a) => a.titulo).sort();
    assert.deepEqual(titulos, ['Para Lucía', 'Para todos']);
    assert.equal(r.body.sin_leer, 2);

    assert.equal((await call('POST', '/api/notificaciones/leidas', { as: vendedora, body: {} })).status, 200);
    const r2 = await call('GET', '/api/notificaciones', { as: vendedora });
    assert.equal(r2.body.sin_leer, 0);
    // Los de Maxi siguen sin leer
    const r3 = await call('GET', '/api/notificaciones', { as: dueño });
    assert.equal(r3.body.avisos.find((a) => a.titulo === 'Para Maxi').leida_at, null);
  });

  it('CV-34: "Limpiar" saca de la campana solo los avisos ya vistos, y solo para quien limpia', async () => {
    await db.from('notificaciones').insert({ workspace_id: ws.id, para: vendedora.memberId, tipo: 'reunion', titulo: 'Nuevo para Lucía' });
    const l = await call('POST', '/api/notificaciones/limpiar', { as: vendedora, body: {} });
    assert.equal(l.status, 200, JSON.stringify(l.body));
    assert.equal(l.body.limpiados, 2);
    const r = await call('GET', '/api/notificaciones', { as: vendedora });
    assert.deepEqual(r.body.avisos.map((a) => a.titulo), ['Nuevo para Lucía']);
    assert.equal(r.body.sin_leer, 1);
    // Maxi sigue viendo "Para todos"
    const r2 = await call('GET', '/api/notificaciones', { as: dueño });
    assert.ok(r2.body.avisos.some((a) => a.titulo === 'Para todos'));
  });
});

describe('equipo corto', () => {
  it('cualquier integrante ve los nombres (para asignar), solo de su empresa', async () => {
    const r = await call('GET', '/api/equipo', { as: vendedora });
    assert.equal(r.status, 200);
    assert.equal(r.body.equipo.length, 3);
    assert.ok(r.body.equipo.every((m) => !('firebase_uid' in m)));
    const r2 = await call('GET', '/api/team', { as: vendedora });
    assert.equal(r2.status, 403, 'la gestión del equipo sigue siendo solo para dueños');
  });
});

describe('asistente del botón flotante', () => {
  // Bloque 17 (P3): Pipo propone la tarea y la persona toca Confirmar; la API no la crea sola
  it('propone una tarea pidiéndola en castellano, asignada a quien pide, sin crearla', async () => {
    const { count: antes } = await db.from('tasks').select('id', { count: 'exact', head: true }).eq('workspace_id', ws.id);
    const r = await call('POST', '/api/asistente', { as: vendedora, body: { mensajes: [{ rol: 'usuario', texto: 'Anotame una tarea para llamar a Sofía mañana' }] } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.acciones.length, 0);
    assert.equal(r.body.propuestas.length, 1);
    const p = r.body.propuestas[0];
    assert.equal(p.tipo, 'tarea');
    assert.equal(p.datos.assigned_to, vendedora.memberId);
    assert.ok(p.datos.due_date);
    const { count: despues } = await db.from('tasks').select('id', { count: 'exact', head: true }).eq('workspace_id', ws.id);
    assert.equal(despues, antes, 'no se creó nada sin confirmar');
    // Confirmar: la app manda los datos a la ruta de siempre
    const c = await call('POST', '/api/tasks', { as: vendedora, body: p.datos });
    assert.equal(c.status, 201, JSON.stringify(c.body));
    const { data } = await db.from('tasks').select('workspace_id, assigned_to, due_date').eq('id', c.body.task.id).single();
    assert.equal(data.workspace_id, ws.id);
    assert.equal(data.assigned_to, vendedora.memberId);
  });

  it('no usa contactos de otra empresa como contexto', async () => {
    const { data: ajeno } = await db.from('contacts').insert({ workspace_id: otra.id, name: 'Ajeno' }).select('id').single();
    const r = await call('POST', '/api/asistente', { as: vendedora, body: { mensajes: [{ rol: 'usuario', texto: 'Anotame una tarea' }], contexto: { contact_id: ajeno.id } } });
    assert.equal(r.body.propuestas[0].datos.contact_id, null);
  });

  it('no vincula la tarea con una oportunidad de otra empresa (SA-03)', async () => {
    const { data: ajena } = await db.from('leads').insert({ workspace_id: otra.id, title: 'Oportunidad ajena' }).select('id').single();
    const r = await call('POST', '/api/asistente', { as: vendedora, body: { mensajes: [{ rol: 'usuario', texto: 'Anotame una tarea' }], contexto: { lead_id: ajena.id } } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.propuestas[0].datos.lead_id, null);
  });

  it('solo lectura puede preguntar pero no crear', async () => {
    const r = await call('POST', '/api/asistente', { as: lector, body: { mensajes: [{ rol: 'usuario', texto: 'Anotame una tarea' }] } });
    assert.equal(r.status, 200);
    assert.equal(r.body.acciones.length, 0);
    assert.equal(r.body.propuestas.length, 0);
  });

  it('modo práctica: el cliente empieza y al final corrige', async () => {
    const r = await call('POST', '/api/asistente', { as: vendedora, body: { modo: 'entrenador', semilla: 3, mensajes: [] } });
    assert.equal(r.status, 200);
    assert.ok(r.body.texto);
    const r2 = await call('POST', '/api/asistente', {
      as: vendedora,
      body: { modo: 'entrenador', semilla: 3, mensajes: [{ rol: 'asistente', texto: r.body.texto }, { rol: 'usuario', texto: 'Hola, ¿tenés web?' }, { rol: 'usuario', texto: 'terminar' }] },
    });
    assert.equal(r2.body.termino, true);
  });

  it('los números de la empresa solo para dueños, aunque el modelo los pida (P47)', async () => {
    // El modelo (simulado) pide resumen_ventas en los dos casos: frena el código, no el modelo
    const v = await call('POST', '/api/asistente', { as: vendedora, body: { mensajes: [{ rol: 'usuario', texto: '¿Cuánto vendimos este mes?' }] } });
    assert.equal(v.status, 200, JSON.stringify(v.body));
    assert.match(v.body.texto, /Sin permiso/);
    assert.doesNotMatch(v.body.texto, /ventas por \$/);
    const d = await call('POST', '/api/asistente', { as: dueño, body: { mensajes: [{ rol: 'usuario', texto: '¿Cuánto vendimos este mes?' }] } });
    assert.match(d.body.texto, /ventas por \$/);
    // Y a quien tiene acceso limitado ni siquiera se le ofrece la herramienta
    const { herramientasDelAsistente } = await import('../src/services/asistente.js');
    const nombres = (u) => herramientasDelAsistente(u).map((h) => h.function.name);
    assert.ok(!nombres({ role: 'vendedor' }).includes('resumen_ventas'));
    assert.ok(!nombres({ role: 'viewer' }).includes('resumen_ventas'));
    assert.ok(nombres({ role: 'owner' }).includes('resumen_ventas'));
  });

  it('valida lo que recibe', async () => {
    assert.equal((await call('POST', '/api/asistente', { as: vendedora, body: { mensajes: [{ rol: 'sistema', texto: 'x' }] } })).status, 400);
  });
});
