// Embudo: validación de oportunidades, etapas de la empresa, motivo de
// descarte, historial y aislamiento entre empresas.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

let ws;
let otra;
let dueña;
let lector;
let contactoAjeno;

before(async () => {
  ws = await createWorkspace({ name: 'Embudo', members: [{ role: 'owner', name: 'Ana' }, { role: 'viewer', name: 'Lector' }] });
  [dueña, lector] = ws.users;
  otra = await createWorkspace({ name: 'Otra embudo', members: [{ role: 'owner' }] });
  const { data } = await db.from('contacts').insert({ workspace_id: otra.id, name: 'Ajeno' }).select('id').single();
  contactoAjeno = data.id;
});

after(async () => {
  await cleanup();
  await stopApi();
});

describe('oportunidades', () => {
  let id;

  it('crea con la primera etapa, crea el contacto y ignora campos que no son suyos', async () => {
    const r = await call('POST', '/api/leads', {
      as: dueña,
      body: { title: 'Web para la panadería', contacto: { name: 'Lorena', phone: '249 400-1234' }, workspace_id: otra.id, cerrada_at: '2020-01-01T00:00:00Z' },
    });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    id = r.body.lead.id;
    assert.equal(r.body.lead.stage, 'nuevo');
    assert.equal(r.body.lead.cerrada_at, null);
    assert.equal(r.body.lead.contact.phone, '+5492494001234');
    const { data } = await db.from('leads').select('workspace_id').eq('id', id).single();
    assert.equal(data.workspace_id, ws.id);
  });

  it('rechaza etapas que no existen y datos con formato inválido', async () => {
    assert.equal((await call('PATCH', `/api/leads/${id}`, { as: dueña, body: { stage: 'inventada' } })).status, 400);
    assert.equal((await call('PATCH', `/api/leads/${id}`, { as: dueña, body: { semaforo: 'violeta' } })).status, 400);
    assert.equal((await call('PATCH', `/api/leads/${id}`, { as: dueña, body: { monto: -5 } })).status, 400);
  });

  it('permite dejar el próximo paso y su fecha desde el alta, y los conserva al volver a abrir', async () => {
    const cuando = new Date(Date.now() + 86400000).toISOString();
    const r = await call('POST', '/api/leads', {
      as: dueña,
      body: { title: 'Presupuesto de tienda', proxima_accion: 'Enviar el presupuesto', proxima_accion_at: cuando, monto: 125000, moneda: 'ARS' },
    });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const ficha = await call('GET', `/api/leads/${r.body.lead.id}`, { as: dueña });
    assert.equal(ficha.body.lead.proxima_accion, 'Enviar el presupuesto');
    assert.equal(new Date(ficha.body.lead.proxima_accion_at).getTime(), new Date(cuando).getTime());
    assert.equal(Number(ficha.body.lead.monto), 125000);
  });

  it('no deja colgar un contacto de otra empresa', async () => {
    const r = await call('PATCH', `/api/leads/${id}`, { as: dueña, body: { contact_id: contactoAjeno } });
    assert.equal(r.status, 404);
  });

  it('descartar pide un motivo, y queda en el historial', async () => {
    const sin = await call('PATCH', `/api/leads/${id}`, { as: dueña, body: { stage: 'descartado' } });
    assert.equal(sin.status, 400);
    assert.match(sin.body.error, /por qué/);
    const con = await call('PATCH', `/api/leads/${id}`, { as: dueña, body: { stage: 'descartado', motivo_descarte: 'Ya tiene web' } });
    assert.equal(con.status, 200);
    assert.ok(con.body.lead.cerrada_at);
    const { data } = await db.from('actividad').select('tipo, detalle').eq('lead_id', id).eq('tipo', 'etapa');
    assert.equal(data.at(-1).detalle.motivo, 'Ya tiene web');
  });

  it('reabrir limpia el cierre y el motivo', async () => {
    const r = await call('PATCH', `/api/leads/${id}`, { as: dueña, body: { stage: 'contactado' } });
    assert.equal(r.body.lead.cerrada_at, null);
    assert.equal(r.body.lead.motivo_descarte, null);
  });

  it('registra el próximo paso en el historial', async () => {
    await call('PATCH', `/api/leads/${id}`, { as: dueña, body: { proxima_accion: 'Mandarle ejemplos', proxima_accion_at: new Date().toISOString() } });
    const { data } = await db.from('actividad').select('detalle').eq('lead_id', id).eq('tipo', 'proximo_paso');
    assert.equal(data[0].detalle.a, 'Mandarle ejemplos');
  });

  it('la ficha trae el historial; otra empresa no la ve', async () => {
    const r = await call('GET', `/api/leads/${id}`, { as: dueña });
    assert.equal(r.status, 200);
    assert.ok(r.body.actividad.length >= 3);
    assert.equal((await call('GET', `/api/leads/${id}`, { as: otra.users[0] })).status, 404);
    assert.equal((await call('PATCH', `/api/leads/${id}`, { as: otra.users[0], body: { title: 'x' } })).status, 404);
    assert.equal((await call('DELETE', `/api/leads/${id}`, { as: otra.users[0] })).status, 404);
  });

  it('solo lectura puede ver pero no cambiar', async () => {
    assert.equal((await call('GET', '/api/leads', { as: lector })).status, 200);
    assert.equal((await call('PATCH', `/api/leads/${id}`, { as: lector, body: { title: 'x' } })).status, 403);
    assert.equal((await call('POST', '/api/leads', { as: lector, body: { title: 'x' } })).status, 403);
  });

  it('las etapas salen de la configuración de la empresa', async () => {
    const r = await call('GET', '/api/embudo/etapas', { as: dueña });
    assert.equal(r.body.etapas[0].id, 'nuevo');
    await db
      .from('workspaces')
      .update({ config: { embudo: { etapas: [{ id: 'consulta', nombre: 'Consulta', tipo: 'abierta' }, { id: 'vendida', nombre: 'Vendida', tipo: 'ganada' }] } } })
      .eq('id', ws.id);
    const r2 = await call('POST', '/api/leads', { as: dueña, body: { title: 'Depto en el centro' } });
    assert.equal(r2.body.lead.stage, 'consulta');
    assert.equal((await call('PATCH', `/api/leads/${r2.body.lead.id}`, { as: dueña, body: { stage: 'propuesta' } })).status, 400);
    const r3 = await call('PATCH', `/api/leads/${r2.body.lead.id}`, { as: dueña, body: { stage: 'vendida' } });
    assert.ok(r3.body.lead.cerrada_at);
  });
});

describe('reportes', () => {
  it('cuenta hasta qué etapa llegan y los motivos; solo para dueños', async () => {
    const otraEmpresa = await createWorkspace({ name: 'Reportes', members: [{ role: 'owner' }, { role: 'vendedor' }] });
    const [dueño, vendedor] = otraEmpresa.users;
    const a = (await call('POST', '/api/leads', { as: dueño, body: { title: 'A' } })).body.lead.id;
    const b = (await call('POST', '/api/leads', { as: dueño, body: { title: 'B' } })).body.lead.id;
    await call('PATCH', `/api/leads/${a}`, { as: dueño, body: { stage: 'interesado' } });
    await call('PATCH', `/api/leads/${a}`, { as: dueño, body: { stage: 'ganado', monto: 1000 } });
    await call('PATCH', `/api/leads/${b}`, { as: dueño, body: { stage: 'descartado', motivo_descarte: 'Le pareció caro' } });

    assert.equal((await call('GET', '/api/reportes', { as: vendedor })).status, 403);
    const r = await call('GET', '/api/reportes?periodo=7d', { as: dueño });
    assert.equal(r.status, 200);
    const cant = Object.fromEntries(r.body.embudo.map((e) => [e.id, e.cantidad]));
    assert.equal(cant.nuevo, 2);
    assert.equal(cant.interesado, 1);
    assert.equal(cant.ganado, 1);
    assert.equal(r.body.resumen.ganadas, 1);
    assert.equal(r.body.resumen.tasa_cierre, 50);
    assert.equal(r.body.resumen.monto_ganado.ARS, 1000);
    assert.deepEqual(r.body.motivos, [{ nombre: 'Le pareció caro', cantidad: 1 }]);
  });
});
