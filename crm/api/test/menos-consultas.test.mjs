// Menos consultas a la base (PENDIENTES §5 ter, migración 0070), contra la base
// de desarrollo: Contactos y Chats de a páginas con búsqueda y filtros en el
// servidor, la charla abierta que trae solo lo nuevo, Super Admin con el
// consumo de todas las empresas en una consulta y el Laboratorio agrupado.
import { randomBytes } from 'node:crypto';
process.env.SUPER_ADMIN_UID = `test-super-${randomBytes(4).toString('hex')}`;
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

const { supabase } = await import('../src/db.js');
const { revisarAprendizajes } = await import('../src/services/aprender-charlas.js');

const maxi = { uid: process.env.SUPER_ADMIN_UID, email: `${process.env.SUPER_ADMIN_UID}@test.halyon` };
let ws;
let duena;
let vendedor;

async function insertar(tabla, filas) {
  for (let i = 0; i < filas.length; i += 500) {
    const { error } = await db.from(tabla).insert(filas.slice(i, i + 500));
    if (error) throw error;
  }
}

before(async () => {
  ws = await createWorkspace({ name: 'Menos consultas', members: [{ role: 'owner' }, { role: 'vendedor' }], extra: { ai_features_enabled: true, config: { equipo: { vendedor_ve: 'lo_suyo' } } } });
  [duena, vendedor] = ws.users;
  // 120 contactos, del más nuevo (0) al más viejo (119)
  await insertar(
    'contacts',
    Array.from({ length: 120 }, (_, i) => ({
      workspace_id: ws.id,
      name: i === 7 ? 'Ana Pérez' : `Contacto ${i}`,
      phone: `+54924940${String(i).padStart(5, '0')}`,
      rubro: i % 2 ? 'Estética' : null,
      source: i % 3 ? 'whatsapp' : 'instagram',
      created_at: new Date(Date.now() - i * 60_000).toISOString(),
    })),
  );
  // Un repetido por teléfono
  await db.from('contacts').insert({ workspace_id: ws.id, name: 'Ana repetida', phone: '+5492494000007', created_at: new Date(Date.now() - 999 * 60_000).toISOString() });
  // 60 charlas, la 0 la más reciente
  await insertar(
    'mensajes',
    Array.from({ length: 60 }, (_, i) => ({
      workspace_id: ws.id,
      channel: 'whatsapp',
      direction: 'inbound',
      waba_phone: 'wa-menos',
      contact_phone: `+5491100${String(i).padStart(5, '0')}`,
      type: 'text',
      body: `Hola ${i}`,
      raw: { relleno: 'x'.repeat(500) },
      sent_at: new Date(Date.now() - i * 60_000).toISOString(),
    })),
  );
});

after(async () => {
  await cleanup();
  await stopApi();
});

describe('Contactos de a 50, con búsqueda y filtros en el servidor', () => {
  it('pagina sin repetir ni saltear, con el total y lo que llena los filtros en la primera', async () => {
    const vistos = [];
    let desde = 0;
    let primera;
    for (;;) {
      const r = await call('GET', `/api/contacts?limite=50${desde ? `&desde=${desde}` : ''}`, { as: duena });
      assert.equal(r.status, 200, JSON.stringify(r.body));
      primera ??= r.body;
      vistos.push(...r.body.contacts.map((c) => c.name));
      if (r.body.siguiente === null) break;
      desde = r.body.siguiente;
    }
    assert.equal(primera.contacts.length, 50);
    assert.equal(primera.total, 121);
    assert.equal(primera.total_todos, 121);
    assert.deepEqual(primera.rubros, ['Estética']);
    assert.deepEqual(primera.canales.sort(), ['instagram', 'whatsapp']);
    assert.equal(vistos.length, 121);
    assert.equal(new Set(vistos).size, 121);
    assert.equal(vistos[0], 'Contacto 0', 'los más nuevos primero');
    assert.equal(primera.contacts[0].notes, undefined, 'solo lo que se muestra');
    assert.equal(primera.contacts[0].custom_fields, undefined);
  });

  it('busca sin acentos y por los dígitos del teléfono; filtra por canal y rubro', async () => {
    const r = await call('GET', '/api/contacts?limite=50&q=perez', { as: duena });
    assert.deepEqual(r.body.contacts.map((c) => c.name), ['Ana Pérez']);
    const tel = await call('GET', '/api/contacts?limite=50&q=4000007', { as: duena });
    assert.deepEqual(tel.body.contacts.map((c) => c.name).sort(), ['Ana Pérez', 'Ana repetida']);
    const ig = await call('GET', '/api/contacts?limite=50&canal=instagram&rubro=Est%C3%A9tica', { as: duena });
    assert.ok(ig.body.total > 0);
    assert.ok(ig.body.contacts.every((c) => c.source === 'instagram' && c.rubro === 'Estética'));
  });

  it('los repetidos salen de la base, igual que antes', async () => {
    const r = await call('GET', '/api/contacts/duplicados', { as: duena });
    assert.equal(r.status, 200);
    const g = r.body.grupos.find((x) => x.contactos.some((c) => c.name === 'Ana Pérez'));
    assert.equal(g.motivo, 'Mismo teléfono');
    assert.deepEqual(g.contactos.map((c) => c.name), ['Ana repetida', 'Ana Pérez'], 'el más viejo primero');
  });

  it('para elegir en un formulario: todos, livianos', async () => {
    const r = await call('GET', '/api/contacts?para=elegir', { as: duena });
    assert.equal(r.body.contacts.length, 121);
    assert.equal(r.body.contacts[0].leads, undefined);
    assert.ok(r.body.contacts[0].name && 'phone' in r.body.contacts[0]);
  });

  it('la app de antes (sin ?limite) sigue recibiendo la lista entera con sus oportunidades', async () => {
    const r = await call('GET', '/api/contacts', { as: duena });
    assert.equal(r.body.contacts.length, 121);
    assert.ok(Array.isArray(r.body.contacts[0].leads));
  });
});

describe('Chats de a 50 con "cargar más"', () => {
  it('trae 50, avisa que hay más y la segunda página completa sin repetir', async () => {
    const p1 = await call('GET', '/api/conversaciones?filtro=abiertas&grupo=chats&limite=50', { as: duena });
    assert.equal(p1.status, 200, JSON.stringify(p1.body));
    assert.equal(p1.body.conversaciones.length, 50);
    assert.equal(p1.body.hay_mas, true);
    assert.equal(p1.body.siguiente, 50);
    assert.equal(p1.body.conversaciones[0].contacto_ref, '+549110000000');
    assert.ok('ventana_abierta' in p1.body.conversaciones[0]);
    const p2 = await call('GET', '/api/conversaciones?filtro=abiertas&grupo=chats&limite=50&desde=50', { as: duena });
    assert.equal(p2.body.conversaciones.length, 10);
    assert.equal(p2.body.hay_mas, false);
    const todas = [...p1.body.conversaciones, ...p2.body.conversaciones].map((c) => c.id);
    assert.equal(new Set(todas).size, 60);
  });

  it('la búsqueda mira todas las charlas, no solo las primeras', async () => {
    const r = await call('GET', '/api/conversaciones?filtro=abiertas&grupo=chats&limite=50&q=Hola%2059', { as: duena });
    assert.deepEqual(r.body.conversaciones.map((c) => c.ultimo_mensaje_texto), ['Hola 59']);
  });

  it('"Mías" y "solo lo suyo" en el servidor', async () => {
    const { data: una } = await db.from('conversaciones').select('id').eq('workspace_id', ws.id).eq('contacto_ref', '+549110000059').single();
    const { data: otra } = await db.from('conversaciones').select('id').eq('workspace_id', ws.id).eq('contacto_ref', '+549110000058').single();
    await db.from('conversaciones').update({ asignada_a: vendedor.memberId }).eq('id', una.id);
    await db.from('conversaciones').update({ asignada_a: duena.memberId }).eq('id', otra.id);
    const mias = await call('GET', '/api/conversaciones?filtro=mias&grupo=chats&limite=50', { as: vendedor });
    assert.deepEqual(mias.body.conversaciones.map((c) => c.id), [una.id]);
    const suyas = [];
    for (let desde = 0; ; ) {
      const r = await call('GET', `/api/conversaciones?filtro=abiertas&grupo=chats&limite=50&desde=${desde}`, { as: vendedor });
      suyas.push(...r.body.conversaciones.map((c) => c.id));
      if (!r.body.hay_mas) break;
      desde = r.body.siguiente;
    }
    assert.equal(suyas.length, 59, 'la de la dueña no la ve');
    assert.ok(!suyas.includes(otra.id));
  });
});

describe('La charla abierta trae solo lo nuevo (?despues=)', () => {
  it('mensajes nuevos y cambiados, los borrados aparte, sin el raw entero ni notas', async () => {
    const { data: conv } = await db.from('conversaciones').select('id').eq('workspace_id', ws.id).eq('contacto_ref', '+549110000000').single();
    const entera = await call('GET', `/api/conversaciones/${conv.id}`, { as: duena });
    assert.equal(entera.status, 200);
    assert.ok(entera.body.hasta, 'trae desde cuándo pedir lo nuevo');
    assert.equal(JSON.stringify(entera.body).includes('relleno'), false, 'sin el raw entero');
    const [primero] = entera.body.mensajes;

    // Pasa el margen: lo de antes no vuelve
    await new Promise((ok) => setTimeout(ok, 50));
    const { data: nuevo } = await db
      .from('mensajes')
      .insert({ workspace_id: ws.id, channel: 'whatsapp', direction: 'inbound', waba_phone: 'wa-menos', contact_phone: '+549110000000', type: 'text', body: 'Nuevo', raw: { relleno: 'y'.repeat(500) }, sent_at: new Date().toISOString() })
      .select('id')
      .single();
    const { data: otro } = await db
      .from('mensajes')
      .insert({ workspace_id: ws.id, channel: 'whatsapp', direction: 'outbound', waba_phone: 'wa-menos', contact_phone: '+549110000000', type: 'text', body: 'Para borrar', sent_by: `miembro:${duena.memberId}`, sent_at: new Date().toISOString() })
      .select('id')
      .single();
    await db.from('mensajes').update({ deleted_at: new Date().toISOString() }).eq('id', otro.id);
    await db.from('mensajes').update({ status: 'read' }).eq('id', primero.id);

    const r = await call('GET', `/api/conversaciones/${conv.id}?despues=${encodeURIComponent(entera.body.hasta)}`, { as: duena });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.novedades, true);
    assert.equal(r.body.completo, true);
    const ids = r.body.mensajes.map((m) => m.id);
    assert.ok(ids.includes(nuevo.id), 'el nuevo');
    assert.equal(r.body.mensajes.find((m) => m.id === primero.id)?.status, 'read', 'el que cambió de estado');
    assert.ok(!ids.includes(otro.id));
    assert.deepEqual(r.body.borrados, [otro.id]);
    assert.equal(r.body.notas, undefined);
    assert.equal(r.body.oportunidades, undefined);
    assert.equal(JSON.stringify(r.body).includes('relleno'), false);
    assert.ok(r.body.hasta >= entera.body.hasta);

    // Sin cambios: vuelve lo del margen nada más (la app no lo duplica)
    const otraVez = await call('GET', `/api/conversaciones/${conv.id}?despues=${encodeURIComponent(r.body.hasta)}`, { as: duena });
    assert.ok(otraVez.body.mensajes.length <= r.body.mensajes.length);
  });

  it('quien no ve la charla tampoco recibe sus novedades', async () => {
    const { data: ajena } = await db.from('conversaciones').select('id').eq('workspace_id', ws.id).eq('contacto_ref', '+549110000058').single();
    const r = await call('GET', `/api/conversaciones/${ajena.id}?despues=${encodeURIComponent(new Date(0).toISOString())}`, { as: vendedor });
    assert.equal(r.status, 404);
  });
});

describe('Super Admin → Empresas: el consumo de todas en una consulta', () => {
  it('cuenta lo del mes de cada empresa como antes', async () => {
    const r = await call('GET', '/api/super/empresas', { as: maxi });
    assert.equal(r.status, 200, JSON.stringify(r.body).slice(0, 300));
    const e = r.body.empresas.find((x) => x.id === ws.id);
    assert.equal(e.mes.mensajes_recibidos, 61);
    assert.equal(e.mes.mensajes_enviados, 1);
    assert.equal(e.mes.mensajes_bot, 0);
    assert.equal(typeof e.mes.ia_usd, 'number');
    const detalle = await call('GET', `/api/super/empresas/${ws.id}`, { as: maxi });
    assert.equal(detalle.status, 200);
  });
});

describe('Laboratorio: una consulta para todas las empresas', () => {
  it('encola solo las que tienen 5 respuestas del equipo, sin una consulta por empresa', async () => {
    await insertar(
      'mensajes',
      Array.from({ length: 5 }, (_, i) => ({ workspace_id: ws.id, channel: 'whatsapp', direction: 'outbound', waba_phone: 'wa-menos', contact_phone: '+549110000001', type: 'text', body: `Respuesta ${i}`, sent_by: `miembro:${duena.memberId}`, sent_at: new Date().toISOString() })),
    );
    // No se encola de verdad (un procesador de desarrollo lo haría con la IA): se anota
    const encolados = [];
    const conteos = [];
    const original = supabase.from.bind(supabase);
    supabase.from = (tabla) => {
      if (tabla === 'trabajos') return { upsert: async (fila) => (encolados.push(fila), { error: null }) };
      if (tabla === 'mensajes') conteos.push(tabla);
      return original(tabla);
    };
    try {
      await revisarAprendizajes();
    } finally {
      supabase.from = original;
    }
    assert.ok(encolados.some((t) => t.workspace_id === ws.id && t.tipo === 'aprender_charlas'));
    assert.equal(conteos.length, 0, 'sin contar empresa por empresa');
  });
});
