// Bloque 17 bis · lo que quedaba de la auditoría del 29/09 en turnos, avisos
// y fidelización (docs/crm-auditorias-consolidado-2026-09-29.md):
//  AU-43 Corregir un turno empezado: cambiarlo, cancelarlo o deshacer "No vino".
//  AU-44 Borrar un profesional: sus turnos pasan a quien está libre o quedan
//        de verdad sin asignar, y la página deja de nombrarlo.
//  AU-45 El recordatorio de un turno pendiente no dice "¡Te esperamos!".
//  AU-51/52 "Ya los vi" y la campana marcan solo para quien los vio.
//  AU-54 Si falla la confirmación automática por WhatsApp, queda a la vista.
//  AU-59 Canje y gift card con número de operación: no se descuenta dos veces.
//  AU-61 Si falla sumar el sello al marcar "vino", se reintenta solo.
//  AU-62 (+AU-66) Corregir la asistencia: descuenta si el premio no se usó; si
//        se usó, se respeta y nunca queda en negativo; se confirma antes de
//        completar la tarjeta; el historial dice de dónde salió cada punto.
// Zernio, IA y mail simulados: no sale nada de verdad.
import { randomBytes, randomUUID } from 'node:crypto';
process.env.ZERNIO_MODE = 'simulado';
process.env.IA_MODE = 'simulado';
process.env.GOOGLE_MODE = 'simulado';
process.env.EMAIL_MODE = 'simulado';
process.env.BOT_ESPERA_MS = '0';
process.env.ZERNIO_WEBHOOK_SECRET ||= 'secreto-de-prueba-zernio';

import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

const { diaLocal, instante } = await import('../src/services/turnos.js');
const { supabase } = await import('../src/db.js');

const DIA_MS = 86_400_000;
const HORA_MS = 3_600_000;
const TODOS = [['00:00', '23:59']];
const SIEMPRE = { 0: TODOS, 1: TODOS, 2: TODOS, 3: TODOS, 4: TODOS, 5: TODOS, 6: TODOS };
const enDias = (n) => diaLocal(new Date(Date.now() + n * DIA_MS));
const a = (dia, hhmm) => instante(dia, Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3))).toISOString();
const ip = () => `10.18.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;

let sol;
let duena;
let admin;
let corte;
let ana;
let beto;
let cuentaClave;

before(async () => {
  sol = await createWorkspace({
    name: 'Sol B17bis',
    members: [{ role: 'owner' }, { role: 'admin' }],
    extra: {
      plantillas: ['turnos'],
      sales_enabled: false,
      appointments_enabled: true,
      primary_module: 'appointments',
      config: { turnos: { tipo: 'servicios', horarios: SIEMPRE, intervalo: 60, anticipacion_horas: 0, dias_adelante: 60, confirmacion: 'manual' }, fidelidad: { activa: true, meta: 3, premio: 'Un corte gratis', avisar: false } },
    },
  });
  [duena, admin] = sol.users;
  corte = (await call('POST', '/api/turnos/servicios', { as: duena, body: { name: 'Corte', duration_minutes: 60 } })).body.servicio;
  ana = (await call('POST', '/api/turnos/equipo', { as: duena, body: { name: 'Ana Profesional' } })).body.persona;
  beto = (await call('POST', '/api/turnos/equipo', { as: duena, body: { name: 'Beto Profesional' } })).body.persona;
  const id = randomUUID();
  cuentaClave = `cuenta:${id}`;
  await db.from('cuentas_canal').insert({ id, workspace_id: sol.id, canal: 'whatsapp', nombre: 'WhatsApp', clave: cuentaClave, proveedor: 'zernio', proveedor_perfil_id: 'pf', proveedor_cuenta_id: `acc${randomBytes(5).toString('hex')}`, estado: 'conectada', datos: { numero: '+54 9 249 400-0999' } });
  const { _simularZernio } = await import('../src/lib/zernio.js');
  _simularZernio();
});

after(async () => {
  if (sol) {
    for (const t of ['trabajos', 'notificaciones_leidas', 'gift_card_movimientos', 'gift_cards', 'fidelidad_movimientos', 'fidelidad_tarjetas', 'appointments', 'services', 'staff_members', 'mensajes', 'conversaciones', 'cuentas_canal', 'notificaciones', 'actividad', 'contacts']) {
      await db.from(t).delete().eq('workspace_id', sol.id);
    }
  }
  await cleanup();
  await stopApi();
});

/** Un turno cargado directo en la base (para poder ponerlo en el pasado). */
async function turno({ inicio, estado = 'confirmed', staff = null, nombre = 'Cliente', contacto = null, extra = {} }) {
  const { data, error } = await db
    .from('appointments')
    .insert({ workspace_id: sol.id, service_id: corte.id, staff_member_id: staff, contact_id: contacto, contact_name_snapshot: nombre, start_at: inicio, end_at: new Date(new Date(inicio).getTime() + HORA_MS).toISOString(), status: estado, sobreturno: true, token: randomBytes(12).toString('base64url'), visto_at: new Date().toISOString(), ...extra })
    .select('*')
    .single();
  if (error) throw error;
  return data;
}
async function contacto(nombre, telefono = null) {
  const { data, error } = await db.from('contacts').insert({ workspace_id: sol.id, name: nombre, phone: telefono }).select('id, name, phone').single();
  if (error) throw error;
  return data;
}
const cambiar = (id, body, as = duena) => call('PATCH', `/api/turnos/${id}`, { as, body });
const tarjeta = async (contactoId) => (await call('GET', `/api/turnos/fidelidad/cliente/${contactoId}`, { as: duena })).body;
const hace = (h) => new Date(Date.now() - h * HORA_MS).toISOString();

describe('AU-43 · corregir un turno empezado', () => {
  it('se deshace un "No vino" puesto por error y un "Vino", y se puede cancelar o mover aunque ya empezó', async () => {
    const t = await turno({ inicio: hace(2), staff: ana.id });
    let r = await cambiar(t.id, { estado: 'no_show' });
    assert.equal(r.body.turno.status, 'no_show');
    r = await cambiar(t.id, { estado: 'confirmed' });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.turno.status, 'confirmed', 'se deshizo el "No vino"');
    r = await cambiar(t.id, { estado: 'completed', confirmar_premio: true });
    assert.equal(r.body.turno.status, 'completed');
    r = await cambiar(t.id, { estado: 'confirmed' });
    assert.equal(r.body.turno.status, 'confirmed', 'se deshizo el "Vino"');
    const otraHora = new Date(Math.floor((Date.now() - 3 * HORA_MS) / 60_000) * 60_000).toISOString();
    r = await cambiar(t.id, { inicio: otraHora, forzar: true });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(new Date(r.body.turno.start_at).toISOString(), otraHora, 'se movió aunque ya había empezado');
    r = await cambiar(t.id, { estado: 'cancelled', motivo: 'Se cargó mal' });
    assert.equal(r.body.turno.status, 'cancelled');
    r = await cambiar(t.id, { estado: 'confirmed', forzar: true });
    assert.equal(r.body.turno.status, 'confirmed', 'una cancelación por error se deshace');
    assert.equal(r.body.turno.cancellation_reason, null);
  });
});

describe('AU-62 · corregir la asistencia y las confirmaciones de la tarjeta', () => {
  let flor;
  it('marcar "vino" que completa la tarjeta pide confirmar ("Con esto Florencia completa su tarjeta…")', async () => {
    flor = await contacto('Florencia Test');
    for (const h of [30, 29]) {
      const t = await turno({ inicio: hace(h), contacto: flor.id, nombre: flor.name });
      const r = await cambiar(t.id, { estado: 'completed' });
      assert.equal(r.status, 200, JSON.stringify(r.body));
    }
    assert.equal((await tarjeta(flor.id)).tarjeta.saldo, 2);
    const t3 = await turno({ inicio: hace(28), contacto: flor.id, nombre: flor.name });
    const sin = await cambiar(t3.id, { estado: 'completed' });
    assert.equal(sin.status, 409);
    assert.equal(sin.body.code, 'completa_tarjeta');
    assert.match(sin.body.error, /Con esto Florencia completa su tarjeta y gana el premio \(Un corte gratis\)\. ¿Confirmás\?/);
    assert.equal((await tarjeta(flor.id)).tarjeta.saldo, 2, 'sin confirmar no suma');
    const con = await cambiar(t3.id, { estado: 'completed', confirmar_premio: true });
    assert.equal(con.status, 200);
    assert.equal(con.body.tarjeta.premio_listo, true);
    flor.t3 = t3;
  });

  it('corregido antes de usar el premio: se descuenta el sello y queda anotado; si vuelve a "vino", suma de nuevo', async () => {
    const r = await cambiar(flor.t3.id, { estado: 'no_show' });
    assert.equal(r.status, 200);
    assert.equal(r.body.correccion.descontado, 1);
    assert.equal(r.body.correccion.premio_usado, false);
    const t = await tarjeta(flor.id);
    assert.equal(t.tarjeta.saldo, 2);
    const corr = t.movimientos.find((m) => m.tipo === 'correccion');
    assert.equal(corr.cantidad, -1);
    assert.ok(t.movimientos.some((m) => m.tipo === 'visita' && m.anulado), 'la visita queda en el historial, anulada');
    assert.ok(t.movimientos.find((m) => m.tipo === 'visita' && !m.anulado).origen?.que === 'Corte', 'AU-66: se ve de qué turno salió');
    const otra = await cambiar(flor.t3.id, { estado: 'completed', confirmar_premio: true });
    assert.equal(otra.body.tarjeta.saldo, 3, 'suma de nuevo');
  });

  it('corregido después de usar el premio: se respeta, el comercio se hace cargo y nunca queda en negativo', async () => {
    const operacion = randomUUID();
    const canje = await call('POST', `/api/turnos/fidelidad/cliente/${flor.id}/canjear`, { as: duena, body: { operacion } });
    assert.equal(canje.status, 200, JSON.stringify(canje.body));
    assert.equal(canje.body.tarjeta.saldo, 0);
    const r = await cambiar(flor.t3.id, { estado: 'no_show' });
    assert.equal(r.body.correccion.descontado, 0);
    assert.equal(r.body.correccion.premio_usado, true);
    const t = await tarjeta(flor.id);
    assert.equal(t.tarjeta.saldo, 0, 'no queda en negativo');
    assert.match(t.movimientos.find((m) => m.tipo === 'correccion').motivo, /comercio se hace cargo/);
  });

  it('borrar un turno que "vino" también corrige la tarjeta', async () => {
    const t = await turno({ inicio: hace(20), contacto: flor.id, nombre: flor.name });
    await cambiar(t.id, { estado: 'completed' });
    assert.equal((await tarjeta(flor.id)).tarjeta.saldo, 1);
    const b = await call('DELETE', `/api/turnos/${t.id}`, { as: duena });
    assert.equal(b.body.correccion?.descontado, 1);
    assert.equal((await tarjeta(flor.id)).tarjeta.saldo, 0);
  });

  it('AU-66: pasar de sellos a puntos con tarjetas que ya tienen algo pide confirmar', async () => {
    const t = await turno({ inicio: hace(19), contacto: flor.id, nombre: flor.name });
    await cambiar(t.id, { estado: 'completed' });
    const r = await call('PUT', '/api/turnos/fidelidad/config', { as: duena, body: { tipo: 'puntos' } });
    assert.equal(r.status, 409);
    assert.equal(r.body.code, 'cambia_tipo');
    assert.match(r.body.error, /no se convierten/);
    const ok = await call('PUT', '/api/turnos/fidelidad/config', { as: duena, body: { tipo: 'puntos', confirmar_tipo: true } });
    assert.equal(ok.status, 200);
    await call('PUT', '/api/turnos/fidelidad/config', { as: duena, body: { tipo: 'sellos', meta: 3, confirmar_tipo: true } });
  });
});

describe('AU-59 · número de operación: un reintento no descuenta dos veces', () => {
  it('el mismo canje dos veces (o a la vez) descuenta una sola', async () => {
    const c = await contacto('Canje Doble');
    await call('POST', `/api/turnos/fidelidad/cliente/${c.id}/sumar`, { as: duena, body: { cantidad: 6 } });
    const operacion = randomUUID();
    const [x, y] = await Promise.all([
      call('POST', `/api/turnos/fidelidad/cliente/${c.id}/canjear`, { as: duena, body: { operacion } }),
      call('POST', `/api/turnos/fidelidad/cliente/${c.id}/canjear`, { as: duena, body: { operacion } }),
    ]);
    assert.equal(x.status, 200);
    assert.equal(y.status, 200);
    const z = await call('POST', `/api/turnos/fidelidad/cliente/${c.id}/canjear`, { as: duena, body: { operacion } });
    assert.equal(z.body.repetido, true);
    const t = await tarjeta(c.id);
    assert.equal(t.tarjeta.saldo, 3, 'de 6 se descontó una sola vez');
    assert.equal(t.movimientos.filter((m) => m.tipo === 'canje').length, 1);
    // Otro canje (otro número) sí descuenta
    const otro = await call('POST', `/api/turnos/fidelidad/cliente/${c.id}/canjear`, { as: duena, body: { operacion: randomUUID() } });
    assert.equal(otro.body.tarjeta.saldo, 0);
  });

  it('usar una gift card con el mismo número dos veces descuenta una sola', async () => {
    const g = (await call('POST', '/api/turnos/fidelidad/gift-cards', { as: duena, body: { monto: 1000 } })).body.gift_card;
    const operacion = randomUUID();
    const [x, y] = await Promise.all([
      call('POST', `/api/turnos/fidelidad/gift-cards/${g.id}/usar`, { as: duena, body: { monto: 300, operacion } }),
      call('POST', `/api/turnos/fidelidad/gift-cards/${g.id}/usar`, { as: duena, body: { monto: 300, operacion } }),
    ]);
    assert.equal(x.status, 200, JSON.stringify(x.body));
    assert.equal(y.status, 200, JSON.stringify(y.body));
    const { data } = await db.from('gift_cards').select('saldo').eq('id', g.id).single();
    assert.equal(Number(data.saldo), 700);
    const { count } = await db.from('gift_card_movimientos').select('id', { count: 'exact', head: true }).eq('gift_card_id', g.id);
    assert.equal(count, 1);
  });
});

describe('AU-61 · si falla sumar el sello, se reintenta solo', () => {
  it('la base no contesta al marcar "vino": el turno queda, el sello queda pendiente y se suma después', async () => {
    const c = await contacto('Sello Pendiente');
    const t = await turno({ inicio: hace(10), contacto: c.id, nombre: c.name });
    const original = supabase.rpc;
    let fallas = 0;
    supabase.rpc = function (nombre, args) {
      if (nombre === 'halyon_fidelidad_mover' && fallas < 1) {
        fallas++;
        return Promise.resolve({ data: null, error: { message: 'caída simulada de la base', code: 'XX000' } });
      }
      return original.call(this, nombre, args);
    };
    let r;
    try {
      r = await cambiar(t.id, { estado: 'completed' });
    } finally {
      supabase.rpc = original;
    }
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.turno.status, 'completed');
    assert.equal(r.body.tarjeta.pendiente, true);
    const { data: tr } = await db.from('trabajos').select('id, estado, tipo').eq('clave', `sello:turno:${t.id}`).single();
    assert.equal(tr.tipo, 'sumar_sello');
    const { procesarTrabajos } = await import('../src/services/trabajos.js');
    await procesarTrabajos();
    assert.equal((await tarjeta(c.id)).tarjeta.saldo, 1, 'el reintento sumó el sello');
    // Un segundo intento no suma de nuevo
    await db.from('trabajos').update({ estado: 'pendiente', proximo_at: new Date().toISOString() }).eq('id', tr.id);
    await procesarTrabajos();
    assert.equal((await tarjeta(c.id)).tarjeta.saldo, 1);
  });
});

describe('AU-44 · sacar a un profesional del equipo', () => {
  it('sus turnos pasan a quien está libre; los que no, quedan sin asignar de verdad y la página ya no lo nombra', async () => {
    const dia = enDias(5);
    const libre = await call('POST', '/api/turnos', { as: duena, body: { servicio_id: corte.id, inicio: a(dia, '10:00'), persona_id: ana.id, nombre: 'Para Beto' } });
    assert.equal(libre.status, 201, JSON.stringify(libre.body));
    // A las 12, Beto ya está ocupado: el de Ana no se puede pasar
    assert.equal((await call('POST', '/api/turnos', { as: duena, body: { servicio_id: corte.id, inicio: a(dia, '12:00'), persona_id: beto.id, nombre: 'De Beto' } })).status, 201);
    const trabado = await call('POST', '/api/turnos', { as: duena, body: { servicio_id: corte.id, inicio: a(dia, '12:00'), persona_id: ana.id, nombre: 'Sin nadie' } });
    assert.equal(trabado.status, 201, JSON.stringify(trabado.body));
    const r = await call('DELETE', `/api/turnos/equipo/${ana.id}`, { as: duena });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.reasignados, 1);
    assert.equal(r.body.sin_asignar.length, 1);
    const { data: t1 } = await db.from('appointments').select('staff_member_id').eq('id', libre.body.turno.id).single();
    assert.equal(t1.staff_member_id, beto.id, 'pasó a Beto');
    const { data: t2 } = await db.from('appointments').select('staff_member_id, token').eq('id', trabado.body.turno.id).single();
    assert.equal(t2.staff_member_id, null, 'quedó de verdad sin asignar');
    const pub = await call('GET', `/api/public/turno/${t2.token}`, { headers: { 'x-forwarded-for': ip() } });
    assert.equal(pub.body.turno.con, null, 'la página ya no dice "con Ana"');
    // Un turno sin asignar guarda su lugar: a las 12 no queda nadie libre
    const libres = await call('GET', `/api/turnos/libres?servicio=${corte.id}&dia=${dia}`, { as: duena });
    assert.ok(!libres.body.libres.some((h) => h.hora === '12:00'));
  });
});

describe('AU-45 · recordatorio de un turno pendiente', () => {
  it('pendiente, sin charla en 24 h y sin la plantilla nueva aprobada: no sale y se explica (sin "¡Te esperamos!")', async () => {
    const { mandarRecordatorio, PLANTILLA_PENDIENTE } = await import('../src/services/recordatorio-turnos.js');
    const c = await contacto('Pendiente Rec', '+5492494112233');
    const t = await turno({ inicio: new Date(Date.now() + 20 * HORA_MS).toISOString(), estado: 'pending_confirmation', contacto: c.id, nombre: c.name });
    const { data: w } = await db.from('workspaces').select('*').eq('id', sol.id).single();
    const { data: full } = await db.from('appointments').select('*, service:services(name), contact:contacts(name, phone, email)').eq('id', t.id).single();
    assert.equal(await mandarRecordatorio(full, w), 'sin_plantilla');
    const { _enviadosSimulados } = await import('../src/lib/zernio.js');
    assert.ok(!_enviadosSimulados().some((e) => JSON.stringify(e).includes('recordatorio_turno')), 'no salió la plantilla de confirmado');
    assert.equal(PLANTILLA_PENDIENTE, 'recordatorio_turno_pendiente');
  });

  it('pendiente y con charla en las 24 h: sale el texto que dice que falta confirmarlo', async () => {
    const { mandarRecordatorio } = await import('../src/services/recordatorio-turnos.js');
    const c = await contacto('Pendiente Charla', '+5492494114455');
    await db.from('conversaciones').insert({ workspace_id: sol.id, canal: 'whatsapp', cuenta: cuentaClave, contacto_ref: '+5492494114455', contact_id: c.id, externa_id: `conv-b17bis-${randomBytes(4).toString('hex')}`, ultimo_entrante_at: new Date().toISOString() });
    const t = await turno({ inicio: new Date(Date.now() + 20 * HORA_MS).toISOString(), estado: 'pending_confirmation', contacto: c.id, nombre: c.name });
    const { data: w } = await db.from('workspaces').select('*').eq('id', sol.id).single();
    const { data: full } = await db.from('appointments').select('*, service:services(name), contact:contacts(name, phone, email)').eq('id', t.id).single();
    assert.equal(await mandarRecordatorio(full, w), 'whatsapp');
    const { data: msgs } = await db.from('mensajes').select('body').eq('workspace_id', sol.id).eq('contact_id', c.id).eq('direction', 'outbound');
    const texto = msgs.map((m) => m.body).join('\n');
    assert.match(texto, /Todavía falta que te lo confirmemos/);
    assert.doesNotMatch(texto, /Te esperamos/);
  });

  it('confirmado, sin charla en 24 h y con "recordatorio_turno" sin aprobar: no manda la plantilla, se explica (05/10)', async () => {
    const { mandarRecordatorio, porQueSinPlantilla } = await import('../src/services/recordatorio-turnos.js');
    const { _enviadosSimulados, _plantillasSimuladas } = await import('../src/lib/zernio.js');
    const p = _plantillasSimuladas().find((x) => x.name === 'recordatorio_turno');
    p.status = 'PENDING';
    try {
      const c = await contacto('Confirmado Sin Plantilla', '+5492494130077');
      const t = await turno({ inicio: new Date(Date.now() + 20 * HORA_MS).toISOString(), estado: 'confirmed', contacto: c.id, nombre: c.name });
      const { data: w } = await db.from('workspaces').select('*').eq('id', sol.id).single();
      const { data: full } = await db.from('appointments').select('*, service:services(name, cupo), contact:contacts(name, phone, email)').eq('id', t.id).single();
      const antes = _enviadosSimulados().length;
      assert.equal(await mandarRecordatorio(full, w), 'sin_plantilla');
      assert.equal(_enviadosSimulados().length, antes, 'no intentó mandar nada');
      assert.match(porQueSinPlantilla(full), /"Recordatorio de turno" todavía no está aprobada/);
      // Aprobada: sale la plantilla
      p.status = 'APPROVED';
      assert.equal(await mandarRecordatorio(full, w), 'whatsapp');
      assert.ok(_enviadosSimulados().slice(antes).some((e) => e.templateName === 'recordatorio_turno' || JSON.stringify(e).includes('recordatorio_turno')));
    } finally {
      p.status = 'APPROVED';
    }
  });

  it('confirmado y con charla en las 24 h: sale texto común, sin gastar la plantilla', async () => {
    const { mandarRecordatorio } = await import('../src/services/recordatorio-turnos.js');
    const c = await contacto('Confirmado Charla', '+5492494130088');
    await db.from('conversaciones').insert({ workspace_id: sol.id, canal: 'whatsapp', cuenta: cuentaClave, contacto_ref: '+5492494130088', contact_id: c.id, externa_id: `conv-b17bis-${randomBytes(4).toString('hex')}`, ultimo_entrante_at: new Date().toISOString() });
    const t = await turno({ inicio: new Date(Date.now() + 20 * HORA_MS).toISOString(), estado: 'confirmed', contacto: c.id, nombre: c.name });
    const { data: w } = await db.from('workspaces').select('*').eq('id', sol.id).single();
    const { data: full } = await db.from('appointments').select('*, service:services(name, cupo), contact:contacts(name, phone, email)').eq('id', t.id).single();
    assert.equal(await mandarRecordatorio(full, w), 'whatsapp');
    const { data: msgs } = await db.from('mensajes').select('type, body').eq('workspace_id', sol.id).eq('contact_id', c.id).eq('direction', 'outbound');
    assert.deepEqual(msgs.map((m) => m.type), ['text']);
    assert.match(msgs[0].body, /Te esperamos/);
  });

  it('la plantilla nueva está en el catálogo y cumple las reglas de Meta', async () => {
    const { CATALOGO, revisarTexto } = await import('../src/services/plantillas-whatsapp.js');
    const p = CATALOGO.find((x) => x.nombre === 'recordatorio_turno_pendiente');
    assert.ok(p);
    assert.equal(p.categoria, 'UTILITY');
    assert.doesNotMatch(p.texto, /Te esperamos/);
    assert.equal(revisarTexto(p.texto, p.ejemplos), null);
  });
});

describe('AU-51 y AU-52 · leídos por persona', () => {
  it('cerrar la campana marca leídos solo para quien los vio', async () => {
    const { avisar } = await import('../src/services/notificaciones.js');
    await avisar({ workspaceId: sol.id, tipo: 'turno', titulo: 'Aviso B17bis para leer' });
    const antes = await call('GET', '/api/notificaciones', { as: admin });
    assert.ok(antes.body.avisos.some((x) => x.titulo === 'Aviso B17bis para leer' && !x.leida_at));
    assert.equal((await call('POST', '/api/notificaciones/leidas', { as: duena, body: {} })).status, 200);
    const d = await call('GET', '/api/notificaciones', { as: duena });
    assert.ok(d.body.avisos.find((x) => x.titulo === 'Aviso B17bis para leer').leida_at, 'para la dueña, leído');
    const ad = await call('GET', '/api/notificaciones', { as: admin });
    assert.equal(ad.body.avisos.find((x) => x.titulo === 'Aviso B17bis para leer').leida_at, null, 'para el resto sigue sin leer');
    assert.ok(ad.body.sin_leer >= 1);
  });

  it('"Listo, ya los vi" deja de contar solo para quien lo tocó; abrirlo lo da por visto para todos', async () => {
    const r = await call('POST', `/api/public/turnos/${sol.slug}/${corte.slug}`, { body: { inicio: a(enDias(6), '15:00'), nombre: 'Entra Nueva', telefono: '249 411 7788' }, headers: { 'x-forwarded-for': ip() } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const cuantos = async (as) => (await call('GET', '/api/turnos/nuevos', { as })).body;
    assert.ok((await cuantos(duena)).items.some((x) => x.nombre === 'Entra Nueva'));
    assert.equal((await call('POST', '/api/turnos/nuevos/visto', { as: duena, body: {} })).status, 200);
    assert.ok(!(await cuantos(duena)).items.some((x) => x.nombre === 'Entra Nueva'), 'la dueña ya lo vio');
    const delAdmin = await cuantos(admin);
    const item = delAdmin.items.find((x) => x.nombre === 'Entra Nueva');
    assert.ok(item, 'al admin le sigue contando');
    await call('POST', '/api/turnos/nuevos/visto', { as: admin, body: { ids: [item.id] } });
    const { data } = await db.from('appointments').select('visto_at').eq('id', item.id).single();
    assert.ok(data.visto_at, 'abrirlo lo da por visto para todos');
  });
});

describe('AU-54 · la confirmación automática que falla queda a la vista', () => {
  it('confirmarle por WhatsApp a quien escribió, sin ventana de 24 h: no sale y el turno lo dice', async () => {
    const { confirmarSiEscribio } = await import('../src/services/reserva-whatsapp.js');
    const c = await contacto('Sin Ventana', '+5492494119900');
    const { data: conv } = await db.from('conversaciones').insert({ workspace_id: sol.id, canal: 'whatsapp', cuenta: cuentaClave, contacto_ref: '+5492494119900', contact_id: c.id, ultimo_entrante_at: new Date(Date.now() - 3 * DIA_MS).toISOString() }).select('id').single();
    const t = await turno({ inicio: new Date(Date.now() + 3 * DIA_MS).toISOString(), contacto: c.id, nombre: c.name, extra: { conversacion_id: conv.id, contact_phone_snapshot: '+5492494119900' } });
    const { data: w } = await db.from('workspaces').select('*').eq('id', sol.id).single();
    const r = await confirmarSiEscribio({ w, tabla: 'appointments', id: t.id });
    assert.equal(r.enviado, false);
    const ver = await call('GET', `/api/turnos?contacto=${c.id}`, { as: duena });
    assert.match(ver.body.turnos[0].aviso_fallo, /24 horas/, 'se ve por qué no salió');
  });
});
