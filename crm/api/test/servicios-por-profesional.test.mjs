// Qué servicios hace cada profesional (05/10, Maxi): en Configuración →
// Turnos se elige; sin elegir, cada una hace todos. Lo respetan los horarios
// libres (página y agente), la página pública ("con quién") y el alta de turnos.
process.env.EMAIL_MODE = 'simulado';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';
import { configTurnos, diaLocal, haceServicio, horariosLibres, instante, normalizarServiciosDe } from '../src/services/turnos.js';
import { feriadoDe } from '../src/services/feriados.js';

let ws;
let duena;
let dia;
let facial;
let unas;
let belen;
let mica;

before(async () => {
  ws = await createWorkspace({ name: 'Estética servicios', members: [{ role: 'owner' }], extra: { plantillas: ['turnos'] } });
  [duena] = ws.users;
  let d = new Date(Date.now() + 3 * 86_400_000);
  while (new Date(`${diaLocal(d)}T12:00:00Z`).getUTCDay() !== 2 || feriadoDe(diaLocal(d))) d = new Date(d.getTime() + 86_400_000);
  dia = diaLocal(d);
  await call('PUT', '/api/turnos/config', { as: duena, body: { horarios: { 2: [['09:00', '12:00']] }, intervalo: 60, anticipacion_horas: 0, dias_adelante: 60 } });
  facial = (await call('POST', '/api/turnos/servicios', { as: duena, body: { name: 'Limpieza facial', duration_minutes: 60 } })).body.servicio;
  unas = (await call('POST', '/api/turnos/servicios', { as: duena, body: { name: 'Manicura', duration_minutes: 60 } })).body.servicio;
  belen = (await call('POST', '/api/turnos/equipo', { as: duena, body: { name: 'Belén' } })).body.persona;
  mica = (await call('POST', '/api/turnos/equipo', { as: duena, body: { name: 'Mica' } })).body.persona;
});

after(async () => {
  await db.from('appointments').delete().eq('workspace_id', ws.id);
  await cleanup();
  await stopApi();
});

// Los horarios libres como los ve la página y el agente (con quién es cada uno)
const libres = async (servicio, persona = null) => {
  const { data: w } = await db.from('workspaces').select('*').eq('id', ws.id).single();
  return horariosLibres({ ws: ws.id, cfg: configTurnos(w), servicio, dia, personaId: persona?.id ?? null, publico: true });
};

describe('Qué servicios hace cada profesional', () => {
  it('sin elegir, todas hacen todo (como siempre)', async () => {
    assert.ok(belen?.id && mica?.id && facial?.id && unas?.id);
    const h = await libres(unas);
    assert.ok(h.length > 0);
    assert.deepEqual(new Set(h[0].personas), new Set([belen.id, mica.id]));
    assert.equal(haceServicio({ serviciosDe: {} }, belen.id, unas.id), true);
  });

  it('se guarda desde Configuración y se limpia lo que no sirve', async () => {
    const r = await call('PUT', '/api/turnos/config', { as: duena, body: { servicios_de: { [belen.id]: [facial.id, facial.id], [mica.id]: [unas.id] } } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(r.body.config.servicios_de, { [belen.id]: [facial.id], [mica.id]: [unas.id] });
    assert.deepEqual(normalizarServiciosDe({ x: ['y'], [belen.id]: [] }), {}, 'ids raros y listas vacías no cuentan');
  });

  it('los horarios libres solo ofrecen a quien hace el servicio', async () => {
    const h = await libres(unas);
    assert.ok(h.length > 0);
    assert.ok(h.every((x) => x.personas.length === 1 && x.personas[0] === mica.id), 'la manicura solo con Mica');
    assert.deepEqual(await libres(unas, belen), [], 'con Belén no hay manicura');
  });

  it('la página pública dice qué hace cada una', async () => {
    const r = await call('GET', `/api/public/turnos/${ws.slug}`);
    const b = r.body.equipo.find((p) => p.id === belen.id);
    assert.deepEqual(b.servicios, [facial.slug]);
  });

  it('un turno con quien no hace el servicio no se crea (salvo forzado)', async () => {
    const inicio = instante(dia, 10 * 60).toISOString();
    const no = await call('POST', '/api/turnos', { as: duena, body: { servicio_id: unas.id, inicio, nombre: 'Clienta', persona_id: belen.id } });
    assert.equal(no.status, 409);
    assert.equal(no.body.code, 'no_hace_servicio');
    const si = await call('POST', '/api/turnos', { as: duena, body: { servicio_id: unas.id, inicio, nombre: 'Clienta' } });
    assert.equal(si.status, 201, JSON.stringify(si.body));
    assert.equal(si.body.turno.staff_member_id, mica.id, 'sin elegir, le toca a quien lo hace');
  });
});
