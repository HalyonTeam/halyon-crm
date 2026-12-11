// Publicar la etapa 5 (pasada final de control): las migraciones 0042 a 0049
// sobre una base como la de producción (en la 0041) y con datos.
//  - Se aplican en orden, sin errores y sin perder ni cambiar lo que ya había.
//  - Se pueden correr dos veces (si una publicación se corta a la mitad).
//  - Mientras se publica, la API vieja (la de la 0041) sigue andando con la
//    base nueva: las funciones que cambiaron aceptan la llamada vieja.
//  - La API nueva necesita la base nueva (por eso: migraciones primero).
import { before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { aplicarMigraciones, baseDescartable, migraciones } from './base.mjs';

let db;
const W = '00000000-0000-0000-0000-0000000005a1';
const uno = async (sql, params = []) => (await db.query(sql, params)).rows[0];
const cuenta = async (tabla) => (await uno(`select count(*)::int as n from ${tabla}`)).n;
const ids = {};
let antes;

const TABLAS = ['workspaces', 'team_members', 'contacts', 'services', 'appointments', 'reservations', 'fidelidad_tarjetas', 'fidelidad_movimientos', 'gift_cards', 'gift_card_movimientos', 'agent_runs', 'registros', 'trabajos', 'notificaciones', 'conversaciones', 'cuentas_canal'];

before(async () => {
  db = await baseDescartable({ hasta: 41 });
  // Datos como los de producción, cargados con la estructura de la 0041
  await db.query(`insert into workspaces (id, name, slug) values ($1, 'Estudio', 'estudio-migra')`, [W]);
  ids.miembro = (await uno(`insert into team_members (workspace_id, email, name, role) values ($1, 'duena@x.test', 'Dueña', 'owner') returning id`, [W])).id;
  ids.ana = (await uno(`insert into contacts (workspace_id, name, phone) values ($1, 'Ana', '+5492494000000') returning id`, [W])).id;
  ids.clase = (await uno(`insert into services (workspace_id, name, slug, duration_minutes, cupo) values ($1, 'Yoga', 'yoga', 60, 2) returning id`, [W])).id;
  ids.corte = (await uno(`insert into services (workspace_id, name, slug, duration_minutes) values ($1, 'Corte', 'corte', 30) returning id`, [W])).id;
  // Una clase de 2 con una que ya vino y otra anotada, y un turno de uno
  ids.vino = (await uno(`insert into appointments (workspace_id, service_id, contact_id, start_at, end_at, status, source) values ($1, $2, $3, '2031-03-03 21:00+00', '2031-03-03 22:00+00', 'completed', 'manual') returning id`, [W, ids.clase, ids.ana])).id;
  await db.query(`insert into appointments (workspace_id, service_id, contact_name_snapshot, start_at, end_at, status, source) values ($1, $2, 'Beto', '2031-03-03 21:00+00', '2031-03-03 22:00+00', 'confirmed', 'web')`, [W, ids.clase]);
  await db.query(`insert into appointments (workspace_id, service_id, contact_id, start_at, end_at, status, source) values ($1, $2, $3, '2031-03-04 13:00+00', '2031-03-04 13:30+00', 'requested', 'web')`, [W, ids.corte, ids.ana]);
  await db.query(`insert into reservations (workspace_id, start_at, end_at, contact_name) values ($1, '2031-03-05 23:00+00', '2031-03-06 01:00+00', 'Carla')`, [W]);
  // Fidelización: una visita de ese turno y un canje; una gift card usada en parte
  ids.tarjeta = (await uno(`insert into fidelidad_tarjetas (workspace_id, contact_id) values ($1, $2) returning id`, [W, ids.ana])).id;
  await db.query(`select halyon_fidelidad_mover($1, $2, 1, 'visita', 'vino', $3, null, null)`, [ids.tarjeta, W, ids.vino]);
  await db.query(`select halyon_fidelidad_mover($1, $2, 4, 'ajuste', 'carga', null, null, null)`, [ids.tarjeta, W]);
  ids.gift = (await uno(`insert into gift_cards (workspace_id, codigo, monto, saldo) values ($1, 'GC-MIGRA', 100, 100) returning id`, [W])).id;
  await db.query(`select halyon_gift_card_usar($1, $2, 30, 'uso', null)`, [ids.gift, W]);
  // IA, registro, cola, avisos y canales
  await db.query(`select halyon_ia_reservar($1, now() - interval '1 day', 10, 0.01, 'bot', 'whatsapp', 'gpt-5.4-mini')`, [W]);
  await db.query(`insert into registros (email, nombre, negocio, plantilla) values ('nueva@x.test', 'Nueva', 'Su negocio', 'turnos')`);
  await db.query(`insert into trabajos (tipo, clave) values ('mensaje', 'migra-1')`);
  await db.query(`insert into notificaciones (workspace_id, tipo, titulo) values ($1, 'mensaje', 'Te escribieron')`, [W]);
  await db.query(`insert into conversaciones (workspace_id, cuenta, contacto_ref) values ($1, 'wa-1', '+5492494000000')`, [W]);
  await db.query(`insert into cuentas_canal (workspace_id, canal, nombre, clave, proveedor) values ($1, 'whatsapp', 'Turnos', 'wa-1', 'zernio')`, [W]);

  antes = {};
  for (const t of TABLAS) antes[t] = await cuenta(t);
  antes.tarjeta = await uno(`select saldo, ganado, canjes from fidelidad_tarjetas where id = $1`, [ids.tarjeta]);
  antes.gift = await uno(`select saldo, estado from gift_cards where id = $1`, [ids.gift]);

  await aplicarMigraciones(db, { desde: 42 });
});

describe('migraciones de la etapa 5 sobre una base en la 0041 (producción)', () => {
  it('son ocho, de la 0042 a la 0049 (la 0050 es del login nuevo: test-base/dos-pasos-base.test.mjs)', () => {
    assert.deepEqual(migraciones({ desde: 42, hasta: 49 }).map((f) => f.slice(0, 4)), ['0042', '0043', '0044', '0045', '0046', '0047', '0048', '0049']);
    assert.deepEqual(migraciones({ desde: 50, hasta: 50 }).map((f) => f.slice(0, 4)), ['0050']);
  });

  it('no se pierde ni se cambia nada de lo que había', async () => {
    for (const t of TABLAS) assert.equal(await cuenta(t), antes[t], `filas de ${t}`);
    assert.deepEqual(await uno(`select saldo, ganado, canjes from fidelidad_tarjetas where id = $1`, [ids.tarjeta]), antes.tarjeta);
    assert.deepEqual(await uno(`select saldo, estado from gift_cards where id = $1`, [ids.gift]), antes.gift);
    // Lo que ya estaba no aparece como "nuevo" en el contador (0042)
    assert.equal((await uno(`select count(*)::int as n from appointments where visto_at is null`)).n, 0);
    assert.equal((await uno(`select count(*)::int as n from reservations where visto_at is null`)).n, 0);
  });

  it('se pueden correr dos veces sin error y sin tocar los datos', async () => {
    await aplicarMigraciones(db, { desde: 42 });
    for (const t of TABLAS) assert.equal(await cuenta(t), antes[t], `filas de ${t}`);
  });

  it('la API vieja sigue andando: la tarjeta, la gift card, la IA y la cola aceptan la llamada de antes', async () => {
    // Llamadas con los parámetros con nombre de la 0041, como las manda la API vieja
    const t = await uno(`select halyon_fidelidad_mover(p_tarjeta => $1, p_ws => $2, p_cantidad => 1, p_tipo => 'ajuste', p_motivo => 'x', p_turno => null, p_reserva => null, p_autor => null) as t`, [ids.tarjeta, W]);
    assert.equal(t.t.saldo, antes.tarjeta.saldo + 1);
    const g = await uno(`select halyon_gift_card_usar(p_id => $1, p_ws => $2, p_monto => 10, p_nota => 'x', p_autor => null) as g`, [ids.gift, W]);
    assert.equal(Number(g.g.saldo), Number(antes.gift.saldo) - 10);
    const r = await uno(`select halyon_ia_reservar(p_ws => $1, p_desde => now() - interval '1 day', p_tope => 10, p_maximo => 0.01, p_uso => 'bot', p_canal => 'whatsapp', p_modelo => 'gpt-5.4-mini') as id`, [W]);
    assert.ok(r.id, 'reserva el cupo como antes');
    const fila = await uno(`select provider, tarea, member_id from agent_runs where id = $1`, [r.id]);
    assert.deepEqual(fila, { provider: 'openai', tarea: 'texto', member_id: null });
    const tomados = (await db.query(`select * from halyon_tomar_trabajos(p_limite => 5, p_segundos => 60)`)).rows;
    assert.equal(tomados.length, 1);
    // Una visita repetida del mismo turno sigue frenada (la API vieja espera 23505)
    await assert.rejects(db.query(`select halyon_fidelidad_mover($1, $2, 1, 'visita', 'vino', $3, null, null)`, [ids.tarjeta, W, ids.vino]), (e) => e.code === '23505');
  });

  it('en una clase, el que ya vino sigue ocupando su lugar (0043): la clase de 2 está llena', async () => {
    await assert.rejects(
      db.query(`insert into appointments (workspace_id, service_id, contact_name_snapshot, start_at, end_at, status, source) values ($1, $2, 'Dani', '2031-03-03 21:00+00', '2031-03-03 22:00+00', 'confirmed', 'web')`, [W, ids.clase]),
      (e) => e.code === '23P01',
    );
  });

  it('la API nueva tiene lo que necesita: sin la 0049 no reserva la IA (por eso van primero las migraciones)', async () => {
    const viejo = await baseDescartable({ hasta: 41 });
    await viejo.query(`insert into workspaces (id, name, slug) values ($1, 'Otra', 'otra-migra')`, [W]);
    const llamadaNueva = `select halyon_ia_reservar(p_ws => $1, p_desde => now(), p_tope => 10, p_maximo => 0.01, p_uso => 'bot', p_canal => 'whatsapp', p_modelo => 'm', p_miembro => null, p_proveedor => 'openai', p_tarea => 'texto')`;
    await assert.rejects(viejo.query(llamadaNueva, [W]), 'con la 0041 la llamada nueva no existe');
    await viejo.close();
    const nueva = await uno(llamadaNueva + ' as id', [W]);
    assert.ok(nueva.id, 'con la 0049 sí');
  });
});
