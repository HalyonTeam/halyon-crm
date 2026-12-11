// P6 · Pipo a la mañana en Hoy: los hechos del día, una vez por día y por persona.
process.env.IA_MODE = 'simulado';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';
import { diaLocal, hechosDeHoy, limpiarTexto } from '../src/services/pipo-manana.js';

let w, dueno;
before(async () => {
  w = await createWorkspace({ name: 'Pipo mañana', members: [{ role: 'owner' }], extra: { plantillas: ['ventas'], ai_features_enabled: true } });
  [dueno] = w.users;
});
after(async () => {
  await cleanup();
  await stopApi();
});

describe('Pipo a la mañana (P6)', () => {
  it('arma los hechos sin IA, con lo que importa', () => {
    const h = {
      perfil: { turnos: true, tipo: 'servicios' },
      tu_dia: { resumen: { cantidad: 6, huecos: [{}, {}], por_confirmar: 1 } },
      esperan: [{ contact: { name: 'Sofía Paz' } }],
      tareas: { vencidas: [{}] },
      oportunidades: { atrasadas: [] },
      reuniones: [],
    };
    const hechos = hechosDeHoy(h, { nombre: 'Lara', aviso: 'Hace 45 días que no viene' });
    assert.deepEqual(hechos, [
      'Hoy tenés 6 turnos y 2 huecos libres.',
      '1 queda sin confirmar.',
      '1 cliente espera tu respuesta (por ejemplo, Sofía Paz).',
      '1 tarea quedó vencida.',
      'Lara hace 45 días que no viene: ¿le escribo?',
    ]);
    assert.deepEqual(hechosDeHoy({ perfil: { turnos: false } }), []);
  });

  it('el texto queda sin formato', () => {
    assert.equal(limpiarTexto('**Hoy** tenés\n- 6 turnos'), 'Hoy tenés 6 turnos');
  });

  it('se arma una vez por día y queda guardado para la persona', async () => {
    const r = await call('GET', '/api/hoy/pipo', { as: dueno });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.ok(r.body.texto);
    assert.equal(r.body.dia, diaLocal());
    const { data: yo } = await db.from('team_members').select('avisos').eq('workspace_id', w.id).eq('role', 'owner').single();
    assert.equal(yo.avisos.pipo_manana.texto, r.body.texto);
    const otra = await call('GET', '/api/hoy/pipo', { as: dueno });
    assert.equal(otra.body.guardado, true);
    assert.equal(otra.body.texto, r.body.texto);
  });

  it('con la IA apagada no hay Pipo a la mañana', async () => {
    await db.from('workspaces').update({ ai_features_enabled: false }).eq('id', w.id);
    const r = await call('GET', '/api/hoy/pipo', { as: dueno });
    assert.equal(r.status, 200);
    assert.equal(r.body.texto, null);
  });
});
