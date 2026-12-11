// El agente de WhatsApp coordinado con Turnos e Inmobiliaria (pedido 3): saca,
// mueve y cancela turnos con la disponibilidad real y todo cae en la misma
// agenda; en la inmobiliaria ofrece solo propiedades de la cartera.
// IA, WhatsApp (Zernio) y mail simulados.
process.env.IA_MODE = 'simulado';
process.env.BOT_ESPERA_MS = '0';
process.env.EMAIL_MODE = 'simulado';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';
import { cuentaZernio, mensajeZernio } from './zernio-sim.mjs';

const mandar = (cuenta, from, texto) => mensajeZernio(cuenta, from, texto);

async function ultimaRespuesta(ws, from) {
  const { data: c } = await db.from('conversaciones').select('id').eq('workspace_id', ws).eq('contacto_ref', `+${from}`).single();
  const { data } = await db.from('mensajes').select('body').eq('conversacion_id', c.id).eq('sent_by', 'bot').order('created_at', { ascending: false }).limit(1).single();
  return data.body;
}

async function empresaConBot(nombre, plantillas) {
  const w = await createWorkspace({
    name: nombre,
    members: [{ role: 'owner' }],
    extra: { plantillas, primary_module: plantillas.includes('turnos') && plantillas.length === 1 ? 'appointments' : 'sales', ai_features_enabled: true, config: { reuniones: { modo: 'atencion' } } },
  });
  const cuenta = await cuentaZernio(w.id, { bot: true });
  return { ...w, cuenta };
}

let turnos;
let inmo;

before(async () => {
  turnos = await empresaConBot('Bot turnos', ['turnos']);
  const dueña = turnos.users[0];
  const todos = [['08:00', '20:00']];
  const cfg = await call('PUT', '/api/turnos/config', { as: dueña, body: { horarios: { 0: todos, 1: todos, 2: todos, 3: todos, 4: todos, 5: todos, 6: todos }, anticipacion_horas: 2, intervalo: 60 } });
  assert.equal(cfg.status, 200, JSON.stringify(cfg.body));
  const s = await call('POST', '/api/turnos/servicios', { as: dueña, body: { name: 'Masaje descontracturante', duration_minutes: 60 } });
  assert.equal(s.status, 201, JSON.stringify(s.body));

  inmo = await empresaConBot('Bot inmo', ['inmobiliaria']);
  await db.from('projects').insert([
    { workspace_id: inmo.id, name: 'Casa con patio en Tandil', stage: 'publicada', rubro_data: { operacion: 'venta', ambientes: 3, precio: 120000, moneda_precio: 'USD' } },
    { workspace_id: inmo.id, name: 'Depto en alquiler', stage: 'publicada', rubro_data: { operacion: 'alquiler', ambientes: 2 } },
    { workspace_id: inmo.id, name: 'Casa vendida', stage: 'cerrada', rubro_data: { operacion: 'venta', ambientes: 3 } },
  ]);
});

after(async () => {
  // Si before() se cortó a la mitad, alguna empresa puede no existir: igual se
  // limpia lo que haya y cleanup() corre siempre (antes quedaba "Bot turnos test-…").
  try {
    for (const w of [turnos, inmo].filter(Boolean)) {
      await db.from('appointments').delete().eq('workspace_id', w.id);
      await db.from('services').delete().eq('workspace_id', w.id);
      await db.from('ai_settings').delete().eq('workspace_id', w.id);
    }
  } finally {
    await cleanup();
    await stopApi();
  }
});

describe('bot y turnos', () => {
  const from = '5492494700001';
  let turnoId;

  it('ofrece horarios libres reales cuando piden un turno', async () => {
    await mandar(turnos.cuenta, from, 'Hola, quiero sacar un turno');
    assert.match(await ultimaRespuesta(turnos.id, from), /Tengo lugar el/);
  });

  it('saca el turno: queda en la agenda, de WhatsApp y con aviso al equipo', async () => {
    await mandar(turnos.cuenta, from, 'Dale, el primero');
    const r = await ultimaRespuesta(turnos.id, from);
    assert.match(r, /quedó confirmado/);
    assert.match(r, /\/turno\//, 'con el link para cancelar');
    const { data } = await db.from('appointments').select('id, source, status, contact_id, start_at').eq('workspace_id', turnos.id);
    assert.equal(data.length, 1);
    assert.equal(data[0].source, 'whatsapp');
    assert.equal(data[0].status, 'confirmed');
    assert.ok(new Date(data[0].start_at) > new Date(Date.now() + 2 * 3_600_000 - 60_000), 'respeta la anticipación');
    turnoId = data[0].id;
    const { data: avisos } = await db.from('notificaciones').select('titulo').eq('workspace_id', turnos.id).eq('tipo', 'turno');
    assert.ok(avisos.some((a) => /Turno nuevo por WhatsApp/.test(a.titulo)));
    // Se ve en la agenda del CRM como cualquier turno
    const agenda = await call('GET', '/api/turnos', { as: turnos.users[0] });
    assert.ok(agenda.body.turnos.some((t) => t.id === turnoId));
  });

  it('lo mueve a otro horario libre', async () => {
    const { data: antes } = await db.from('appointments').select('start_at').eq('id', turnoId).single();
    await mandar(turnos.cuenta, from, 'Necesito cambiar el turno');
    assert.match(await ultimaRespuesta(turnos.id, from), /pasé tu turno/);
    const { data: despues } = await db.from('appointments').select('start_at, status').eq('id', turnoId).single();
    assert.notEqual(despues.start_at, antes.start_at);
    assert.equal(despues.status, 'confirmed');
  });

  it('otra persona no puede tocar ese turno', async () => {
    const { _ejecutarHerramienta, empresaConPerfil } = await import('../src/services/bot.js');
    const { w, perfil } = await empresaConPerfil(turnos.id);
    const { data: otro } = await db.from('contacts').insert({ workspace_id: turnos.id, name: 'Otra persona', phone: '+5492494700002' }).select('*').single();
    const r = await _ejecutarHerramienta('cancelar_turno', { turno_id: turnoId }, { ws: turnos.id, w, perfil, contacto: otro, conv: null });
    assert.equal(r.ok, false);
    const { data } = await db.from('appointments').select('status').eq('id', turnoId).single();
    assert.equal(data.status, 'confirmed');
  });

  it('lo cancela cuando lo pide y el horario queda libre', async () => {
    await mandar(turnos.cuenta, from, 'Quiero cancelar mi turno');
    assert.match(await ultimaRespuesta(turnos.id, from), /cancelé tu turno/);
    const { data } = await db.from('appointments').select('status').eq('id', turnoId).single();
    assert.equal(data.status, 'cancelled');
  });

  it('un horario que no está libre no se saca', async () => {
    const { _ejecutarHerramienta, empresaConPerfil } = await import('../src/services/bot.js');
    const { w, perfil } = await empresaConPerfil(turnos.id);
    const { data: c } = await db.from('contacts').select('*').eq('workspace_id', turnos.id).eq('phone', `+${from}`).single();
    const r = await _ejecutarHerramienta('sacar_turno', { servicio: 'masaje', inicio: new Date(Date.now() + 30 * 60_000).toISOString() }, { ws: turnos.id, w, perfil, contacto: c, conv: null });
    assert.equal(r.ok, false, 'dentro de la anticipación mínima');
  });
});

describe('CV-38 · "qué turnos hay" sin decir servicio', () => {
  it('turnos_libres sin servicio trae horarios en general y los servicios, sin pedir el servicio', async () => {
    const { ejecutarAgenda } = await import('../src/services/bot-agenda.js');
    const { data: w } = await db.from('workspaces').select('*').eq('id', turnos.id).single();
    const r = await ejecutarAgenda('turnos_libres', {}, { ws: turnos.id, w, contacto: null, conv: null });
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(r.sin_servicio, true);
    assert.ok(r.horarios.length > 0, 'trae horarios');
    assert.deepEqual(r.servicios.map((x) => x.nombre), ['Masaje descontracturante']);
    assert.match(r.nota_general, /No le preguntes primero el servicio/);
  });

  it('por WhatsApp contesta de una con los horarios y pregunta el servicio después', async () => {
    const from = '5492494700009';
    await mandar(turnos.cuenta, from, 'buenas tardes, que turnos tienen y quien atiende?');
    const r = await ultimaRespuesta(turnos.id, from);
    assert.match(r, /Tengo lugar el/);
    assert.match(r, /¿Qué servicio te interesa\? Tenemos Masaje descontracturante/);
  });
});

describe('bot e inmobiliaria', () => {
  it('ofrece solo propiedades de la cartera que coinciden (ni vendidas ni de otra operación)', async () => {
    const from = '5492494700010';
    await mandar(inmo.cuenta, from, 'Hola, busco comprar una casa');
    const r = await ultimaRespuesta(inmo.id, from);
    assert.match(r, /Casa con patio en Tandil/);
    assert.doesNotMatch(r, /Depto en alquiler|Casa vendida/);
  });
});

describe('CV-22 · turno a nombre de otra persona', () => {
  it('nombreDelPedido: a un número le pone el nombre; a alguien con nombre, guarda para quién es', async () => {
    const { nombreDelPedido } = await import('../src/services/bot-agenda.js');
    assert.equal(await nombreDelPedido(turnos.id, { name: 'Lucía Prueba' }, 'Marcos Gómez'), 'Marcos Gómez');
    assert.equal(await nombreDelPedido(turnos.id, { name: 'Lucía Prueba' }, 'lucia'), null, 'es ella misma');
    assert.equal(await nombreDelPedido(turnos.id, { name: 'Lucía Prueba' }, ''), null);
    const solo = { name: '+5492494700077' };
    assert.equal(await nombreDelPedido(turnos.id, solo, 'Ana Ruiz'), null);
    assert.equal(solo.name, 'Ana Ruiz', 'el contacto que era solo un número toma el nombre');
  });

  it('sacar_turno guarda "a nombre de" en el turno y el contacto sigue siendo el que escribió', async () => {
    const { ejecutarAgenda } = await import('../src/services/bot-agenda.js');
    const { data: w } = await db.from('workspaces').select('*').eq('id', turnos.id).single();
    const { data: c } = await db.from('contacts').insert({ workspace_id: turnos.id, name: 'Lucía Prueba', phone: '+5492494700066' }).select('*').single();
    const libres = await ejecutarAgenda('turnos_libres', { servicio: 'masaje' }, { ws: turnos.id, w, contacto: c, conv: null });
    const inicio = (libres.horarios ?? libres.libres ?? [])[0]?.inicio;
    assert.ok(inicio, JSON.stringify(libres).slice(0, 300));
    const r = await ejecutarAgenda('sacar_turno', { servicio: 'masaje', inicio, nombre: 'Marcos' }, { ws: turnos.id, w, contacto: c, conv: null });
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(r.a_nombre_de, 'Marcos');
    const { data: t } = await db.from('appointments').select('contact_id, contact_name_snapshot, a_nombre_de').eq('workspace_id', turnos.id).eq('contact_id', c.id).single();
    assert.equal(t.a_nombre_de, 'Marcos');
    assert.equal(t.contact_name_snapshot, 'Lucía Prueba');
  });
});
