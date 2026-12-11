// Detección de abuso de la API (pedido de Maxi, 08/10): la vigía anota los
// intentos fuera de permisos (solo metadatos), avisa agrupado SOLO al Super
// Admin pasado el umbral, el uso normal no avisa, los webhooks y las páginas
// públicas no cuentan, y hay un límite general suave por IP y por cuenta.
import { randomBytes, randomUUID } from 'node:crypto';
process.env.SUPER_ADMIN_UID = `test-super-${randomBytes(4).toString('hex')}`;
process.env.EMAIL_MODE = 'simulado';
// Rechazos separados por más de 300 ms ya son otro intento (en la API, 5 s)
process.env.SEGURIDAD_EPISODIO_SEG = '0.3';
import { after, afterEach, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

const vigia = await import('../src/services/vigia.js');
const { _ventanas } = await import('../src/lib/limite.js');
const { WORKSPACE_ID: HALYON } = await import('../src/config.js');

const maxi = { uid: process.env.SUPER_ADMIN_UID, email: `${process.env.SUPER_ADMIN_UID}@test.halyon` };
const desde = new Date().toISOString();
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
let a; // empresa A: dueña + solo mirar
let b; // empresa B
let duenaA;
let mirarA;
let duenaB;

/** Las filas anotadas de una cuenta (o de la IP local, sin cuenta). */
async function filasDe(uid, tipo = null) {
  let q = db.from('seguridad_intentos').select('*').gte('ultima_at', desde);
  q = uid ? q.eq('uid', uid) : q.is('uid', null).eq('ip', '127.0.0.1');
  if (tipo) q = q.eq('tipo', tipo);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return data;
}

/** La vigía anota al terminar cada respuesta: se espera un instante y se guarda. */
async function guardar(opciones = {}) {
  await esperar(250);
  return vigia.vaciarIntentos(opciones);
}

before(async () => {
  a = await createWorkspace({ name: 'Abuso A', members: [{ role: 'owner' }, { role: 'viewer' }] });
  b = await createWorkspace({ name: 'Abuso B', members: [{ role: 'owner' }] });
  [duenaA, mirarA] = a.users;
  [duenaB] = b.users;
  // Maxi (Super Admin) con un lugar, para ver la pantalla de Intentos
  await db.from('team_members').insert({ workspace_id: b.id, email: maxi.email, name: 'Maxi', role: 'owner', status: 'activo', firebase_uid: maxi.uid });
});

afterEach(() => {
  vigia._reiniciarVigia();
  _ventanas.clear();
  for (const k of ['API_LIMITE_CUENTA_MIN', 'API_LIMITE_IP_MIN', 'SEGURIDAD_UMBRAL_IDS', 'SEGURIDAD_UMBRAL_BORRADOS', 'SEGURIDAD_UMBRAL_RAFAGA']) delete process.env[k];
  process.env.API_LIMITE_IP_MIN = '1000000';
  process.env.API_LIMITE_CUENTA_MIN = '1000000';
});

after(async () => {
  const uids = [duenaA, mirarA, duenaB, maxi].map((u) => u.uid);
  await db.from('seguridad_intentos').delete().in('uid', uids);
  await db.from('seguridad_intentos').delete().is('uid', null).eq('ip', '127.0.0.1').gte('primera_at', desde);
  await db.from('notificaciones').delete().eq('workspace_id', HALYON).eq('tipo', 'seguridad').gte('created_at', desde);
  await db.from('avisos_enviados').delete().eq('workspace_id', HALYON).gte('created_at', desde);
  await cleanup();
  await stopApi();
});

describe('empresa ajena: se anota desde el primero y avisa pasado el umbral', () => {
  it('un dueño que pide datos de otra empresa queda registrado y, a la tercera, avisa al Super Admin', async () => {
    const pedir = () => call('GET', '/api/contacts', { as: duenaA, headers: { 'x-halyon-empresa': b.id } });
    const r1 = await pedir();
    assert.equal(r1.status, 403);
    assert.equal(r1.body.code, 'empresa_no_permitida');
    let v = await guardar();
    assert.equal(v.avisos, 0, 'un intento solo no avisa');
    let filas = await filasDe(duenaA.uid, 'empresa_ajena');
    assert.equal(filas.length, 1, 'el primero ya queda anotado');
    assert.equal(filas[0].veces, 1);
    assert.equal(filas[0].empresa_pedida, b.id);
    assert.equal(filas[0].email, duenaA.email);
    assert.equal(filas[0].ruta, '/api/contacts');
    assert.equal(filas[0].codigo, 403);

    for (let i = 0; i < 2; i++) {
      await esperar(400);
      assert.equal((await pedir()).status, 403);
    }
    v = await guardar();
    assert.equal(v.avisos, 1, 'a la tercera vez avisa');
    filas = await filasDe(duenaA.uid, 'empresa_ajena');
    assert.equal(filas[0].veces, 3);
    assert.equal(filas[0].rechazados, 3);
    assert.ok(filas[0].avisado_at, 'queda marcado como avisado');

    // El aviso, solo en la bandeja del Super Admin (empresa de Halyon, tipo seguridad), agrupado
    const { data: avisos } = await db.from('notificaciones').select('titulo, cuerpo, link, workspace_id').eq('workspace_id', HALYON).eq('tipo', 'seguridad').gte('created_at', desde).ilike('titulo', `%${duenaA.email}%`);
    assert.equal(avisos.length, 1, 'un solo aviso, no uno por pedido');
    assert.match(avisos[0].cuerpo, /empresa que no es suya: 3 veces/);
    assert.match(avisos[0].cuerpo, /Los 3 fueron rechazados/);
    assert.match(avisos[0].cuerpo, /No se suspendió nada/);
    assert.match(avisos[0].cuerpo, /Su empresa: Abuso A/, 'dice de qué empresa es la cuenta');
    assert.equal(avisos[0].link, '/super/sistema?pestana=intentos');
    // Aparece en la bandeja del Super Admin (Inicio → Para hacer hoy)
    const { avisosDelSuperAdmin } = await import('../src/services/notificaciones.js');
    assert.ok((await avisosDelSuperAdmin()).some((x) => x.tipo === 'seguridad' && x.titulo.includes(duenaA.email)));
    // A ninguna empresa cliente le llega
    const { count } = await db.from('notificaciones').select('id', { count: 'exact', head: true }).in('workspace_id', [a.id, b.id]).eq('tipo', 'seguridad');
    assert.equal(count, 0);

    // Insistir enseguida no vuelve a avisar (uno por cuenta por hora)
    await esperar(400);
    await pedir();
    v = await guardar();
    assert.equal(v.avisos, 0);
  });

  it('una tanda de rechazos a la vez (la empresa elegida ya no es suya) cuenta como un solo intento y no avisa', async () => {
    const tanda = await Promise.all(Array.from({ length: 6 }, () => call('GET', '/api/contacts', { as: duenaB, headers: { 'x-halyon-empresa': a.id } })));
    assert.ok(tanda.every((r) => r.status === 403));
    const v = await guardar();
    assert.equal(v.avisos, 0);
  });
});

describe('el uso normal no avisa', () => {
  it('pedir, crear, cambiar y un id borrado repetido no dejan rastro', async () => {
    assert.equal((await call('GET', '/api/contacts', { as: duenaA })).status, 200);
    const t = await call('POST', '/api/tasks', { as: duenaA, body: { title: 'Llamar a Ana' } });
    assert.equal(t.status, 201, JSON.stringify(t.body));
    const id = t.body.task?.id ?? t.body.id;
    assert.ok(id);
    assert.equal((await call('PATCH', `/api/tasks/${id}`, { as: duenaA, body: { title: 'Llamar a Ana mañana' } })).status, 200);
    assert.equal((await call('DELETE', `/api/tasks/${id}`, { as: duenaA })).status, 200);
    // Una pantalla vieja que vuelve a pedir la tarea borrada: el mismo id, varias veces
    for (let i = 0; i < 5; i++) assert.equal((await call('DELETE', `/api/tasks/${id}`, { as: duenaA })).status, 404);
    const v = await guardar();
    assert.equal(v.avisos, 0);
    assert.equal((await filasDe(duenaA.uid)).filter((f) => f.tipo !== 'empresa_ajena').length, 0, 'nada anotado');
  });
});

describe('otros intentos', () => {
  it('quien no es Super Admin y pide Super Admin queda anotado (también sin sesión, por IP)', async () => {
    assert.equal((await call('GET', '/api/super/empresas', { as: duenaB })).status, 403);
    assert.equal((await call('GET', '/api/super/empresas')).status, 401);
    await guardar();
    const [fila] = await filasDe(duenaB.uid, 'super_admin');
    assert.ok(fila);
    assert.equal(fila.ruta, '/api/super/empresas');
    assert.equal(fila.rechazados, 1);
    assert.ok((await filasDe(null, 'super_admin')).length >= 1, 'sin sesión se anota por IP');
  });

  it('el Super Admin usando Super Admin no se anota', async () => {
    assert.equal((await call('GET', '/api/super/seguridad', { as: maxi })).status, 200);
    await guardar();
    assert.equal((await filasDe(maxi.uid)).length, 0);
  });

  it('probar ids que no son de su empresa: pasado el umbral de ids distintos, se anota y avisa', async () => {
    process.env.SEGURIDAD_UMBRAL_IDS = '3';
    // Un contacto de la empresa B y dos ids inventados, pedidos desde A
    const { data: ajeno } = await db.from('contacts').insert({ workspace_id: b.id, name: 'De B', phone: '5491100000001' }).select('id').single();
    for (const id of [ajeno.id, randomUUID(), randomUUID()]) {
      assert.equal((await call('GET', `/api/contacts/${id}/ficha`, { as: mirarA })).status, 404);
    }
    const v = await guardar();
    assert.equal(v.avisos, 1);
    const [fila] = await filasDe(mirarA.uid, 'id_ajeno');
    assert.equal(fila.veces, 3);
    assert.equal(fila.ruta, '/api/contacts/:id/ficha', 'la ruta va sin el id pedido');
    assert.ok(!JSON.stringify(fila).includes(ajeno.id), 'el id pedido no se guarda');
  });

  it('borrar muchas cosas seguidas se anota (sin frenarlo) y avisa', async () => {
    process.env.SEGURIDAD_UMBRAL_BORRADOS = '3';
    const ids = [];
    for (let i = 0; i < 3; i++) ids.push((await call('POST', '/api/tasks', { as: duenaB, body: { title: `Borrar ${i}` } })).body.task?.id);
    for (const id of ids) assert.equal((await call('DELETE', `/api/tasks/${id}`, { as: duenaB })).status, 200);
    const avisos = [];
    const v = await guardar({ avisar: async (x) => avisos.push(x) });
    assert.equal(v.avisos, 1);
    assert.match(avisos[0].cuerpo, /borró o archivó muchas cosas seguidas: 3 veces/i);
    assert.match(avisos[0].cuerpo, /No se frenó/);
    const [fila] = await filasDe(duenaB.uid, 'borrado_masivo');
    assert.equal(fila.veces, 3);
    assert.equal(fila.rechazados, 0);
    assert.equal(fila.ruta, '/api/tasks/:id');
  });

  it('nunca guarda el cuerpo del pedido', async () => {
    const secreto = `secreto-${randomBytes(6).toString('hex')}`;
    await call('POST', '/api/contacts', { as: duenaA, headers: { 'x-halyon-empresa': b.id }, body: { name: secreto, phone: secreto } });
    await guardar();
    const filas = await filasDe(duenaA.uid);
    assert.ok(filas.length);
    assert.ok(!JSON.stringify(filas).includes(secreto));
  });
});

describe('límite general de la API', () => {
  it('por cuenta: pasado el tope responde 429, se anota como ráfaga y no frena a otra cuenta', async () => {
    process.env.API_LIMITE_CUENTA_MIN = '5';
    process.env.SEGURIDAD_UMBRAL_RAFAGA = '2';
    _ventanas.clear();
    const estados = [];
    for (let i = 0; i < 8; i++) estados.push((await call('GET', '/api/contacts', { as: mirarA })).status);
    assert.deepEqual(estados.slice(0, 5), [200, 200, 200, 200, 200]);
    assert.deepEqual(estados.slice(5), [429, 429, 429]);
    const r = await call('GET', '/api/contacts', { as: mirarA });
    assert.equal(r.body.code, 'demasiados_pedidos');
    assert.equal(r.headers.get('retry-after'), '60');
    assert.equal((await call('GET', '/api/contacts', { as: duenaA })).status, 200, 'otra cuenta sigue');
    const v = await guardar({ avisar: async () => {} });
    assert.equal(v.avisos, 1);
    const [fila] = await filasDe(mirarA.uid, 'rafaga');
    assert.equal(fila.rechazados, 4);
  });

  it('por IP, solo la API con login: los webhooks y las páginas públicas no cuentan', async () => {
    process.env.API_LIMITE_IP_MIN = '3';
    _ventanas.clear();
    for (let i = 0; i < 6; i++) {
      const w = await call('POST', '/webhooks/zernio', { body: { event: 'prueba' } });
      assert.notEqual(w.status, 429, 'webhook de Zernio');
      const p = await call('GET', '/api/public/feedback-beta');
      assert.notEqual(p.body?.code, 'demasiados_pedidos', 'página pública');
      assert.notEqual((await call('GET', '/health')).status, 429);
    }
    const estados = [];
    for (let i = 0; i < 5; i++) estados.push((await call('GET', '/api/contacts', { as: duenaA })).status);
    assert.deepEqual(estados, [200, 200, 200, 429, 429]);
    await guardar();
    // Los webhooks rechazados (firma mala) no quedaron anotados
    assert.equal((await filasDe(null)).filter((f) => f.ruta?.startsWith('/webhooks')).length, 0);
  });
});

describe('Super Admin → Sistema → Intentos', () => {
  it('lista agrupado por cuenta y tipo, con la empresa; se marca revisado; nadie más lo ve', async () => {
    await call('GET', '/api/contacts', { as: duenaA, headers: { 'x-halyon-empresa': b.id } });
    await guardar();
    assert.equal((await call('GET', '/api/super/seguridad', { as: duenaA })).status, 403);
    const r = await call('GET', '/api/super/seguridad', { as: maxi });
    assert.equal(r.status, 200);
    const grupo = r.body.intentos.find((g) => g.uid === duenaA.uid && g.tipo === 'empresa_ajena');
    assert.ok(grupo, 'está el intento de la dueña de A');
    assert.ok(grupo.veces >= 1);
    assert.equal(grupo.empresas_pedidas, 1);
    assert.equal(grupo.email, duenaA.email);
    assert.equal(grupo.empresa?.id, a.id, 'con su propia empresa');
    assert.match(grupo.que, /empresa que no es suya/);
    assert.ok(r.body.sin_revisar >= 1);

    const m = await call('POST', '/api/super/seguridad/revisar', { as: maxi, body: { ids: grupo.ids } });
    assert.equal(m.status, 200);
    assert.equal(m.body.cambiados, grupo.ids.length);
    const pendientes = await call('GET', '/api/super/seguridad', { as: maxi });
    assert.ok(!pendientes.body.intentos.some((g) => g.clave === grupo.clave), 'ya no está entre los pendientes');
    const revisados = await call('GET', '/api/super/seguridad?ver=revisados', { as: maxi });
    const visto = revisados.body.intentos.find((g) => g.clave === grupo.clave);
    assert.ok(visto?.revisado_at);
    assert.equal(visto.revisado_por, maxi.email);
  });
});

describe('limpieza y textos', () => {
  it('borra solos los registros de más de 90 días', async () => {
    const viejo = new Date(Date.now() - 100 * 86_400_000).toISOString();
    const { error } = await db.from('seguridad_intentos').insert({ clave: `prueba-vieja-${randomUUID()}`, tipo: 'rafaga', uid: duenaB.uid, primera_at: viejo, ultima_at: viejo });
    assert.equal(error, null);
    await vigia.limpiarViejos();
    const { data } = await db.from('seguridad_intentos').select('id').eq('uid', duenaB.uid).lt('ultima_at', new Date(Date.now() - 95 * 86_400_000).toISOString());
    assert.equal(data.length, 0);
  });

  it('la ruta se guarda sin ids ni códigos', () => {
    assert.equal(vigia.rutaSegura('/api/contacts/:id'), '/api/contacts/:id');
    assert.equal(vigia.rutaSegura(null, `/api/algo/${randomUUID()}/mas?token=abc`), '/api/algo/:id/mas');
    assert.equal(vigia.rutaSegura(null, '/api/x/AbCdEfGhIjKlMnOpQrSt'), '/api/x/:id');
  });
});
