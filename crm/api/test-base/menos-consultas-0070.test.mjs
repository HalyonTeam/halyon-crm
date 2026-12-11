// 0070 · Menos consultas (PENDIENTES §5 ter): las funciones que resumen en la
// base lo que la API traía entero. Corren sobre una base descartable (PGlite)
// con todas las migraciones, dos veces (se pueden volver a correr).
import { before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { baseDescartable } from './base.mjs';

let db;
const W = '00000000-0000-0000-0000-000000000701';
const OTRA = '00000000-0000-0000-0000-000000000702';
const uno = async (sql, params = []) => (await db.query(sql, params)).rows[0];
const ids = {};
const hace = (dias) => new Date(Date.now() - dias * 86_400_000).toISOString();

before(async () => {
  db = await baseDescartable();
  // Se puede correr de nuevo sin errores
  await db.exec(readFileSync(fileURLToPath(new URL('../../db/migrations/0070_menos_consultas.sql', import.meta.url)), 'utf8'));
  await db.query(`insert into workspaces (id, name, slug) values ($1, 'Medir', 'medir-0070'), ($2, 'Otra', 'otra-0070')`, [W, OTRA]);
  ids.yo = (await uno(`insert into team_members (workspace_id, email, name, role) values ($1, 'yo@x.test', 'Yo', 'vendedor') returning id`, [W])).id;
  ids.otro = (await uno(`insert into team_members (workspace_id, email, name, role) values ($1, 'otro@x.test', 'Otro', 'vendedor') returning id`, [W])).id;
  const contacto = async (name, extra = {}, ws = W) => {
    const cols = ['workspace_id', 'name', ...Object.keys(extra)];
    const vals = [ws, name, ...Object.values(extra)];
    return (await uno(`insert into contacts (${cols.join(', ')}) values (${cols.map((_, i) => `$${i + 1}`).join(', ')}) returning id`, vals)).id;
  };
  ids.ana = await contacto('Ana Pérez', { company: 'Panadería Sol', phone: '+5492494111111', rubro: 'Gastronomía ', source: 'whatsapp', created_at: hace(5) });
  ids.jose = await contacto('José', { phone: '+549 249 411-1111', email: 'jose@x.test', source: 'instagram', created_at: hace(4) });
  ids.carla = await contacto('Carla', { email: 'JOSE@x.test', rubro: 'Estética', source: 'directo', created_at: hace(3), last_contacted_at: hace(10) });
  ids.dario = await contacto('Darío', { instagram: 'dario.ok', created_at: hace(2) });
  ids.borrado = await contacto('Borrado', { phone: '+5492494111111', deleted_at: hace(1), created_at: hace(1) });
  ids.ajeno = await contacto('Ana de otra empresa', { phone: '+5492494111111' }, OTRA);
  // Oportunidades: Ana abierta de otro (no la ve "solo lo suyo"), José abierta suya, Carla cerrada
  await db.query(`insert into leads (workspace_id, contact_id, title, assigned_to) values ($1, $2, 'De otro', $3)`, [W, ids.ana, ids.otro]);
  await db.query(`insert into leads (workspace_id, contact_id, title, assigned_to) values ($1, $2, 'Mía', $3)`, [W, ids.jose, ids.yo]);
  await db.query(`insert into leads (workspace_id, contact_id, title, cerrada_at) values ($1, $2, 'Cerrada', now())`, [W, ids.carla]);
  // Turnos: Ana con uno por venir; Carla vino hace 90 días; Darío vino hace 10
  await db.query(`insert into appointments (workspace_id, contact_id, start_at, end_at, status) values ($1, $2, now() + interval '2 days', now() + interval '2 days 1 hour', 'confirmed')`, [W, ids.ana]);
  await db.query(`insert into appointments (workspace_id, contact_id, start_at, end_at, status) values ($1, $2, $3, $3::timestamptz + interval '1 hour', 'completed')`, [W, ids.carla, hace(90)]);
  await db.query(`insert into appointments (workspace_id, contact_id, start_at, end_at, status) values ($1, $2, $3, $3::timestamptz + interval '1 hour', 'completed')`, [W, ids.dario, hace(10)]);
});

const pagina = async (args = {}) => {
  const a = { q: null, filtro: 'todos', canal: null, rubro: null, miembro: null, embudo: true, charlas: true, turnos: false, exportar: false, limite: 50, desde: 0, ...args };
  return (await uno(`select contactos_pagina($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) as r`, [W, a.q, a.filtro, a.canal, a.rubro, a.miembro, a.embudo, a.charlas, a.turnos, a.exportar, a.limite, a.desde])).r;
};
const nombres = (r) => r.filas.map((f) => f.name);

describe('contactos_pagina', () => {
  it('los más nuevos primero, sin borrados ni de otra empresa, con los resúmenes de la pantalla', async () => {
    const r = await pagina();
    assert.deepEqual(nombres(r), ['Darío', 'Carla', 'José', 'Ana Pérez']);
    assert.equal(r.total, 4);
    assert.equal(r.total_todos, 4);
    assert.deepEqual(r.rubros, ['Estética', 'Gastronomía']);
    assert.deepEqual(r.canales, ['instagram', 'whatsapp']);
    assert.equal(nombres(r).includes('Borrado'), false);
    assert.equal('notes' in r.filas[0], false, 'las notas solo al exportar');
  });

  it('de a páginas: la segunda no repite y no trae los resúmenes', async () => {
    const r1 = await pagina({ limite: 2 });
    const r2 = await pagina({ limite: 2, desde: 2 });
    assert.deepEqual([...nombres(r1), ...nombres(r2)], ['Darío', 'Carla', 'José', 'Ana Pérez']);
    assert.equal(r2.total, 4);
    assert.equal(r2.total_todos, undefined);
  });

  it('busca sin acentos ni mayúsculas, por negocio, mail, Instagram y por los dígitos del teléfono', async () => {
    assert.deepEqual(nombres(await pagina({ q: 'perez' })), ['Ana Pérez']);
    assert.deepEqual(nombres(await pagina({ q: 'PANADERÍA' })), ['Ana Pérez']);
    assert.deepEqual(nombres(await pagina({ q: 'jose@' })), ['Carla', 'José']);
    assert.deepEqual(nombres(await pagina({ q: 'dario.ok' })), ['Darío']);
    assert.deepEqual(nombres(await pagina({ q: '411-1111' })), ['José', 'Ana Pérez']);
    assert.equal((await pagina({ q: '%' })).total, 0, 'el % no es comodín');
  });

  it('filtra por canal y por rubro (el rubro sin espacios de más)', async () => {
    assert.deepEqual(nombres(await pagina({ canal: 'instagram' })), ['José']);
    assert.deepEqual(nombres(await pagina({ rubro: 'Gastronomía' })), ['Ana Pérez']);
  });

  it('con y sin oportunidad abierta, con el criterio de "solo lo suyo"', async () => {
    assert.deepEqual(nombres(await pagina({ filtro: 'con' })), ['José', 'Ana Pérez']);
    assert.deepEqual(nombres(await pagina({ filtro: 'sin' })), ['Darío', 'Carla']);
    assert.deepEqual(nombres(await pagina({ filtro: 'con', miembro: ids.yo })), ['José']);
    const ana = (await pagina({ miembro: ids.yo })).filas.find((f) => f.name === 'Ana Pérez');
    assert.deepEqual(ana.leads, [], 'la oportunidad de otro no viaja');
    const r = await pagina({ embudo: false, filtro: 'con' });
    assert.equal(r.total, 0, 'sin Embudo, ninguno "con"');
    assert.ok((await pagina({ embudo: false })).filas.every((f) => f.leads.length === 0));
  });

  it('turnos: próximo, última visita, visitas y los filtros de un negocio de turnos', async () => {
    const r = await pagina({ turnos: true });
    const de = (n) => r.filas.find((f) => f.name === n).turnos;
    assert.ok(de('Ana Pérez').proximo);
    assert.equal(de('Carla').visitas, 1);
    assert.ok(de('Darío').ultima_visita);
    assert.deepEqual(nombres(await pagina({ filtro: 'proximo' })), ['Ana Pérez']);
    assert.deepEqual(nombres(await pagina({ filtro: 'hace_rato' })), ['Carla'], 'Darío vino hace 10 días');
  });

  it('último contacto: lo último entre la fecha cargada y sus charlas; sin Chats, solo la fecha', async () => {
    await db.query(`insert into conversaciones (workspace_id, cuenta, contacto_ref, contact_id, ultimo_mensaje_at) values ($1, 'wa', 'carla', $2, $3)`, [W, ids.carla, hace(1)]);
    const con = (await pagina()).filas.find((f) => f.name === 'Carla');
    const sin = (await pagina({ charlas: false })).filas.find((f) => f.name === 'Carla');
    assert.ok(new Date(con.ultimo_contacto_at) > new Date(hace(2)));
    assert.ok(new Date(sin.ultimo_contacto_at) < new Date(hace(9)));
    await db.query(`delete from conversaciones where contacto_ref = 'carla'`);
  });

  it('exportar suma las notas', async () => {
    assert.ok('notes' in (await pagina({ exportar: true })).filas[0]);
  });
});

describe('contactos_duplicados', () => {
  it('agrupa por teléfono (últimos 10 dígitos) y por mail, sin borrados ni otra empresa', async () => {
    const grupos = (await uno(`select contactos_duplicados($1) as r`, [W])).r;
    const resumen = grupos.map((g) => [g.motivo, g.contactos.map((c) => c.name)]);
    assert.deepEqual(resumen, [
      ['Mismo teléfono', ['Ana Pérez', 'José']],
      ['Mismo mail', ['José', 'Carla']],
    ]);
  });
});

describe('charlas_pagina', () => {
  before(async () => {
    const charla = async (ref, extra = {}) => {
      const cols = ['workspace_id', 'cuenta', 'contacto_ref', ...Object.keys(extra)];
      const vals = [W, 'wa-1', ref, ...Object.values(extra)];
      return (await uno(`insert into conversaciones (${cols.join(', ')}) values (${cols.map((_, i) => `$${i + 1}`).join(', ')}) returning id`, vals)).id;
    };
    ids.c1 = await charla('+1', { contact_id: ids.ana, ultimo_mensaje_at: hace(0.1), no_leidos: 2, ultimo_mensaje_texto: 'Quiero un turno' });
    ids.c2 = await charla('+2', { contact_id: ids.jose, ultimo_mensaje_at: hace(0.2), asignada_a: ids.yo, ultimo_mensaje_direccion: 'inbound' });
    ids.c3 = await charla('+3', { ultimo_mensaje_at: hace(0.3), asignada_a: ids.otro, derivada: true });
    ids.c4 = await charla('ig:4', { canal: 'instagram', ultimo_mensaje_at: hace(0.4) });
    ids.c5 = await charla('+5', { ultimo_mensaje_at: hace(0.5), estado: 'archivada' });
  });
  const lista = async (args = {}) => {
    const a = { estado: 'abierta', filtro: 'abiertas', canales: null, cuenta: null, tema: null, q: null, yo: ids.yo, solo: null, embudo: true, limite: 50, desde: 0, ...args };
    return (await uno(`select charlas_pagina($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) as r`, [W, a.estado, a.filtro, a.canales, a.cuenta, a.tema, a.q, a.yo, a.solo, a.embudo, a.limite, a.desde])).r;
  };
  const refs = (r) => r.filas.map((f) => f.contacto_ref);

  it('en el orden de la bandeja, de a páginas y con "hay más"', async () => {
    assert.deepEqual(refs(await lista()), ['+1', '+2', '+3', 'ig:4']);
    const p1 = await lista({ limite: 3 });
    assert.deepEqual(refs(p1), ['+1', '+2', '+3']);
    assert.equal(p1.hay_mas, true);
    const p2 = await lista({ limite: 3, desde: 3 });
    assert.deepEqual(refs(p2), ['ig:4']);
    assert.equal(p2.hay_mas, false);
  });

  it('los filtros de la bandeja', async () => {
    assert.deepEqual(refs(await lista({ filtro: 'sin-leer' })), ['+1']);
    assert.deepEqual(refs(await lista({ filtro: 'sin-responder' })), ['+2', '+3']);
    assert.deepEqual(refs(await lista({ filtro: 'mias' })), ['+2']);
    assert.deepEqual(refs(await lista({ filtro: 'sin-asignar' })), ['+1', 'ig:4']);
    assert.deepEqual(refs(await lista({ filtro: 'derivadas' })), ['+3']);
    assert.deepEqual(refs(await lista({ filtro: 'archivadas', estado: 'archivada' })), ['+5']);
    assert.deepEqual(refs(await lista({ canales: ['instagram'] })), ['ig:4']);
    assert.deepEqual(refs(await lista({ filtro: 'con-oportunidad' })), ['+1', '+2']);
    assert.deepEqual(refs(await lista({ filtro: 'con-oportunidad', solo: ids.yo })), ['+2'], 'la oportunidad de otro no cuenta');
    assert.deepEqual(refs(await lista({ filtro: 'con-oportunidad', embudo: false })), []);
    assert.deepEqual(refs(await lista({ filtro: 'con-turno' })), ['+1']);
  });

  it('"solo lo suyo": las suyas y las de nadie', async () => {
    assert.deepEqual(refs(await lista({ solo: ids.yo })), ['+1', '+2', 'ig:4']);
  });

  it('busca por número, nombre, negocio y último mensaje', async () => {
    assert.deepEqual(refs(await lista({ q: 'panadería' })), ['+1']);
    assert.deepEqual(refs(await lista({ q: 'JOSÉ' })), ['+2']);
    assert.deepEqual(refs(await lista({ q: 'turno' })), ['+1']);
    assert.deepEqual(refs(await lista({ q: 'ig:' })), ['ig:4']);
  });

  it('cada fila trae el contacto, quién la tiene y la oportunidad abierta', async () => {
    const r = await lista();
    const f2 = r.filas.find((f) => f.contacto_ref === '+2');
    assert.equal(f2.contact.name, 'José');
    assert.equal(f2.asignada.name, 'Yo');
    assert.equal(f2.oportunidad.title, 'Mía');
    assert.equal(r.filas.find((f) => f.contacto_ref === 'ig:4').contact, null);
    assert.equal((await lista({ solo: ids.yo })).filas.find((f) => f.contacto_ref === '+1').oportunidad, null);
    assert.equal((await lista({ embudo: false })).filas.find((f) => f.contacto_ref === '+2').oportunidad, null);
  });
});

describe('super_consumo_empresas y respuestas_del_equipo', () => {
  it('cuenta por empresa en una sola consulta (las que no tienen nada, en cero)', async () => {
    const c = await uno(`select contact_phone from mensajes limit 0`);
    assert.equal(c, undefined);
    for (const [dir, by] of [['inbound', null], ['outbound', 'bot'], ['outbound', `miembro:${ids.yo}`], ['outbound', 'app']]) {
      await db.query(`insert into mensajes (workspace_id, direction, waba_phone, contact_phone, type, body, sent_by) values ($1, $2, 'wa-1', '+9', 'text', 'x', $3)`, [W, dir, by]);
    }
    await db.query(`insert into mensajes (workspace_id, direction, waba_phone, contact_phone, type, body, sent_by) values ($1, 'outbound', 'wa-1', '+9', 'template', 'x', 'app')`, [W]);
    const filas = (await db.query(`select * from super_consumo_empresas($1, now() - interval '1 day', now() + interval '1 minute')`, [[W, OTRA]])).rows;
    const w = filas.find((f) => f.workspace_id === W);
    assert.equal(Number(w.mensajes_recibidos), 1);
    assert.equal(Number(w.mensajes_enviados), 4);
    assert.equal(Number(w.mensajes_bot), 1);
    assert.equal(Number(w.turnos), 3);
    const o = filas.find((f) => f.workspace_id === OTRA);
    assert.equal(Number(o.mensajes_recibidos) + Number(o.turnos) + Number(o.ia_pedidos), 0);

    const resp = (await db.query(`select * from respuestas_del_equipo($1, $2)`, [[W, OTRA], [hace(1), hace(1)]])).rows;
    assert.deepEqual(resp.map((r) => [r.workspace_id, Number(r.cantidad)]), [[W, 2]], 'sin plantillas ni el agente; la que no tiene, no aparece');
    const nada = (await db.query(`select * from respuestas_del_equipo($1, $2)`, [[W], [new Date(Date.now() + 60_000).toISOString()]])).rows;
    assert.deepEqual(nada, [], 'desde su propia fecha');
  });
});
