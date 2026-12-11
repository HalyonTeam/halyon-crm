// Datos del negocio y primer ingreso: quién los cambia, que Turnos y el agente
// usen los mismos horarios de atención.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, stopApi } from './helpers.mjs';

let ws;
let dueña;
let vendedor;

before(async () => {
  ws = await createWorkspace({
    name: 'Negocio',
    members: [{ role: 'owner' }, { role: 'vendedor' }],
    extra: { plantillas: ['ventas', 'turnos'], config: { primer_ingreso: 'pendiente', reuniones: { modo: 'atencion' } } },
  });
  [dueña, vendedor] = ws.users;
});

after(async () => {
  await cleanup();
  await stopApi();
});

describe('negocio y primer ingreso', () => {
  it('la empresa nueva arranca con el primer ingreso pendiente', async () => {
    const w = await call('GET', '/api/workspace', { as: dueña });
    assert.equal(w.body.workspace.primer_ingreso, 'pendiente');
  });

  it('solo dueños y administradores cambian los datos del negocio', async () => {
    const no = await call('PUT', '/api/negocio', { as: vendedor, body: { ciudad: 'Azul' } });
    assert.equal(no.status, 403);
    const r = await call('PUT', '/api/negocio', {
      as: dueña,
      body: { descripcion: 'Estética y uñas', ciudad: 'Tandil', horarios: { 3: [['14:00', '16:00']] } },
    });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.negocio.ciudad, 'Tandil');
    assert.deepEqual(r.body.negocio.horarios['3'], [['14:00', '16:00']]);
    const malo = await call('PUT', '/api/negocio', { as: dueña, body: { horarios: { 1: [['18:00', '09:00']] } } });
    assert.equal(malo.status, 400);
  });

  it('Turnos y el agente usan los mismos horarios de atención', async () => {
    const t = await call('GET', '/api/turnos/config', { as: dueña });
    assert.deepEqual(t.body.config.horarios['3'], [['14:00', '16:00']]);
    assert.deepEqual(t.body.config.horarios['1'], []);
    // Ofrece reuniones en su horario de atención porque lo eligió (sin elegir, no ofrecería)
    const { horariosLibres } = await import('../src/services/bot.js');
    const libres = await horariosLibres(ws.id, { cantidad: 4 });
    assert.ok(libres.length > 0);
    for (const h of libres) {
      const local = new Date(new Date(h.inicio).getTime() - 3 * 3_600_000);
      assert.equal(local.getUTCDay(), 3, 'solo los miércoles');
      assert.ok([14, 15].includes(local.getUTCHours()), `a las ${local.getUTCHours()}`);
    }
    // El agente se presenta con lo que hace la empresa
    const bot = await call('GET', '/api/ajustes/bot', { as: dueña });
    assert.match(bot.body.prompt_por_defecto, /Estética y uñas/);
  });

  it('marca el primer ingreso como hecho', async () => {
    const r = await call('PUT', '/api/negocio', { as: dueña, body: { primer_ingreso: 'hecho' } });
    assert.equal(r.status, 200);
    const w = await call('GET', '/api/workspace', { as: dueña });
    assert.equal(w.body.workspace.primer_ingreso, 'hecho');
  });
});
