// Bloque 13 de la etapa 5 · Arreglos rápidos.
//  F1  Pipo contesta sobre los turnos por confirmar ("mi día" los trae), con
//      los mismos recortes de secciones que la pantalla de Hoy.
//  F2  Un solo texto para "cómo prender la IA": Configuración → Automatizaciones.
//  T8  Una gift card usada queda usada: no se usa dos veces, ni a la vez.
//  PP4 Una inmobiliaria no hereda las etapas de agencia web; sus estados son
//      internos y no salen en el link público.
//  PR1 El link de un producto se manda a una charla por el mismo camino que
//      el chat (Zernio simulado: no sale nada).
process.env.ZERNIO_MODE = 'simulado';
process.env.IA_MODE = 'simulado';

import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

const { _simularZernio, _enviadosSimulados } = await import('../src/lib/zernio.js');
const { miDia } = await import('../src/services/asistente.js');
const { perfilDe } = await import('../src/services/plantillas.js');
const { IA_APAGADA } = await import('../src/services/ia.js');

const HORA = 3_600_000;
const creadas = [];
const empresa = async (opciones) => {
  const w = await createWorkspace(opciones);
  creadas.push(w.id);
  return w;
};

before(() => _simularZernio());

after(async () => {
  for (const id of creadas) {
    for (const t of ['gift_card_movimientos', 'gift_cards', 'appointments', 'services', 'staff_members', 'products', 'ai_settings', 'cuentas_canal', 'actividad']) {
      await db.from(t).delete().eq('workspace_id', id);
    }
  }
  await cleanup();
  await stopApi();
});

// ═════════════════════════════════════════════════════════════════════════
describe('F1 · Pipo y los turnos por confirmar', () => {
  let pelu;
  let recepcion;
  let cadete;
  let rolSinTurnos;

  before(async () => {
    pelu = await empresa({
      name: 'Pelu B13',
      members: [{ role: 'owner', name: 'Dueña' }, { role: 'vendedor', name: 'Recepción' }, { role: 'vendedor', name: 'Cadete' }],
      extra: { plantillas: ['turnos'], sales_enabled: false, appointments_enabled: true, primary_module: 'appointments', ai_features_enabled: true },
    });
    [, recepcion, cadete] = pelu.users;
    const { data: s } = await db.from('services').insert({ workspace_id: pelu.id, name: 'Corte', slug: 'corte', duration_minutes: 30, price: 8000, currency: 'ARS', active: true }).select('id').single();
    const { data: c } = await db.from('contacts').insert({ workspace_id: pelu.id, name: 'Martina Zqx', phone: '+5491100002222' }).select('id').single();
    const ini = new Date(Date.now() + 26 * HORA);
    const { error } = await db.from('appointments').insert([
      { workspace_id: pelu.id, service_id: s.id, contact_id: c.id, contact_name_snapshot: 'Martina Zqx', start_at: ini.toISOString(), end_at: new Date(ini.getTime() + HORA / 2).toISOString(), status: 'pending_confirmation', source: 'whatsapp' },
      { workspace_id: pelu.id, service_id: s.id, contact_name_snapshot: 'Ya confirmada', start_at: new Date(ini.getTime() + 2 * HORA).toISOString(), end_at: new Date(ini.getTime() + 2.5 * HORA).toISOString(), status: 'confirmed', source: 'manual' },
    ]);
    assert.equal(error, null, JSON.stringify(error));
    // Un rol propio que no ve Turnos
    const r = await call('POST', '/api/roles', { as: pelu.users[0], body: { nombre: 'Sin turnos', base: 'vendedor', secciones: { turnos: 'no' } } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    rolSinTurnos = r.body.rol.id;
    await db.from('team_members').update({ rol_personalizado: rolSinTurnos }).eq('id', cadete.memberId);
  });

  it('"mi día" trae los turnos por confirmar, con quién y cuándo', async () => {
    const d = await miDia(pelu.id, { uid: recepcion.uid, memberId: recepcion.memberId, workspaceId: pelu.id, role: 'vendedor', roles: ['vendedor'] });
    assert.ok(d.turnos_por_confirmar, JSON.stringify(d));
    assert.equal(d.turnos_por_confirmar.cantidad, 1);
    assert.equal(d.turnos_por_confirmar.proximos[0].cliente, 'Martina Zqx');
    assert.equal(d.turnos_por_confirmar.proximos[0].servicio, 'Corte');
    assert.equal(d.turnos_por_confirmar.proximos[0].estado, 'por confirmar');
    assert.doesNotMatch(JSON.stringify(d), /8000|\+549/, 'sin precios ni teléfonos');
  });

  it('Pipo lo contesta cuando se lo preguntan', async () => {
    const r = await call('POST', '/api/asistente', { as: recepcion, body: { mensajes: [{ rol: 'usuario', texto: '¿Qué turnos tengo que confirmar?' }] } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.match(r.body.texto, /1 turno por confirmar/);
    assert.match(r.body.texto, /Martina Zqx/);
  });

  it('a un rol sin Turnos, Pipo no le cuenta los turnos', async () => {
    const d = await miDia(pelu.id, { uid: cadete.uid, memberId: cadete.memberId, workspaceId: pelu.id, role: 'vendedor', roles: ['vendedor'], rolPersonalizado: rolSinTurnos });
    assert.equal(d.turnos_por_confirmar, undefined);
    assert.equal(d.turnos_hoy, undefined);
    assert.doesNotMatch(JSON.stringify(d), /Zqx/);
  });

  it('una empresa que no da turnos no recibe la sección', async () => {
    const ventas = await empresa({ name: 'Ventas B13', extra: { plantillas: ['ventas'] } });
    const u = ventas.users[0];
    const d = await miDia(ventas.id, { uid: u.uid, memberId: u.memberId, workspaceId: ventas.id, role: 'owner', roles: ['owner'] });
    assert.equal(d.turnos_por_confirmar, undefined);
  });
});

// ═════════════════════════════════════════════════════════════════════════
describe('F2 · un solo texto para prender la IA', () => {
  it('con la IA apagada, Pipo y las herramientas dicen dónde se prende de verdad', async () => {
    const w = await empresa({ name: 'Sin IA B13', extra: { ai_features_enabled: false } });
    const r = await call('POST', '/api/asistente', { as: w.users[0], body: { mensajes: [{ rol: 'usuario', texto: 'hola' }] } });
    assert.equal(r.status, 409);
    assert.equal(r.body.error, IA_APAGADA);
    assert.match(IA_APAGADA, /Configuración → Automatizaciones/);
  });

  it('en la API no queda ningún "Configuración → IA"', () => {
    const dir = fileURLToPath(new URL('../src/', import.meta.url));
    const archivos = [];
    const recorrer = (d) => {
      for (const e of readdirSync(d, { withFileTypes: true })) {
        if (e.isDirectory()) recorrer(join(d, e.name));
        else if (e.name.endsWith('.js')) archivos.push(join(d, e.name));
      }
    };
    recorrer(dir);
    const con = archivos.filter((a) => /Configuración → IA\b/.test(readFileSync(a, 'utf8')));
    assert.deepEqual(con, []);
  });
});

// ═════════════════════════════════════════════════════════════════════════
describe('T8 · la gift card usada no se usa dos veces', () => {
  let w;
  let yo;
  before(async () => {
    w = await empresa({
      name: 'Gift B13',
      members: [{ role: 'owner' }, { role: 'vendedor' }],
      extra: { plantillas: ['turnos'], sales_enabled: false, appointments_enabled: true, primary_module: 'appointments', config: { fidelidad: { activa: true, gift_cards: true } } },
    });
    yo = w.users[1];
  });

  it('por un servicio: dos usos a la vez, uno solo pasa y queda un solo movimiento', async () => {
    const g = await call('POST', '/api/turnos/fidelidad/gift-cards', { as: yo, body: { concepto: 'Un corte', para_nombre: 'Luz' } });
    assert.equal(g.status, 201, JSON.stringify(g.body));
    const id = g.body.gift_card.id;
    const juntos = await Promise.all([1, 2, 3].map(() => call('POST', `/api/turnos/fidelidad/gift-cards/${id}/usar`, { as: yo, body: {} })));
    assert.deepEqual(juntos.map((r) => r.status).sort(), [200, 409, 409]);
    const { count } = await db.from('gift_card_movimientos').select('id', { count: 'exact', head: true }).eq('gift_card_id', id);
    assert.equal(count, 1, 'se registró un solo uso');
    const b = await call('GET', `/api/turnos/fidelidad/gift-cards/buscar?codigo=${encodeURIComponent(g.body.gift_card.codigo)}`, { as: yo });
    assert.equal(b.body.gift_card.estado, 'usada', 'en el mostrador aparece como usada');
    assert.equal((await call('POST', `/api/turnos/fidelidad/gift-cards/${id}/usar`, { as: yo, body: {} })).status, 409, 'y después tampoco');
  });

  it('con monto: usarla entera dos veces a la vez descuenta una sola', async () => {
    const g = await call('POST', '/api/turnos/fidelidad/gift-cards', { as: yo, body: { monto: 5000 } });
    const id = g.body.gift_card.id;
    const juntos = await Promise.all([1, 2].map(() => call('POST', `/api/turnos/fidelidad/gift-cards/${id}/usar`, { as: yo, body: {} })));
    assert.deepEqual(juntos.map((r) => r.status).sort(), [200, 409]);
    const { data } = await db.from('gift_cards').select('saldo, estado').eq('id', id).single();
    assert.equal(Number(data.saldo), 0);
    assert.equal(data.estado, 'usada');
    const { data: movs } = await db.from('gift_card_movimientos').select('monto').eq('gift_card_id', id);
    assert.deepEqual(movs.map((m) => Number(m.monto)), [5000], 'se descontó una sola vez');
  });

  it('la página pública de la gift card la muestra usada', async () => {
    const g = await call('POST', '/api/turnos/fidelidad/gift-cards', { as: yo, body: { concepto: 'Un color' } });
    await call('POST', `/api/turnos/fidelidad/gift-cards/${g.body.gift_card.id}/usar`, { as: yo, body: {} });
    const token = g.body.gift_card.link.split('/regalo/')[1];
    const pub = await call('GET', `/api/public/regalo/${token}`);
    assert.equal(pub.status, 200, JSON.stringify(pub.body));
    assert.match(JSON.stringify(pub.body), /usada/);
  });
});

// ═════════════════════════════════════════════════════════════════════════
describe('PP4 · estados de la propiedad', () => {
  const AGENCIA = [
    { id: 'material', nombre: 'Juntando material', tipo: 'activa' },
    { id: 'diseno', nombre: 'Diseño', tipo: 'activa' },
    { id: 'desarrollo', nombre: 'Desarrollo', tipo: 'activa' },
    { id: 'publicado', nombre: 'Publicado', tipo: 'terminada' },
  ];

  it('la plantilla inmobiliaria trae sus estados provisorios', () => {
    const ids = perfilDe({ plantillas: ['inmobiliaria'] }).proyectos.etapas.map((e) => e.id);
    assert.deepEqual(ids, ['captacion', 'tasacion', 'publicada', 'reservada', 'cerrada', 'pausada']);
  });

  it('una inmobiliaria con etapas de agencia guardadas ve las de la propiedad', async () => {
    const inmo = await empresa({ name: 'Inmo B13', extra: { plantillas: ['inmobiliaria'], config: { proyectos: { etapas: AGENCIA } } } });
    const w = await call('GET', '/api/workspace', { as: inmo.users[0] });
    const nombres = w.body.workspace.proyectos.etapas.map((e) => e.nombre);
    assert.ok(!nombres.includes('Juntando material'), nombres.join(', '));
    assert.equal(nombres[0], 'En captación');
    const e = await call('GET', '/api/proyectos/etapas', { as: inmo.users[0] });
    assert.equal(e.body.etapas[0].id, 'captacion');
  });

  it('una agencia sigue con las suyas', () => {
    assert.equal(perfilDe({ plantillas: ['ventas'], config: { proyectos: { etapas: AGENCIA } } }).proyectos.etapas[0].nombre, 'Juntando material');
  });

  it('el link público de una propiedad no muestra sus estados', async () => {
    const inmo = await empresa({ name: 'Inmo link B13', extra: { plantillas: ['inmobiliaria'] } });
    const yo = inmo.users[0];
    const p = await call('POST', '/api/projects', { as: yo, body: { name: 'Casa en Centro', rubro_data: { operacion: 'venta', direccion: 'Pinto 100' } } });
    assert.equal(p.status, 201, JSON.stringify(p.body));
    await call('PATCH', `/api/projects/${p.body.project.id}`, { as: yo, body: { stage: 'reservada', share_campos: { propiedad: true } } });
    const token = (await call('POST', `/api/projects/${p.body.project.id}/share`, { as: yo })).body.share_token;
    const pub = await call('GET', `/api/public/projects/${token}`);
    assert.equal(pub.status, 200, JSON.stringify(pub.body));
    assert.equal(pub.body.project.stage, null);
    assert.deepEqual(pub.body.etapas, []);
    assert.doesNotMatch(JSON.stringify(pub.body), /Reservada|reservada|captaci/);
    assert.equal(pub.body.project.propiedad.direccion, 'Pinto 100', 'lo publicado sí sale');
  });
});

// ═════════════════════════════════════════════════════════════════════════
describe('PR1 · mandar el link de un producto a una charla', () => {
  it('el texto del producto sale por el mismo camino que el chat (simulado)', async () => {
    const w = await empresa({ name: 'Tienda B13', extra: { plantillas: ['ventas'], products_enabled: true } });
    const yo = w.users[0];
    const cuenta = randomUUID();
    await db.from('cuentas_canal').insert({ id: cuenta, workspace_id: w.id, canal: 'whatsapp', nombre: 'WhatsApp', clave: `cuenta:${cuenta}`, proveedor: 'zernio', proveedor_cuenta_id: 'acc-b13', estado: 'conectada' });
    const ahora = new Date().toISOString();
    const { data: conv } = await db
      .from('conversaciones')
      .insert({ workspace_id: w.id, canal: 'whatsapp', cuenta: `cuenta:${cuenta}`, contacto_ref: '+5491100003333', externa_id: 'conv-sim-b13', ultimo_entrante_at: ahora, ultimo_mensaje_at: ahora, ultimo_mensaje_direccion: 'inbound' })
      .select('id')
      .single();
    const p = await call('POST', '/api/products', { as: yo, body: { name: 'Mate de calabaza', precio: 12000, moneda: 'ARS', kind: 'fisico' } });
    assert.ok([200, 201].includes(p.status), JSON.stringify(p.body));
    const id = (p.body.product ?? p.body).id;
    const t = await call('GET', `/api/products/${id}/para-el-chat`, { as: yo });
    assert.equal(t.status, 200, JSON.stringify(t.body));
    assert.match(t.body.texto, /\/producto\/[a-f0-9]{32}/, 'el texto lleva el link del producto');
    const antes = _enviadosSimulados().length;
    const m = await call('POST', `/api/conversaciones/${conv.id}/mensajes`, { as: yo, body: { texto: t.body.texto } });
    assert.equal(m.status, 201, JSON.stringify(m.body));
    assert.equal(_enviadosSimulados().length, antes + 1, 'salió por la capa de canales, simulada');
    assert.match(JSON.stringify(_enviadosSimulados().at(-1)), /producto/);
  });
});
