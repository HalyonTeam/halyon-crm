// CV-160 · los mails programados: el resumen del día y el de la semana salen a
// la hora que eligió cada persona, una sola vez, con lo que esa persona ve.
process.env.EMAIL_MODE = 'simulado';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

const { _mailsSimulados } = await import('../src/lib/email.js');
const { ahoraAR, revisarResumenes, tocaDiario, tocaSemanal } = await import('../src/services/resumenes.js');

let w;

before(async () => {
  w = await createWorkspace({ name: 'Resúmenes CV160', members: [{ role: 'owner' }, { role: 'vendedor' }] });
  await db.from('tasks').insert({ workspace_id: w.id, title: 'Llamar a Martín', status: 'pendiente', due_date: new Date(Date.now() - 86_400_000).toISOString(), assigned_to: w.users[0].memberId });
});

after(async () => {
  await cleanup();
  await stopApi();
});

describe('CV-160 · preferencias', () => {
  it('arrancan apagados (las novedades, prendidas) y cada persona prende los suyos', async () => {
    const antes = await call('GET', '/api/yo/avisos', { as: w.users[0] });
    assert.equal(antes.status, 200, JSON.stringify(antes.body));
    assert.equal(antes.body.preferencias.mail_diario.activo, false);
    assert.equal(antes.body.preferencias.novedades, true);
    const r = await call('PUT', '/api/yo/avisos', { as: w.users[0], body: { mail_diario: { activo: true, hora: '00:00' }, novedades: false } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.preferencias.mail_diario.activo, true);
    assert.equal(r.body.preferencias.novedades, false);
    assert.equal((await call('PUT', '/api/yo/avisos', { as: w.users[0], body: { mail_semanal: { activo: true, dia: 9 } } })).status, 400);
  });
});

describe('CV-160 · el resumen del día', () => {
  it('sale una sola vez, con lo vencido, y no a quien no lo prendió', async () => {
    await revisarResumenes();
    const mios = _mailsSimulados.filter((m) => m.plantilla === 'resumen_diario' && m.to === w.users[0].email);
    assert.equal(mios.length, 1);
    assert.match(mios[0].text, /Llamar a Martín/);
    assert.ok(!_mailsSimulados.some((m) => m.plantilla === 'resumen_diario' && m.to === w.users[1].email));
    await revisarResumenes();
    assert.equal(_mailsSimulados.filter((m) => m.plantilla === 'resumen_diario' && m.to === w.users[0].email).length, 1, 'no se repite');
  });

  it('cuándo toca cada uno', () => {
    const ar = { dia: '2026-10-12', hora: '09:30', semana: 1 };
    assert.equal(tocaDiario({ activo: true, hora: '09:00' }, ar), true);
    assert.equal(tocaDiario({ activo: true, hora: '10:00' }, ar), false);
    assert.equal(tocaDiario({ activo: true, hora: '09:00', ultimo: '2026-10-12' }, ar), false);
    assert.equal(tocaSemanal({ activo: true, dia: 1, hora: '08:00' }, ar), true);
    assert.equal(tocaSemanal({ activo: true, dia: 5, hora: '08:00' }, ar), false);
    assert.equal(ahoraAR(new Date('2026-10-12T02:00:00Z')).dia, '2026-10-11');
  });
});
