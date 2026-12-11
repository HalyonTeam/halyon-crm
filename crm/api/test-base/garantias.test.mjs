// Garantías de la base (SA-14): se prueban en un Postgres descartable en
// memoria con todas las migraciones, sin claves ni datos reales. Corren en
// GitHub Actions: si alguien rompe una de estas reglas, el CI falla.
import { before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { baseDescartable } from './base.mjs';

let db;
const A = '00000000-0000-0000-0000-00000000000a';
const B = '00000000-0000-0000-0000-00000000000b';
const uno = async (sql, params = []) => (await db.query(sql, params)).rows[0];
const falla = async (sql, params, patron) => {
  await assert.rejects(db.query(sql, params), (e) => patron.test(`${e.code} ${e.message}`), `tenía que fallar: ${sql}`);
};

before(async () => {
  db = await baseDescartable();
  await db.query(`insert into workspaces (id, name, slug) values ($1, 'A', 'a'), ($2, 'B', 'b')`, [A, B]);
});

describe('la base no mezcla empresas (0018)', () => {
  it('una tarea de A no apunta a una oportunidad, contacto o persona de B', async () => {
    const leadB = (await uno(`insert into leads (workspace_id, title) values ($1, 'de B') returning id`, [B])).id;
    const contactoB = (await uno(`insert into contacts (workspace_id, name) values ($1, 'de B') returning id`, [B])).id;
    await falla(`insert into tasks (workspace_id, title, status, priority, lead_id) values ($1, 'x', 'pendiente', 'media', $2)`, [A, leadB], /otra empresa/);
    await falla(`insert into tasks (workspace_id, title, status, priority, contact_id) values ($1, 'x', 'pendiente', 'media', $2)`, [A, contactoB], /otra empresa/);
    await falla(`insert into notas (workspace_id, texto, lead_id) values ($1, 'x', $2)`, [A, leadB], /otra empresa/);
    const leadA = (await uno(`insert into leads (workspace_id, title) values ($1, 'de A') returning id`, [A])).id;
    await db.query(`insert into tasks (workspace_id, title, status, priority, lead_id) values ($1, 'ok', 'pendiente', 'media', $2)`, [A, leadA]);
  });
});

describe('turnos sin superponer (0019)', () => {
  it('dos turnos sin persona en el mismo horario: el segundo se rechaza, salvo sobreturno', async () => {
    const turno = (nombre, extra = '') => db.query(`insert into appointments (workspace_id, contact_name_snapshot, start_at, end_at, status, source${extra ? ', sobreturno' : ''}) values ($1, $2, '2030-01-07 13:00+00', '2030-01-07 14:00+00', 'confirmed', 'manual'${extra ? ', true' : ''})`, [A, nombre]);
    await turno('Uno');
    await assert.rejects(turno('Dos'), (e) => e.code === '23P01');
    await turno('Sobreturno', 'si');
  });

  it('reactivar un turno cancelado encima de otro se rechaza', async () => {
    const t = await uno(`insert into appointments (workspace_id, contact_name_snapshot, start_at, end_at, status, source) values ($1, 'Cancelado', '2030-01-08 13:00+00', '2030-01-08 14:00+00', 'cancelled', 'manual') returning id`, [A]);
    await db.query(`insert into appointments (workspace_id, contact_name_snapshot, start_at, end_at, status, source) values ($1, 'Nuevo', '2030-01-08 13:00+00', '2030-01-08 14:00+00', 'confirmed', 'manual')`, [A]);
    await assert.rejects(db.query(`update appointments set status = 'confirmed' where id = $1`, [t.id]), (e) => e.code === '23P01');
  });
});

describe('tope de IA (0020)', () => {
  it('las reservas nunca pasan el tope', async () => {
    await db.query(`insert into agent_runs (workspace_id, use_case, provider, estimated_cost_usd) values ($1, 'prueba', 'simulado', 0.99)`, [B]);
    const reservas = [];
    for (let i = 0; i < 10; i++) {
      reservas.push((await uno(`select halyon_ia_reservar($1, '2000-01-01', 1, 0.004, 'prueba', null, 'gpt') as id`, [B])).id);
    }
    assert.equal(reservas.filter(Boolean).length, 2, 'entran dos de 0,004 en 0,01');
    const total = Number((await uno(`select halyon_ia_gastado($1, '2000-01-01') as t`, [B])).t);
    assert.ok(total <= 1 + 1e-9, `total ${total}`);
  });
});

describe('bandeja de trabajos (0021)', () => {
  it('toma solo lo listo, no repite y retoma lo abandonado', async () => {
    await db.query(`insert into trabajos (tipo, clave, proximo_at) values ('x', 'uno', now()), ('x', 'dos', now()), ('x', 'futuro', now() + interval '1 hour')`);
    await db.query(`insert into trabajos (tipo, clave) values ('x', 'uno') on conflict (clave) do nothing`);
    const tomados = (await db.query(`select * from halyon_tomar_trabajos(10, 300)`)).rows;
    assert.deepEqual(tomados.map((t) => t.clave).sort(), ['dos', 'uno']);
    assert.equal((await db.query(`select * from halyon_tomar_trabajos(10, 300)`)).rows.length, 0, 'no toma dos veces lo que está en curso');
    await db.query(`update trabajos set tomado_hasta = now() - interval '1 second' where clave = 'uno'`);
    assert.deepEqual((await db.query(`select * from halyon_tomar_trabajos(10, 300)`)).rows.map((t) => [t.clave, t.intentos]), [['uno', 2]]);
  });

  it('AU-25 y AU-26 (0045): de una misma charla, uno por vez y en orden; cada toma tiene su dueño', async () => {
    await db.query(`delete from trabajos`);
    await db.query(`insert into trabajos (tipo, clave, grupo, created_at) values ('x', 'audio', 'conv:1', now() - interval '2 second'), ('x', 'texto', 'conv:1', now() - interval '1 second'), ('x', 'otra', 'conv:2', now())`);
    const primera = (await db.query(`select * from halyon_tomar_trabajos(10, 300)`)).rows;
    assert.deepEqual(primera.map((t) => t.clave).sort(), ['audio', 'otra'], 'el texto espera al audio; la otra charla no espera');
    assert.ok(primera.every((t) => t.tomado_por), 'cada toma tiene dueño');
    assert.notEqual(primera[0].tomado_por, primera[1].tomado_por);
    assert.equal((await db.query(`select * from halyon_tomar_trabajos(10, 300)`)).rows.length, 0, 'mientras el audio sigue en curso, el texto no');
    await db.query(`update trabajos set estado = 'hecho', tomado_hasta = null where clave = 'audio'`);
    assert.deepEqual((await db.query(`select * from halyon_tomar_trabajos(10, 300)`)).rows.map((t) => t.clave), ['texto']);
    // Si el de antes quedó esperando un reintento, el siguiente no se traba
    await db.query(`insert into trabajos (tipo, clave, grupo, created_at, proximo_at) values ('x', 'reintento', 'conv:3', now() - interval '1 second', now() + interval '1 hour'), ('x', 'despues', 'conv:3', now(), now())`);
    assert.deepEqual((await db.query(`select * from halyon_tomar_trabajos(10, 300)`)).rows.map((t) => t.clave), ['despues']);
  });
});

describe('solo la API entra (0013)', () => {
  it('las claves públicas no pueden leer ni escribir tablas', async () => {
    for (const tabla of ['contacts', 'leads', 'mensajes', 'integrations', 'trabajos', 'agent_runs']) {
      const r = await uno(`select has_table_privilege('anon', 'public.${tabla}', 'select') as a, has_table_privilege('authenticated', 'public.${tabla}', 'insert') as b`);
      assert.deepEqual(r, { a: false, b: false }, tabla);
    }
  });
});

describe('cuentas de canal (0027)', () => {
  const cuentas = async (ws) => (await db.query(`select clave, proveedor, proveedor_cuenta_id, estado from cuentas_canal where workspace_id = $1 order by created_at, clave`, [ws])).rows;

  it('la empresa ya no tiene las columnas ni el disparador de Kapso (0103)', async () => {
    const cols = (await db.query(`select column_name from information_schema.columns where table_schema = 'public' and table_name = 'workspaces' and column_name like 'kapso%'`)).rows;
    assert.deepEqual(cols, []);
    await db.query(`insert into cuentas_canal (workspace_id, canal, nombre, clave, proveedor, proveedor_perfil_id, proveedor_cuenta_id, estado) values ($1, 'whatsapp', 'WhatsApp', 'cuenta:a1', 'zernio', 'zpf1', 'zac1', 'conectada')`, [A]);
    assert.deepEqual(await cuentas(A), [{ clave: 'cuenta:a1', proveedor: 'zernio', proveedor_cuenta_id: 'zac1', estado: 'conectada' }]);
  });

  it('una cuenta de Zernio está viva en una sola empresa', async () => {
    await falla(`insert into cuentas_canal (workspace_id, canal, nombre, clave, proveedor, proveedor_cuenta_id, estado) values ($1, 'whatsapp', 'WhatsApp', 'cuenta:b1', 'zernio', 'zac1', 'conectada')`, [B], /cuentas_canal_proveedor_unica|duplicate/);
    // Si la otra se desconecta, ahí sí
    await db.query(`update cuentas_canal set estado = 'desconectada' where proveedor_cuenta_id = 'zac1'`);
    await db.query(`insert into cuentas_canal (workspace_id, canal, nombre, clave, proveedor, proveedor_cuenta_id, estado) values ($1, 'whatsapp', 'WhatsApp', 'cuenta:b1', 'zernio', 'zac1', 'conectada')`, [B]);
  });
});

describe('turnos y reservas (0039)', () => {
  it('una clase con cupo deja entrar hasta el cupo; los turnos de a uno no chocan con la clase', async () => {
    const clase = (await uno(`insert into services (workspace_id, name, duration_minutes, cupo) values ($1, 'Yoga', 60, 2) returning id`, [A])).id;
    const comun = (await uno(`insert into services (workspace_id, name, duration_minutes) values ($1, 'Masaje', 60) returning id`, [A])).id;
    const anotar = (servicio, nombre) => db.query(`insert into appointments (workspace_id, service_id, contact_name_snapshot, start_at, end_at, status, source) values ($1, $2, $3, '2031-03-03 21:00+00', '2031-03-03 22:00+00', 'confirmed', 'manual')`, [A, servicio, nombre]);
    await anotar(clase, 'Uno');
    await anotar(clase, 'Dos');
    await assert.rejects(anotar(clase, 'Tres'), (e) => e.code === '23P01' && /completa/.test(e.message));
    await anotar(comun, 'Masaje');
    await assert.rejects(anotar(comun, 'Otro masaje'), (e) => e.code === '23P01');
    await falla(`insert into services (workspace_id, name, duration_minutes, cupo) values ($1, 'Mal', 60, 0)`, [A], /services_cupo_check/);
  });

  it('una mesa no tiene dos reservas vivas en el mismo horario', async () => {
    const mesa = (await uno(`insert into resources (workspace_id, name, type, capacity) values ($1, 'Mesa 1', 'mesa', 4) returning id`, [A])).id;
    const reservar = (desde, hasta, estado = 'confirmed') => db.query(`insert into reservations (workspace_id, resource_id, start_at, end_at, status) values ($1, $2, $3, $4, $5) returning id`, [A, mesa, desde, hasta, estado]);
    await reservar('2031-03-04 23:00+00', '2031-03-05 01:00+00');
    await assert.rejects(reservar('2031-03-05 00:00+00', '2031-03-05 02:00+00'), (e) => e.code === '23P01');
    await reservar('2031-03-05 01:00+00', '2031-03-05 03:00+00'); // pegada a la anterior, no choca
    const cancelada = (await reservar('2031-03-05 00:00+00', '2031-03-05 00:30+00', 'cancelled')).rows[0].id;
    await assert.rejects(db.query(`update reservations set status = 'confirmed' where id = $1`, [cancelada]), (e) => e.code === '23P01', 'reactivarla encima de otra tampoco');
    const mesaB = (await uno(`insert into resources (workspace_id, name, type) values ($1, 'Mesa de B', 'mesa') returning id`, [B])).id;
    await falla(`insert into reservations (workspace_id, resource_id, start_at, end_at) values ($1, $2, '2031-04-01 12:00+00', '2031-04-01 13:00+00')`, [A, mesaB], /otra empresa/);
  });

  it('la tarjeta no baja de cero, una visita suma una sola vez y no cruza empresas', async () => {
    const contacto = (await uno(`insert into contacts (workspace_id, name) values ($1, 'Clienta') returning id`, [A])).id;
    const tarjeta = (await uno(`insert into fidelidad_tarjetas (workspace_id, contact_id) values ($1, $2) returning id, token`, [A, contacto]));
    assert.match(tarjeta.token, /^[a-f0-9]{32}$/);
    const turno = (await uno(`insert into appointments (workspace_id, contact_id, start_at, end_at, status, source) values ($1, $2, '2031-05-01 12:00+00', '2031-05-01 13:00+00', 'completed', 'manual') returning id`, [A, contacto])).id;
    const mover = (cantidad, tipo, t = null, ws = A) => db.query(`select halyon_fidelidad_mover($1, $2, $3, $4, null, $5, null, null) as t`, [tarjeta.id, ws, cantidad, tipo, t]);
    assert.equal((await mover(1, 'visita', turno)).rows[0].t.saldo, 1);
    await assert.rejects(mover(1, 'visita', turno), (e) => e.code === '23505', 'esa visita ya sumó');
    await assert.rejects(mover(-2, 'canje'), (e) => e.code === 'P0001');
    await assert.rejects(mover(1, 'ajuste', null, B), (e) => e.code === 'P0002', 'desde otra empresa, esa tarjeta no existe');
    assert.deepEqual((await uno(`select saldo, ganado, canjes from fidelidad_tarjetas where id = $1`, [tarjeta.id])), { saldo: 1, ganado: 1, canjes: 0 });
    const contactoB = (await uno(`insert into contacts (workspace_id, name) values ($1, 'De B') returning id`, [B])).id;
    await falla(`insert into fidelidad_tarjetas (workspace_id, contact_id) values ($1, $2)`, [A, contactoB], /otra empresa/);
    await falla(`insert into gift_cards (workspace_id, codigo, monto, saldo, para_contact_id) values ($1, 'GC-AAAA-BBBB', 100, 100, $2)`, [A, contactoB], /otra empresa/);
  });

  it('una gift card no se usa por más de su saldo, ni vencida, ni desde otra empresa', async () => {
    const g = (await uno(`insert into gift_cards (workspace_id, codigo, monto, saldo) values ($1, 'GC-CCCC-DDDD', 1000, 1000) returning id`, [A])).id;
    const usar = (id, monto, ws = A) => db.query(`select halyon_gift_card_usar($1, $2, $3, null, null) as g`, [id, ws, monto]);
    assert.equal(Number((await usar(g, 400)).rows[0].g.saldo), 600);
    await assert.rejects(usar(g, 700), (e) => e.code === 'P0001');
    await assert.rejects(usar(g, 100, B), (e) => e.code === 'P0002');
    assert.equal((await usar(g, 600)).rows[0].g.estado, 'usada');
    await assert.rejects(usar(g, 1), (e) => e.code === 'P0001', 'usada, ya no');
    const vencida = (await uno(`insert into gift_cards (workspace_id, codigo, concepto, vence_at) values ($1, 'GC-EEEE-FFFF', 'Un corte', now() - interval '1 day') returning id`, [A])).id;
    await assert.rejects(usar(vencida, null), (e) => e.code === 'P0001' && /venció/.test(e.message));
    await falla(`insert into gift_cards (workspace_id, codigo) values ($1, 'GC-GGGG-HHHH')`, [A], /gift_cards_algo/);
    for (const tabla of ['fidelidad_tarjetas', 'fidelidad_movimientos', 'gift_cards', 'gift_card_movimientos']) {
      const r = await uno(`select has_table_privilege('anon', 'public.${tabla}', 'select') as a, has_table_privilege('authenticated', 'public.${tabla}', 'insert') as b, (select relrowsecurity from pg_class where oid = 'public.${tabla}'::regclass) as rls`);
      assert.deepEqual(r, { a: false, b: false, rls: true }, tabla);
    }
  });
});

describe('los avisos no mezclan empresas (0040)', () => {
  it('un dispositivo o un aviso de una persona no se anota en otra empresa', async () => {
    const deA = (await uno(`insert into team_members (workspace_id, email, name, role, status) values ($1, 'a@control.test', 'De A', 'vendedor', 'activo') returning id`, [A])).id;
    const deB = (await uno(`insert into team_members (workspace_id, email, name, role, status) values ($1, 'b@control.test', 'De B', 'vendedor', 'activo') returning id`, [B])).id;
    await db.query(`insert into dispositivos_push (workspace_id, member_id, endpoint, p256dh, auth) values ($1, $2, 'https://fcm.googleapis.com/fcm/send/a', 'p', 'a')`, [A, deA]);
    await falla(`insert into dispositivos_push (workspace_id, member_id, endpoint, p256dh, auth) values ($1, $2, 'https://fcm.googleapis.com/fcm/send/b', 'p', 'a')`, [A, deB], /otra empresa/);
    await falla(`insert into avisos_enviados (clave, member_id, workspace_id, tipo) values ('control:1', $2, $1, 'mensaje')`, [A, deB], /otra empresa/);
    await db.query(`insert into avisos_enviados (clave, member_id, workspace_id, tipo) values ('control:1', $2, $1, 'mensaje')`, [A, deA]);
    // La misma compu, otra persona de otra empresa: el dispositivo pasa entero (empresa y persona juntas)
    await db.query(`update dispositivos_push set workspace_id = $1, member_id = $2 where endpoint = 'https://fcm.googleapis.com/fcm/send/a'`, [B, deB]);
    await falla(`update dispositivos_push set member_id = $1 where endpoint = 'https://fcm.googleapis.com/fcm/send/a'`, [deA], /otra empresa/);
  });
});

describe('la configuración de la empresa se guarda por partes (0041)', () => {
  it('cambia solo lo que le pasan, crea el grupo si falta y saca lo que se quita', async () => {
    const C = '00000000-0000-0000-0000-00000000000c';
    await db.query(`insert into workspaces (id, name, slug, config) values ($1, 'C', 'c', $2)`, [C, JSON.stringify({ equipo: { vendedor_ve: 'todo', permisos: { vendedor: { montos: true } } }, whatsapp: { estado: 'ok' } })]);
    const cambiar = async (cambios, ws = C) => (await uno(`select halyon_config_cambiar($1, $2::jsonb) as c`, [ws, JSON.stringify(cambios)])).c;
    // Dos guardados "a la vez": cada uno toca lo suyo y ninguno pisa al otro
    await cambiar([{ ruta: ['fidelidad', 'activa'], valor: true }]);
    await cambiar([{ ruta: ['equipo', 'roles_personalizados'], valor: [{ id: 'r1', nombre: 'Cadete' }] }]);
    const c = await cambiar([{ ruta: ['whatsapp'], quitar: true }, { ruta: ['bot'], valor: { saludo: 'Hola' } }]);
    assert.deepEqual(c, {
      equipo: { vendedor_ve: 'todo', permisos: { vendedor: { montos: true } }, roles_personalizados: [{ id: 'r1', nombre: 'Cadete' }] },
      fidelidad: { activa: true },
      bot: { saludo: 'Hola' },
    });
    const { config } = await uno(`select config from workspaces where id = $1`, [C]);
    assert.deepEqual(config, c);
    assert.deepEqual((await cambiar([{ ruta: ['bot', 'saludo'], valor: null }])).bot, { saludo: null });
    await falla(`select halyon_config_cambiar($1, $2::jsonb)`, ['00000000-0000-0000-0000-0000000000ff', '[]'], /P0002|no existe/);
    await falla(`select halyon_config_cambiar($1, $2::jsonb)`, [C, JSON.stringify([{ ruta: ['a', 'b', 'c'], valor: 1 }])], /22023|Ruta inválida/);
    await falla(`select halyon_config_cambiar($1, $2::jsonb)`, [C, JSON.stringify([{ valor: 1 }])], /22023|Ruta inválida/);
  });
});

