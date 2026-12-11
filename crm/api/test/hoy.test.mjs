// "Hoy": charlas que esperan, reuniones, tareas y oportunidades que se enfrían.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

let ws;
let otra;
let dueño;
let vendedora;
const H = 3_600_000;
const D = 24 * H;
const en = (ms) => new Date(Date.now() + ms).toISOString();
// Un rato más tarde, pero siempre hoy (en Argentina): cerca de la medianoche
// "dentro de 10 minutos" ya es mañana.
const finDelDia = () => {
  const ar = new Date(Date.now() - 3 * H);
  return Date.UTC(ar.getUTCFullYear(), ar.getUTCMonth(), ar.getUTCDate() + 1, 3) - Date.now();
};
const masTardeHoy = () => Math.min(10 * 60_000, Math.floor(finDelDia() / 2));

before(async () => {
  ws = await createWorkspace({ name: 'Hoy', members: [{ role: 'owner', name: 'Maxi' }, { role: 'vendedor', name: 'Lucía' }] });
  [dueño, vendedora] = ws.users;
  otra = await createWorkspace({ name: 'Otra hoy', members: [{ role: 'owner' }] });

  const msg = (tel, dir, hace) => ({
    workspace_id: ws.id,
    channel: 'whatsapp',
    direction: dir,
    waba_phone: 'cuenta:hoy',
    contact_phone: tel,
    type: 'text',
    body: `${dir} ${tel}`,
    status: dir === 'inbound' ? 'received' : 'sent',
    external_id: `wamid.TEST${randomBytes(6).toString('hex')}`,
    sent_at: en(-hace),
  });
  // Espera respuesta (último entrante) / ya respondida (último saliente)
  await db.from('mensajes').insert([msg('+5491100000001', 'inbound', 2 * H)]);
  await db.from('mensajes').insert([msg('+5491100000002', 'inbound', 3 * H)]);
  await db.from('mensajes').insert([msg('+5491100000002', 'outbound', 2 * H)]);
  // Una charla asignada al dueño: Lucía no la ve en "lo mío"
  await db.from('mensajes').insert([msg('+5491100000003', 'inbound', 1 * H)]);
  await db.from('conversaciones').update({ asignada_a: dueño.memberId }).eq('workspace_id', ws.id).eq('contacto_ref', '+5491100000003');

  await db.from('tasks').insert([
    { workspace_id: ws.id, title: 'Vencida', status: 'pendiente', due_date: en(-D), assigned_to: vendedora.memberId },
    { workspace_id: ws.id, title: 'Para más tarde hoy', status: 'pendiente', due_date: en(masTardeHoy()), assigned_to: vendedora.memberId },
    { workspace_id: ws.id, title: 'Para la semana que viene', status: 'pendiente', due_date: en(7 * D), assigned_to: vendedora.memberId },
    { workspace_id: ws.id, title: 'Hecha', status: 'hecho', due_date: en(-D), assigned_to: vendedora.memberId },
    { workspace_id: ws.id, title: 'Hecha hoy', status: 'hecho', due_date: en(-D), completed_at: en(-1000), assigned_to: vendedora.memberId },
  ]);

  const lead = (title, extra) => ({ workspace_id: ws.id, title, stage: 'contactado', assigned_to: vendedora.memberId, ...extra });
  // De a una: en un lote con columnas distintas, las que faltan irían en null.
  const insertar = async (tabla, filas) => {
    for (const f of filas) {
      const { error } = await db.from(tabla).insert(f);
      if (error) throw error;
    }
  };
  await insertar('leads', [
    lead('Atrasada', { proxima_accion: 'Llamar', proxima_accion_at: en(-2 * H) }),
    lead('Sin paso', {}),
    lead('Quieta', { proxima_accion: 'Esperar', proxima_accion_at: en(3 * D), etapa_cambiada_at: en(-10 * D), updated_at: en(-10 * D), created_at: en(-12 * D) }),
    lead('Al día', { proxima_accion: 'Mandar ejemplos', proxima_accion_at: en(D), etapa_cambiada_at: en(-H) }),
    lead('Cerrada', { stage: 'ganado', cerrada_at: en(-H), monto: 500000, moneda: 'ARS' }),
  ]);
  await insertar('reuniones', [
    { workspace_id: ws.id, titulo: 'Reunión en un rato', inicio: en(masTardeHoy()), fin: en(masTardeHoy() + 30 * 60_000) },
    { workspace_id: ws.id, titulo: 'Reunión de ayer', inicio: en(-D), fin: en(-D + H) },
    { workspace_id: ws.id, titulo: 'Cancelada', inicio: en(masTardeHoy()), fin: en(masTardeHoy() + 30 * 60_000), estado: 'cancelada' },
  ]);
});

after(async () => {
  await cleanup();
  await stopApi();
});

describe('Hoy', () => {
  it('muestra lo que hay que hacer, en su lugar', async () => {
    const r = await call('GET', '/api/hoy', { as: vendedora });
    assert.equal(r.status, 200);
    const d = r.body;
    assert.equal(d.alcance, 'mio');
    assert.deepEqual(d.esperan.map((c) => c.contacto_ref), ['+5491100000001'], 'solo la que espera y no está asignada a otro');
    assert.deepEqual(d.tareas.vencidas.map((t) => t.title), ['Vencida']);
    assert.deepEqual(d.tareas.hoy.map((t) => t.title), ['Para más tarde hoy']);
    assert.deepEqual(d.oportunidades.atrasadas.map((o) => o.title), ['Atrasada']);
    assert.deepEqual(d.oportunidades.sin_paso.map((o) => o.title), ['Sin paso']);
    assert.deepEqual(d.oportunidades.quietas.map((o) => o.title), ['Quieta']);
    assert.deepEqual(d.reuniones.map((x) => x.titulo), ['Reunión en un rato']);
    assert.equal(d.numeros.ganadas_mes >= 0, true);
  });

  it('trae los datos de los gráficos chicos (P13)', async () => {
    const r = await call('GET', '/api/hoy', { as: vendedora });
    const g = r.body.graficos;
    assert.ok(g, 'Hoy tiene que traer los datos de los gráficos');
    // Mensajes recibidos: 7 días, el último es hoy, y suman los 3 que entraron
    assert.equal(g.mensajes_dia.length, 7);
    assert.equal(g.mensajes_dia.at(-1).dia, new Date(Date.now() - 3 * H).toISOString().slice(0, 10));
    assert.equal(g.mensajes_dia.reduce((s, d) => s + d.cantidad, 0), 3);
    // Oportunidades abiertas por etapa, en el orden del embudo (la cerrada no cuenta)
    assert.equal(g.etapas[0].id, 'nuevo');
    assert.equal(g.etapas.find((e) => e.id === 'contactado').cantidad, 4);
    assert.equal(g.etapas.some((e) => e.id === 'ganado'), false);
    // Tareas: una vencida, una para hoy y una hecha hoy
    assert.deepEqual(g.tareas, { vencidas: 1, hoy: 1, hechas_hoy: 1 });
    // Agenda: 7 días desde hoy; la reunión de hoy cuenta, la cancelada no
    assert.equal(g.agenda.length, 7);
    assert.equal(g.agenda[0].reuniones, 1);
    assert.equal(g.agenda.reduce((s, d) => s + d.reuniones, 0), 1);
  });

  it('el dueño puede ver todo el equipo; una vendedora, solo si la empresa la deja ver todo (A1)', async () => {
    const r = await call('GET', '/api/hoy?todo=1', { as: dueño });
    assert.equal(r.body.alcance, 'equipo');
    assert.equal(r.body.esperan.length, 2);
    // Por defecto la vendedora "ve todo": puede pedir el equipo, pero sin pedirlo ve lo suyo
    assert.equal((await call('GET', '/api/hoy', { as: vendedora })).body.alcance, 'mio');
    assert.equal((await call('GET', '/api/hoy?todo=1', { as: vendedora })).body.alcance, 'equipo');
    // Con "solo lo suyo", no
    const { olvidarVisibilidad } = await import('../src/services/permisos.js');
    await db.from('workspaces').update({ config: { equipo: { vendedor_ve: 'lo_suyo' } } }).eq('id', ws.id);
    olvidarVisibilidad(ws.id);
    try {
      const r2 = await call('GET', '/api/hoy?todo=1', { as: vendedora });
      assert.equal(r2.body.alcance, 'mio');
    } finally {
      await db.from('workspaces').update({ config: {} }).eq('id', ws.id);
      olvidarVisibilidad(ws.id);
    }
  });

  it('I5: cada oportunidad está en una sola lista (para mover, sin paso o para recuperar)', async () => {
    const r = await call('GET', '/api/hoy', { as: vendedora });
    const o = r.body.oportunidades;
    const ids = [...o.atrasadas, ...(o.hoy ?? []), ...o.sin_paso, ...o.quietas].map((x) => x.id);
    assert.ok(ids.length > 0);
    assert.equal(new Set(ids).size, ids.length, 'ninguna repetida');
  });

  it('T2: la semana no cuenta lo pedido y nunca confirmado, y separa lo sin marcar', async () => {
    const { numerosDeLaSemana } = await import('../src/routes/hoy.js');
    const pasados = ['completed', 'no_show', 'confirmed', 'confirmed', 'requested', 'pending_confirmation', 'cancelled'].map((status) => ({ status }));
    assert.deepEqual(numerosDeLaSemana(pasados, ['requested', 'pending_confirmation', 'reschedule_requested', 'human_required']), { turnos_semana: 4, atendidos_semana: 1, no_vinieron_semana: 1, sin_marcar_semana: 2 });
  });

  it('no mezcla empresas', async () => {
    const r = await call('GET', '/api/hoy?todo=1', { as: otra.users[0] });
    assert.equal(r.status, 200);
    assert.equal(r.body.esperan.length + r.body.tareas.vencidas.length + r.body.oportunidades.sin_paso.length + r.body.reuniones.length, 0);
  });
});

// CV-67 y AU-53: en un restaurante, Hoy muestra las reservas de mesa (no turnos vacíos)
describe('Hoy · restaurante', () => {
  let resto;
  before(async () => {
    resto = await createWorkspace({
      name: 'Bodegón Hoy',
      members: [{ role: 'owner' }],
      extra: { plantillas: ['turnos'], appointments_enabled: true, config: { turnos: { tipo: 'gastronomia' } } },
    });
    const { data: mesas } = await db.from('resources').insert([{ workspace_id: resto.id, type: 'mesa', name: 'Mesa 7', capacity: 4, active: true }]).select('id');
    const en = (horas) => new Date(Date.now() + horas * 3_600_000).toISOString();
    await db.from('reservations').insert([
      { workspace_id: resto.id, resource_id: mesas[0].id, contact_name: 'Familia Ruiz', guests: 4, start_at: en(0.5), end_at: en(2), status: 'requested' },
      { workspace_id: resto.id, resource_id: mesas[0].id, contact_name: 'Ya cancelada', guests: 2, start_at: en(0.6), end_at: en(1.5), status: 'cancelled' },
    ]);
  });

  it('lista las reservas con mesa y personas, y cuenta las para confirmar', async () => {
    const r = await call('GET', '/api/hoy', { as: resto.users[0] });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.perfil.tipo, 'gastronomia');
    assert.equal(r.body.turnos.por_confirmar, 1);
    const todas = [...(r.body.turnos.hoy ?? []), ...(r.body.turnos.por_confirmar_proximos ?? [])];
    const ruiz = todas.find((t) => t.contact_name_snapshot === 'Familia Ruiz');
    assert.ok(ruiz, JSON.stringify(r.body.turnos));
    assert.equal(ruiz.reserva, true);
    assert.equal(ruiz.service.name, 'Mesa 7 · 4 personas');
    assert.ok(!todas.some((t) => t.contact_name_snapshot === 'Ya cancelada'));
  });
});
