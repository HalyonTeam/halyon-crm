// Bloque 18 A · ON3 y AU-81: los mails automáticos salen con su plantilla (y
// por el proveedor elegido). Un WhatsApp desconectado llega como aviso
// importante, el fin de la prueba con la suya, y la invitación al equipo con
// el nombre de la empresa y el rol. Todo en modo simulado: no sale nada.
import { randomBytes } from 'node:crypto';
process.env.SUPER_ADMIN_UID = `test-super-${randomBytes(4).toString('hex')}`;
process.env.EMAIL_MODE = 'simulado';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

const { _mailsSimulados } = await import('../src/lib/email.js');
const { avisar, mailDelAviso } = await import('../src/services/notificaciones.js');
const { vencerPrueba } = await import('../src/services/prueba.js');
const { MARCA } = await import('../src/config.js');

let w;
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
const mailsA = (email) => _mailsSimulados.filter((m) => m.to === email);

before(async () => {
  w = await createWorkspace({ name: 'Mails', members: [{ role: 'owner' }] });
});

after(async () => {
  for (const t of ['notificaciones', 'avisos_enviados']) await db.from(t).delete().eq('workspace_id', w.id);
  await cleanup();
  await stopApi();
});

describe('mails del sistema con plantilla (Bloque 18 A)', () => {
  it('qué plantilla lleva cada aviso', () => {
    assert.equal(mailDelAviso({ tipo: 'whatsapp', titulo: 'x' }).id, 'aviso');
    assert.equal(mailDelAviso({ tipo: 'whatsapp', titulo: 'x' }).datos.importante, true);
    assert.equal(mailDelAviso({ tipo: 'turno', titulo: 'x' }).datos.importante, false);
    assert.equal(mailDelAviso({ tipo: 'plan', titulo: 'x' }).id, 'aviso_plan');
    assert.equal(mailDelAviso({ tipo: 'ia_cupo_80', titulo: 'x' }).id, 'aviso_plan');
    assert.equal(mailDelAviso({ tipo: 'plan', titulo: 'x', plantillaMail: 'fin_prueba', datosMail: { plan: 'Negocio' } }).id, 'fin_prueba');
    assert.match(mailDelAviso({ tipo: 'turno', titulo: 'x', link: '/crm/turnos' }).datos.link, /\/crm\/turnos$/);
  });

  it('un WhatsApp desconectado le llega a la dueña como aviso importante, con el link a Canales', async () => {
    const duena = w.users[0].email;
    await avisar({ workspaceId: w.id, tipo: 'whatsapp', titulo: 'Recepción se desconectó', cuerpo: 'Ya no entran ni salen mensajes por ahí.', link: '/crm/ajustes?seccion=canales', mail: true });
    await esperar(300);
    const m = mailsA(duena).at(-1);
    assert.ok(m, 'le llegó');
    assert.equal(m.plantilla, 'aviso');
    assert.match(m.subject, /^Importante: Recepción se desconectó/);
    assert.match(m.text, /seccion=canales/);
    assert.ok(m.text.includes(MARCA.soporte));
  });

  it('la invitación al equipo dice la empresa y el rol', async () => {
    const email = `nuevo-${randomBytes(3).toString('hex')}@test.halyon`;
    const r = await call('POST', '/api/team/invite', { as: w.users[0], body: { name: 'Martín', email, role: 'vendedor' } });
    assert.ok([200, 201].includes(r.status), JSON.stringify(r.body));
    await esperar(300);
    const m = mailsA(email).at(-1);
    assert.ok(m, 'le llegó la invitación');
    assert.equal(m.plantilla, 'invitacion_equipo');
    assert.match(m.subject, /Mails test-/);
    assert.match(m.text, /rol de ventas/);
    assert.match(m.text, /\/login/);
  });

  it('el fin de la prueba sale con su plantilla', async () => {
    const duena = w.users[0].email;
    const { data } = await db.from('workspaces').select('id, config').eq('id', w.id).single();
    await vencerPrueba({ ...data, config: { ...(data.config ?? {}), plan: { nombre: 'Negocio' }, prueba: { hasta: new Date().toISOString() } } });
    await esperar(300);
    const m = mailsA(duena).find((x) => x.plantilla === 'fin_prueba');
    assert.ok(m, 'llegó el de fin de la prueba');
    assert.match(m.subject, /Tu prueba de Negocio terminó/);
    assert.match(m.text, /Todo lo que cargaste sigue ahí/);
  });
});
