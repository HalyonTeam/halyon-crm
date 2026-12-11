// CV-74 · Preguntarle al Super Admin en lenguaje natural: Pipo dentro del
// Super Admin (POST /api/super/preguntar, solo el Super Admin) y el MCP de
// Halyon de solo lectura (POST /mcp, con su propia clave). Ninguno devuelve
// datos de los clientes de cada empresa (mensajes, contactos, teléfonos).
// IA y mails simulados: no sale nada real.
import { randomBytes, randomUUID } from 'node:crypto';
process.env.SUPER_ADMIN_UID = `test-super-${randomBytes(4).toString('hex')}`;
process.env.IA_MODE = 'simulado';
process.env.EMAIL_MODE = 'simulado';
process.env.ZERNIO_MODE = 'simulado';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, startApi, stopApi } from './helpers.mjs';

const { HERRAMIENTAS_SUPER } = await import('../src/services/super-consultas.js');

const maxi = { uid: process.env.SUPER_ADMIN_UID, email: `${process.env.SUPER_ADMIN_UID}@test.halyon` };
const TOKEN = randomBytes(32).toString('hex');
const inicio = new Date().toISOString();
// Lo que nunca puede salir: datos de los clientes de la empresa y el teléfono del dueño
const SECRETOS = { telContacto: '5492494999931', telDueno: '5492494888831', telError: '5492494777731', contacto: 'Contacto Secreto CV74', mensaje: 'MENSAJE SECRETO CV74' };

let casa; // Halyon (plan Dueño), donde está Maxi
let cliente;
let dueno;
let vendedor;
let soporte; // admin de la empresa y además "Soporte de Halyon"

before(async () => {
  casa = await createWorkspace({ name: 'Casa CV74', members: [], extra: { config: { plan: { id: 'dueno', nombre: 'Dueño' } } } });
  await db.from('team_members').insert({ workspace_id: casa.id, email: maxi.email, name: 'Maxi', role: 'owner', status: 'activo', firebase_uid: maxi.uid });
  cliente = await createWorkspace({ name: 'Cliente CV74', members: [{ role: 'owner' }, { role: 'vendedor' }, { role: 'admin' }], extra: { ai_features_enabled: true } });
  [dueno, vendedor, soporte] = cliente.users;
  await db.from('team_members').update({ telefono: `+${SECRETOS.telDueno}` }).eq('id', dueno.memberId);
  const { error: e1 } = await db.from('soporte_halyon').insert({ email: soporte.email, nombre: 'Soporte CV74', firebase_uid: soporte.uid, solo_demos: true });
  if (e1) throw e1;
  // Una cuenta caída (con un teléfono en el error) y una charla con un cliente
  const { error: e2 } = await db.from('cuentas_canal').insert({ id: randomUUID(), workspace_id: cliente.id, canal: 'whatsapp', nombre: 'WhatsApp', clave: `cv74:${cliente.id}`, proveedor: 'zernio', estado: 'error', datos: { ultimo_error: `No se pudo mandar al +${SECRETOS.telError}` } });
  if (e2) throw e2;
  const { error: e3 } = await db.from('contacts').insert({ workspace_id: cliente.id, name: SECRETOS.contacto, phone: `+${SECRETOS.telContacto}` });
  if (e3) throw e3;
  const { error: e4 } = await db.from('mensajes').insert({ workspace_id: cliente.id, channel: 'whatsapp', direction: 'inbound', waba_phone: `cv74:${cliente.id}`, contact_phone: `+${SECRETOS.telContacto}`, type: 'text', body: SECRETOS.mensaje, status: 'received', sent_at: new Date().toISOString() });
  if (e4) throw e4;
});

after(async () => {
  await db.from('soporte_halyon').delete().eq('email', soporte.email);
  for (const w of [casa, cliente]) for (const t of ['trabajos', 'notificaciones', 'actividad', 'usage_events', 'agent_runs', 'cuentas_canal']) await db.from(t).delete().eq('workspace_id', w.id);
  await db.from('auditoria').delete().eq('actor_uid', maxi.uid);
  await db.from('auditoria').delete().eq('actor_uid', 'mcp').gte('created_at', inicio);
  await cleanup();
  await stopApi();
});

/** Revisa que en lo que devolvió no haya nada de los clientes de la empresa. */
function sinDatosDeClientes(texto, donde) {
  for (const [que, s] of Object.entries(SECRETOS)) assert.ok(!texto.includes(s), `${donde}: salió ${que}`);
  for (const campo of ['"telefono"', '"phone"', '"contact_phone"', '"body"', '"contactos"', '"mensajes":[']) assert.ok(!texto.includes(campo), `${donde}: trae ${campo}`);
}

describe('CV-74 · Pipo dentro del Super Admin', () => {
  it('solo el Super Admin: dueño, vendedor y soporte reciben 403, y sin login 401', async () => {
    for (const u of [dueno, vendedor, soporte]) {
      const r = await call('POST', '/api/super/preguntar', { as: u, body: { pregunta: '¿Cómo venimos?' } });
      assert.equal(r.status, 403, `${u.role}: ${r.status} ${JSON.stringify(r.body)}`);
    }
    assert.equal((await call('POST', '/api/super/preguntar', { body: { pregunta: '¿Cómo venimos?' } })).status, 401);
  });

  it('sin pregunta no anda', async () => {
    const r = await call('POST', '/api/super/preguntar', { as: maxi, body: { pregunta: '   ' } });
    assert.equal(r.status, 400);
  });

  it('"¿Cómo venimos este mes?" contesta con el resumen y números', async () => {
    const r = await call('POST', '/api/super/preguntar', { as: maxi, body: { pregunta: '¿Cómo venimos este mes con la gente?' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(r.body.consultas, ['resumen_general']);
    assert.match(r.body.texto, /empresas clientes activas/);
    assert.match(r.body.texto, /\*\*\d+\*\* personas/);
    sinDatosDeClientes(JSON.stringify(r.body), 'resumen');
  });

  it('"¿Qué problemas hay?" nombra la empresa con la cuenta caída, con su id para el link', async () => {
    const r = await call('POST', '/api/super/preguntar', { as: maxi, body: { pregunta: '¿Qué problemas hay?', historial: [{ rol: 'usuario', texto: '¿Cómo venimos?' }, { rol: 'pipo', texto: 'Bien.' }] } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(r.body.consultas, ['empresas_con_problemas']);
    assert.ok(r.body.texto.includes(`/super/empresas/${cliente.id}`), r.body.texto);
    const e = r.body.empresas.find((x) => x.id === cliente.id);
    assert.ok(e, 'trae la empresa nombrada');
    assert.equal(e.link, `/super/empresas/${cliente.id}`);
    assert.match(r.body.texto, /\(número\)/, 'el teléfono del error sale tapado');
    sinDatosDeClientes(JSON.stringify(r.body), 'problemas');
  });

  it('"¿Cuánto gastamos en IA y quién?" usa el gasto de IA, y el gasto de Pipo queda anotado a Halyon', async () => {
    const r = await call('POST', '/api/super/preguntar', { as: maxi, body: { pregunta: '¿Cuánto gastamos en IA este mes y quién?' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(r.body.consultas, ['gasto_ia']);
    assert.match(r.body.texto, /US\$ \d/);
    const { data } = await db.from('agent_runs').select('use_case').eq('workspace_id', casa.id);
    assert.ok((data ?? []).filter((x) => x.use_case === 'super_pipo').length >= 2, 'cada vuelta con la IA queda anotada como super_pipo');
  });

  it('"¿Qué altas esperan?" usa altas y pedidos', async () => {
    const r = await call('POST', '/api/super/preguntar', { as: maxi, body: { pregunta: '¿Qué altas esperan?' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(r.body.consultas, ['altas_y_pedidos']);
    sinDatosDeClientes(JSON.stringify(r.body), 'altas');
  });
});

describe('CV-74 · MCP de Halyon (solo lectura)', () => {
  const rpc = async (cuerpo, { token = TOKEN, metodo = 'POST', headers = {} } = {}) => {
    const base = await startApi();
    const res = await fetch(`${base}/mcp`, {
      method: metodo,
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers },
      body: metodo === 'POST' ? (typeof cuerpo === 'string' ? cuerpo : JSON.stringify(cuerpo)) : undefined,
    });
    const texto = await res.text();
    let body = null;
    try {
      body = texto ? JSON.parse(texto) : null;
    } catch {
      body = texto;
    }
    return { status: res.status, body, headers: res.headers };
  };
  let n = 0;
  const pedir = (method, params) => rpc({ jsonrpc: '2.0', id: ++n, method, ...(params ? { params } : {}) });

  it('sin HALYON_MCP_TOKEN está apagado: 404', async () => {
    delete process.env.HALYON_MCP_TOKEN;
    const r = await rpc({ jsonrpc: '2.0', id: 1, method: 'ping' });
    assert.equal(r.status, 404);
    process.env.HALYON_MCP_TOKEN = TOKEN;
  });

  it('sin clave o con una clave mala: 401', async () => {
    const sin = await rpc({ jsonrpc: '2.0', id: 1, method: 'ping' }, { token: null });
    assert.equal(sin.status, 401);
    assert.match(sin.headers.get('www-authenticate') ?? '', /^Bearer/);
    assert.equal((await rpc({ jsonrpc: '2.0', id: 1, method: 'ping' }, { token: `${TOKEN.slice(0, -1)}${TOKEN.endsWith('0') ? '1' : '0'}` })).status, 401);
    assert.equal((await rpc({ jsonrpc: '2.0', id: 1, method: 'ping' }, { token: 'corta' })).status, 401);
  });

  it('GET y DELETE: 405 (sin canal de eventos ni sesiones)', async () => {
    assert.equal((await rpc(null, { metodo: 'GET' })).status, 405);
    assert.equal((await rpc(null, { metodo: 'DELETE' })).status, 405);
  });

  it('un navegador de otro sitio no entra', async () => {
    const r = await rpc({ jsonrpc: '2.0', id: 1, method: 'ping' }, { headers: { origin: 'https://malo.example' } });
    assert.equal(r.status, 403);
  });

  it('initialize: la versión que pide el cliente si se conoce; si no, 2025-06-18', async () => {
    const r = await pedir('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'prueba', version: '1' } });
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('content-type'), 'application/json; charset=utf-8');
    assert.equal(r.body.jsonrpc, '2.0');
    assert.equal(r.body.result.protocolVersion, '2025-03-26');
    assert.equal(r.body.result.serverInfo.name, 'halyon');
    assert.ok(r.body.result.capabilities.tools);
    const otra = await pedir('initialize', { protocolVersion: '1999-01-01', capabilities: {}, clientInfo: { name: 'prueba', version: '1' } });
    assert.equal(otra.body.result.protocolVersion, '2025-06-18');
    const aviso = await rpc({ jsonrpc: '2.0', method: 'notifications/initialized' });
    assert.equal(aviso.status, 202);
    const ping = await pedir('ping');
    assert.deepEqual(ping.body.result, {});
  });

  it('tools/list trae las 7, todas de solo lectura y con su esquema', async () => {
    const r = await pedir('tools/list');
    assert.equal(r.status, 200);
    const nombres = r.body.result.tools.map((t) => t.name).sort();
    assert.deepEqual(nombres, ['altas_y_pedidos', 'buscar_empresa', 'empresas_con_problemas', 'ficha_empresa', 'gasto_ia', 'resumen_general', 'salud_del_sistema']);
    for (const t of r.body.result.tools) {
      assert.equal(t.annotations.readOnlyHint, true, t.name);
      assert.equal(t.inputSchema.type, 'object', t.name);
      assert.ok(t.description.length > 40, t.name);
    }
  });

  it('tools/call devuelve datos de cada herramienta, sin nada de los clientes de cada empresa', async () => {
    const args = { buscar_empresa: { texto: 'Cliente CV74' }, ficha_empresa: { id: cliente.id }, gasto_ia: { empresa: cliente.id }, empresas_con_problemas: { incluir_demo: true } };
    for (const h of HERRAMIENTAS_SUPER) {
      const r = await pedir('tools/call', { name: h.nombre, arguments: args[h.nombre] ?? {} });
      assert.equal(r.status, 200, h.nombre);
      assert.equal(r.body.result.isError, false, `${h.nombre}: ${JSON.stringify(r.body.result.content)}`);
      assert.equal(r.body.result.content[0].type, 'text');
      assert.deepEqual(JSON.parse(r.body.result.content[0].text), r.body.result.structuredContent);
      sinDatosDeClientes(r.body.result.content[0].text, h.nombre);
    }
    const busca = await pedir('tools/call', { name: 'buscar_empresa', arguments: { texto: 'Cliente CV74' } });
    assert.ok(busca.body.result.structuredContent.empresas.some((e) => e.id === cliente.id));
    const ficha = await pedir('tools/call', { name: 'ficha_empresa', arguments: { id: cliente.id } });
    const f = ficha.body.result.structuredContent;
    assert.equal(f.dueno.email, dueno.email, 'el mail del dueño sí');
    assert.ok(f.este_mes.mensajes_recibidos >= 1, 'cuenta los mensajes, sin mostrarlos');
    assert.ok(f.alertas.some((a) => a.nivel === 'problema'));
    const problemas = await pedir('tools/call', { name: 'empresas_con_problemas', arguments: {} });
    assert.ok(problemas.body.result.structuredContent.con_problemas.some((e) => e.id === cliente.id));
  });

  it('argumentos que no van: error de la herramienta (isError), no se cae', async () => {
    const r = await pedir('tools/call', { name: 'gasto_ia', arguments: { desde: 'ayer' } });
    assert.equal(r.body.result.isError, true);
    assert.match(r.body.result.content[0].text, /AAAA-MM/);
  });

  it('una herramienta inventada, un método que no existe o un JSON roto: error JSON-RPC', async () => {
    const r = await pedir('tools/call', { name: 'borrar_todo', arguments: {} });
    assert.equal(r.body.error.code, -32602);
    assert.equal(r.body.id, n);
    assert.equal((await pedir('resources/list')).body.error.code, -32601);
    const roto = await rpc('{"jsonrpc": "2.0", ');
    assert.equal(roto.status, 400);
    assert.equal(roto.body.error.code, -32700);
  });

  it('cada consulta queda en la auditoría, sin la clave', async () => {
    const { data } = await db.from('auditoria').select('accion, detalle').eq('actor_uid', 'mcp').gte('created_at', inicio);
    assert.ok(data.some((a) => a.accion === 'mcp_consulta' && a.detalle.herramienta === 'ficha_empresa' && a.detalle.ok === true));
    assert.ok(data.some((a) => a.accion === 'mcp_conexion'));
    assert.ok(!JSON.stringify(data).includes(TOKEN));
  });
});
