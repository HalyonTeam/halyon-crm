// B2 de la preparación de la beta: el Super Admin entra a cualquier empresa
// en modo soporte (aunque no sea parte de ella), con permisos de dueño, todo
// auditado, sin ser miembro y sin mandar nada afuera sin confirmar. Y B3: el
// plan "Dueño" (sin topes por empresa; el tope general de la IA vale igual).
// Zernio, IA y mail simulados: no sale nada real.
import { randomBytes, randomUUID } from 'node:crypto';
process.env.SUPER_ADMIN_UID = `test-super-${randomBytes(4).toString('hex')}`;
process.env.ZERNIO_MODE = 'simulado';
process.env.IA_MODE = 'simulado';
process.env.EMAIL_MODE = 'simulado';
process.env.BOT_ESPERA_MS = '0';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi, tokenFor } from './helpers.mjs';

const { _enviadosSimulados } = await import('../src/lib/zernio.js');
const { conPersona, fueraDelPedido, soporteActual } = await import('../src/ia/contexto.js');
const { enviarTexto } = await import('../src/canales/index.js');
const { sendEmail } = await import('../src/lib/email.js');
const { reglaDeSoporte, SoporteSinConfirmar } = await import('../src/services/soporte.js');
const planes = await import('../src/services/planes.js');
const ia = await import('../src/services/ia.js');
const { WORKSPACE_ID: HALYON } = await import('../src/config.js');
/** Borra el aviso "tope general" que deja el tope de prueba (USD 0.000001) en Halyon Team. */
const borrarAvisoDeTopeDePrueba = async (desde) => {
  const { error } = await db.from('notificaciones').delete().eq('workspace_id', HALYON).eq('tipo', 'ia_tope_general').gte('created_at', desde).ilike('cuerpo', '%USD 0.000001%');
  if (error) throw new Error(error.message);
};

// El Super Admin de esta prueba NO es miembro de ninguna empresa
const maxi = { uid: process.env.SUPER_ADMIN_UID, email: `${process.env.SUPER_ADMIN_UID}@test.halyon` };
let a; // la empresa a la que entra
let b; // otra empresa (para ver que no se cruza nada)
let duenaA;
let duenaB;
let charla;
let cuenta;
let contactoB;
const como = (id, extra = {}) => ({ 'x-halyon-soporte': id, ...extra });

before(async () => {
  a = await createWorkspace({ name: 'Soporte A', members: [{ role: 'owner' }, { role: 'vendedor' }] });
  b = await createWorkspace({ name: 'Soporte B', members: [{ role: 'owner' }] });
  [duenaA] = a.users;
  [duenaB] = b.users;
  const idCuenta = randomUUID();
  cuenta = `cuenta:${idCuenta}`;
  await db.from('cuentas_canal').insert({ id: idCuenta, workspace_id: a.id, canal: 'whatsapp', nombre: 'WhatsApp', clave: cuenta, proveedor: 'zernio', proveedor_cuenta_id: `acc-${idCuenta.slice(0, 6)}`, estado: 'conectada' });
  const { data: c } = await db.from('contacts').insert({ workspace_id: a.id, name: 'Clienta de A', phone: '+5492494777000' }).select('id').single();
  const ahora = new Date().toISOString();
  const { data: conv } = await db
    .from('conversaciones')
    .insert({ workspace_id: a.id, canal: 'whatsapp', cuenta, contacto_ref: '+5492494777000', externa_id: 'simconv-soporte-b2', contact_id: c.id, ultimo_entrante_at: ahora, ultimo_mensaje_at: ahora, ultimo_mensaje_direccion: 'inbound', ultimo_mensaje_texto: 'Hola' })
    .select('*')
    .single();
  charla = conv;
  await db.from('mensajes').insert({ workspace_id: a.id, conversacion_id: charla.id, channel: 'whatsapp', direction: 'inbound', waba_phone: cuenta, contact_phone: charla.contacto_ref, type: 'text', body: 'Hola, ¿tienen turno?', sent_at: ahora });
  const { data: cb } = await db.from('contacts').insert({ workspace_id: b.id, name: 'Secreto de B', phone: '+5492494888000' }).select('id').single();
  contactoB = cb.id;
});

after(async () => {
  for (const id of [a.id, b.id]) for (const t of ['notificaciones', 'actividad', 'agent_runs', 'cuentas_canal', 'dispositivos_push']) await db.from(t).delete().eq('workspace_id', id);
  await db.from('auditoria').delete().eq('actor_uid', maxi.uid);
  await cleanup();
  await stopApi();
});

describe('B2 · quién puede entrar como soporte', () => {
  it('un usuario común no puede usarlo, aunque mande el encabezado', async () => {
    const r = await call('GET', '/api/workspace', { as: duenaB, headers: como(a.id) });
    assert.equal(r.status, 403);
    assert.equal(r.body.code, 'soporte_no_permitido');
    const c = await call('GET', '/api/contacts', { as: duenaB, headers: como(a.id) });
    assert.equal(c.status, 403, 'tampoco lee datos de la otra empresa');
    const entrar = await call('POST', `/api/super/empresas/${a.id}/soporte`, { as: duenaB });
    assert.equal(entrar.status, 403, 'ni puede pedir la entrada');
  });

  it('sin un token válido no entra nadie: ni vencido, ni falso, ni sin firma de otro proyecto', async () => {
    const vencido = tokenFor(maxi.uid, maxi.email, { iat: Math.floor(Date.now() / 1000) - 7200, auth_time: Math.floor(Date.now() / 1000) - 7200, exp: Math.floor(Date.now() / 1000) - 3600 });
    assert.equal((await call('GET', '/api/workspace', { as: vencido, headers: como(a.id) })).status, 401);
    assert.equal((await call('GET', '/api/workspace', { as: 'esto-no-es-un-token', headers: como(a.id) })).status, 401);
    const otroProyecto = tokenFor(maxi.uid, maxi.email, { aud: 'otro-proyecto', iss: 'https://securetoken.google.com/otro-proyecto' });
    assert.equal((await call('GET', '/api/workspace', { as: otroProyecto, headers: como(a.id) })).status, 401);
    assert.equal((await call('GET', '/api/workspace', { headers: como(a.id) })).status, 401, 'sin token');
  });

  it('el Super Admin sin empresa propia usa Super Admin, pero no el resto de la app sin elegir empresa', async () => {
    const s = await call('GET', '/api/super/empresas', { as: maxi });
    assert.equal(s.status, 200, JSON.stringify(s.body));
    const w = await call('GET', '/api/workspace', { as: maxi });
    assert.equal(w.status, 403);
    assert.equal(w.body.code, 'solo_super');
    const c = await call('GET', '/api/contacts', { as: maxi });
    assert.equal(c.status, 403, 'no cae en ninguna empresa por defecto');
  });

  it('una empresa que no existe o un id raro no abre nada', async () => {
    assert.equal((await call('GET', '/api/workspace', { as: maxi, headers: como('00000000-0000-4000-8000-00000000abcd') })).status, 404);
    assert.equal((await call('GET', '/api/workspace', { as: maxi, headers: como("x' or 1=1 --") })).status, 404);
  });
});

describe('B2 · adentro como soporte', () => {
  it('entra con permisos de dueño y la entrada queda en la auditoría', async () => {
    const entrar = await call('POST', `/api/super/empresas/${a.id}/soporte`, { as: maxi });
    assert.equal(entrar.status, 200, JSON.stringify(entrar.body));
    assert.equal(entrar.body.empresa.id, a.id);
    const w = await call('GET', '/api/workspace', { as: maxi, headers: como(a.id) });
    assert.equal(w.status, 200, JSON.stringify(w.body));
    assert.equal(w.body.workspace.id, a.id);
    assert.equal(w.body.soporte, true);
    assert.equal(w.body.role, 'owner');
    assert.equal(w.body.me, null, 'no es miembro');
  });

  it('un cambio queda auditado a su nombre y marcado como hecho por soporte', async () => {
    const c = await call('POST', '/api/contacts', { as: maxi, headers: como(a.id), body: { name: 'Cargado por soporte B2' } });
    assert.equal(c.status, 201, JSON.stringify(c.body));
    await new Promise((r) => setTimeout(r, 300));
    const { data: filas } = await db.from('auditoria').select('accion, actor_uid, actor_email, detalle, workspace_id').eq('actor_uid', maxi.uid).eq('workspace_id', a.id).order('created_at');
    const acciones = filas.map((f) => f.accion);
    assert.ok(acciones.includes('soporte_entrada'));
    const cambio = filas.find((f) => f.accion === 'soporte_cambio' && f.detalle.ruta === '/api/contacts');
    assert.ok(cambio, 'el cambio quedó registrado');
    assert.equal(cambio.actor_email, maxi.email);
    // En el historial de la ficha también figura como soporte
    const { data: act } = await db.from('actividad').select('autor_nombre, autor_id').eq('contact_id', c.body.contact.id);
    for (const x of act ?? []) assert.match(x.autor_nombre ?? '', /Soporte/);
  });

  it('no aparece en Equipo, no suma personas al plan y no puede recibir avisos', async () => {
    const eq = await call('GET', '/api/team', { as: maxi, headers: como(a.id) });
    assert.equal(eq.status, 200, JSON.stringify(eq.body));
    const lista = JSON.stringify(eq.body);
    assert.ok(!lista.includes(maxi.email) && !lista.includes(maxi.uid), 'no figura en el equipo');
    const plan = await call('GET', '/api/me/plan', { as: maxi, headers: como(a.id) });
    assert.equal(plan.status, 200, JSON.stringify(plan.body));
    assert.equal(plan.body.usuarios.usados, 2, 'solo las dos personas de la empresa');
    const disp = await call('POST', '/api/yo/avisos/dispositivos', { as: maxi, headers: como(a.id), body: { endpoint: 'https://push.example.com/x', keys: { p256dh: 'a'.repeat(20), auth: 'b'.repeat(10) } } });
    assert.equal(disp.status, 403);
    assert.equal(disp.body.code, 'soporte_sin_persona');
    const { count } = await db.from('dispositivos_push').select('id', { count: 'exact', head: true }).eq('workspace_id', a.id);
    assert.equal(count, 0);
    assert.equal((await call('PUT', '/api/yo/avisos', { as: maxi, headers: como(a.id), body: {} })).status, 403);
    assert.equal((await call('POST', '/api/me/empresas', { as: maxi, headers: como(a.id), body: { nombre: 'No va' } })).status, 403);
  });

  it('no queda asignado: "mis charlas" está vacío y no puede tomar la charla para sí', async () => {
    const mias = await call('GET', '/api/conversaciones?filtro=mias', { as: maxi, headers: como(a.id) });
    assert.equal(mias.status, 200, JSON.stringify(mias.body));
    assert.equal((mias.body.conversaciones ?? []).length, 0);
    const { data: conv } = await db.from('conversaciones').select('asignada_a').eq('id', charla.id).single();
    assert.equal(conv.asignada_a, null);
  });

  it('mandarle a un cliente pide confirmar: sin confirmar no sale nada', async () => {
    const antes = _enviadosSimulados().length;
    const r = await call('POST', `/api/conversaciones/${charla.id}/mensajes`, { as: maxi, headers: como(a.id), body: { texto: 'Hola, soy soporte' } });
    assert.equal(r.status, 409);
    assert.equal(r.body.code, 'soporte_confirmar');
    assert.match(r.body.error, /Estás como soporte en Soporte A/);
    assert.equal(_enviadosSimulados().length, antes, 'no se mandó nada');
    const { count } = await db.from('mensajes').select('id', { count: 'exact', head: true }).eq('conversacion_id', charla.id).eq('direction', 'outbound');
    assert.equal(count, 0);
    // Prender el agente también es algo que sale afuera
    const bot = await call('PUT', '/api/ajustes/bot', { as: maxi, headers: como(a.id), body: { prendido: true } });
    assert.equal(bot.status, 409);
  });

  it('confirmando, sale marcado como "Soporte" y queda en la auditoría', async () => {
    const antes = _enviadosSimulados().length;
    const r = await call('POST', `/api/conversaciones/${charla.id}/mensajes`, { as: maxi, headers: como(a.id, { 'x-halyon-soporte-confirmado': '1' }), body: { texto: 'Hola, soy soporte' } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(_enviadosSimulados().length, antes + 1);
    assert.match(r.body.mensaje.autor, /^Soporte /);
    const { data: m } = await db.from('mensajes').select('sent_by').eq('conversacion_id', charla.id).eq('direction', 'outbound').single();
    assert.equal(m.sent_by, 'soporte');
    await new Promise((res) => setTimeout(res, 300));
    const { data: filas } = await db.from('auditoria').select('detalle').eq('actor_uid', maxi.uid).eq('accion', 'soporte_cambio');
    assert.ok(filas.some((f) => f.detalle.ruta === `/api/conversaciones/${charla.id}/mensajes` && f.detalle.sale_afuera === true && f.detalle.confirmado === true));
    // El encabezado de confirmar solo, de alguien que no es Super Admin, no sirve de nada
    const ajeno = await call('POST', `/api/conversaciones/${charla.id}/mensajes`, { as: duenaB, headers: como(a.id, { 'x-halyon-soporte-confirmado': '1' }), body: { texto: 'no' } });
    assert.equal(ajeno.status, 403);
  });

  it('no filtra datos de otras empresas', async () => {
    const lista = await call('GET', '/api/contacts', { as: maxi, headers: como(a.id) });
    assert.equal(lista.status, 200);
    assert.ok(!JSON.stringify(lista.body).includes('Secreto de B'));
    const ajeno = await call('GET', `/api/contacts/${contactoB}/ficha`, { as: maxi, headers: como(a.id) });
    assert.ok([403, 404].includes(ajeno.status), `status ${ajeno.status}`);
    // Mezclar el encabezado de otra empresa no cambia dónde trabaja
    const mezcla = await call('GET', '/api/contacts', { as: maxi, headers: como(a.id, { 'x-halyon-empresa': b.id }) });
    assert.equal(mezcla.status, 200);
    assert.ok(!JSON.stringify(mezcla.body).includes('Secreto de B'));
    const cambio = await call('PATCH', `/api/contacts/${contactoB}`, { as: maxi, headers: como(a.id), body: { name: 'Pisado' } });
    assert.ok([403, 404].includes(cambio.status), `status ${cambio.status}`);
    const { data: sigue } = await db.from('contacts').select('name').eq('id', contactoB).single();
    assert.equal(sigue.name, 'Secreto de B');
  });

  it('la salida queda en la auditoría y sin soporte todo sigue igual para la dueña', async () => {
    const salir = await call('POST', `/api/super/empresas/${a.id}/soporte/salir`, { as: maxi });
    assert.equal(salir.status, 200);
    assert.equal((await call('POST', `/api/super/empresas/${a.id}/soporte/salir`, { as: duenaA })).status, 403);
    const d = await call('GET', `/api/super/empresas/${a.id}`, { as: maxi });
    const acciones = d.body.auditoria.map((x) => x.accion);
    assert.ok(acciones.includes('soporte_entrada') && acciones.includes('soporte_salida') && acciones.includes('soporte_cambio'));
    const act = await call('GET', '/api/super/actividad?tipo=soporte', { as: maxi });
    if (act.status === 200) assert.ok(JSON.stringify(act.body).includes('soporte_salida'));
    const w = await call('GET', '/api/workspace', { as: duenaA });
    assert.equal(w.status, 200);
    assert.equal(w.body.soporte, false);
    const r = await call('POST', `/api/conversaciones/${charla.id}/mensajes`, { as: duenaA, body: { texto: 'La dueña contesta sin confirmar nada' } });
    assert.equal(r.status, 201, 'a la gente no se le pide confirmar');
  });
});

describe('B2 · red de seguridad en la capa de envío', () => {
  const soporte = { uid: 'x', memberId: null, soporte: true, soporteEmpresa: 'Soporte A' };
  it('como soporte sin confirmar, ni un mensaje ni un mail a un cliente salen por otro camino', async () => {
    const antes = _enviadosSimulados().length;
    const { data: cta } = await db.from('cuentas_canal').select('*').eq('clave', cuenta).single();
    await assert.rejects(conPersona(soporte, () => enviarTexto({ cuenta: cta, telefono: '+5492494777000', externa: 'simconv-soporte-b2' }, { texto: 'no' })), (e) => e instanceof SoporteSinConfirmar && e.status === 409);
    assert.equal(_enviadosSimulados().length, antes);
    const mail = await conPersona(soporte, () => sendEmail({ to: 'cliente@test.halyon', subject: 'x', text: 'x', workspaceId: a.id, cfg: { user: 'a@b.c' } }));
    assert.equal(mail.ok, false);
    assert.equal(mail.code, 'soporte_confirmar');
    // Los mails del sistema (una invitación) salen igual
    const sistema = await conPersona(soporte, () => sendEmail({ to: 'x@test.halyon', subject: 'Invitación', text: 'x', sistema: true }));
    assert.equal(sistema.ok, true);
    // Confirmado, sale
    await conPersona({ ...soporte, soporteConfirmado: true }, () => enviarTexto({ cuenta: cta, telefono: '+5492494777000', externa: 'simconv-soporte-b2' }, { texto: 'sí' }));
    assert.equal(_enviadosSimulados().length, antes + 1);
  });

  it('los trabajos de fondo (el agente) no heredan el soporte de quien los disparó', async () => {
    await conPersona(soporte, async () => {
      assert.ok(soporteActual());
      await fueraDelPedido(async () => assert.equal(soporteActual(), null));
    });
  });

  it('las reglas solo aplican a soporte', () => {
    assert.equal(reglaDeSoporte({ role: 'owner' }, 'POST', '/api/conversaciones/:id/mensajes'), null);
    assert.equal(reglaDeSoporte({ soporte: true }, 'GET', '/api/contacts'), null);
    assert.equal(reglaDeSoporte({ soporte: true }, 'POST', '/api/conversaciones/:id/mensajes').status, 409);
    assert.equal(reglaDeSoporte({ soporte: true, soporteConfirmado: true }, 'POST', '/api/conversaciones/:id/mensajes'), null);
    assert.equal(reglaDeSoporte({ soporte: true, soporteConfirmado: true }, 'POST', '/api/yo/avisos/dispositivos').status, 403);
  });
});

describe('B3 · plan "Dueño" (sin topes por empresa)', () => {
  let casa;
  before(async () => {
    // El catálogo de desarrollo lo tiene (planes-beta-dueno.mjs); si no, se carga sin pisar nada
    await db.from('planes').upsert(planes.PLANES_BETA, { onConflict: 'id', ignoreDuplicates: true });
    casa = await createWorkspace({ name: 'Casa del dueño', members: [{ role: 'owner' }] });
  });
  after(async () => {
    await db.from('agent_runs').delete().eq('workspace_id', casa.id);
  });

  it('los planes Beta y Dueño están en el catálogo con sus valores', async () => {
    const beta = await planes.planDelCatalogo('beta');
    assert.equal(beta.precio_ars, 0);
    // 05/10 (0059): todo abierto mientras dure la beta: 1 de cada canal, 5 personas y la IA de Negocio
    assert.equal(beta.usuarios, 5);
    assert.equal(beta.cuentas_por_canal, 1);
    assert.deepEqual(beta.canales, { whatsapp: 1, instagram: 1, facebook: 1, total: null });
    assert.equal(beta.ia_usd_mes, 5, "14/10 (0101): 5 dólares por mes");
    const dueno = await planes.planDelCatalogo('dueno');
    assert.equal(dueno.usuarios, null);
    assert.equal(dueno.cuentas_por_canal, null);
  });

  it('asignado desde Super Admin: sin tope de personas, cuentas ni IA, y la marca "empresa del dueño"', async () => {
    const r = await call('PATCH', `/api/super/empresas/${casa.id}`, { as: maxi, body: { plan_id: 'dueno' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.empresa.empresa_dueno, true);
    assert.equal(r.body.empresa.plan.ilimitado, true);
    const { data: w } = await db.from('workspaces').select('config').eq('id', casa.id).single();
    assert.deepEqual(planes.limitesDe(w.config), { usuarios: null, cuentas_por_canal: null, canales: null, canales_extra: 0, canal_extra_usd: null });
    // Aunque le hayan quedado números de un plan anterior, el Dueño no tiene tope
    assert.deepEqual(planes.limitesDe({ plan: { id: 'dueno', usuarios: 1, cuentas_por_canal: 1 } }), { usuarios: null, cuentas_por_canal: null, canales: null, canales_extra: 0, canal_extra_usd: null });
    assert.equal(ia.topeSegunConfig(w.config).tope, Infinity);
    const beta = await call('PATCH', `/api/super/empresas/${a.id}`, { as: maxi, body: { plan_id: 'beta' } });
    assert.equal(beta.body.empresa.empresa_dueno, false);
    assert.equal(ia.topeSegunConfig((await db.from('workspaces').select('config').eq('id', a.id).single()).data.config).tope, 5, 'el tope de IA del plan Beta (0101: 5 dólares)');
  });

  it('la IA pasa el tope de todas (20 USD) pero respeta el tope general', async () => {
    await db.from('agent_runs').insert({ workspace_id: casa.id, use_case: 'prueba_dueno', agent_mode: 'prueba_dueno', provider: 'simulado', model: 'x', estimated_cost_usd: 50, success: true });
    const reserva = await ia.reservarCupo({ workspaceId: casa.id, uso: 'prueba_dueno', canal: null, maximo: 1 });
    assert.ok(reserva.id, 'con 50 USD gastados, igual reserva');
    process.env.IA_TOPE_GLOBAL_USD_MES = '0.000001';
    ia._olvidarTopeGeneral();
    const desde = new Date().toISOString();
    try {
      await assert.rejects(ia.reservarCupo({ workspaceId: casa.id, uso: 'prueba_dueno', canal: null, maximo: 1 }), (e) => e.code === 'IA_TOPE_GENERAL');
    } finally {
      delete process.env.IA_TOPE_GLOBAL_USD_MES;
      ia._olvidarTopeGeneral();
      // El tope de prueba avisa de verdad al Super Admin (campana de Halyon Team): se borra ese aviso
      await borrarAvisoDeTopeDePrueba(desde);
    }
  });

  it('la barra de uso dice "sin tope", sin dólares para la empresa (Maxi, 06/10)', async () => {
    await db.from('workspaces').update({ ai_features_enabled: true }).eq('id', casa.id);
    const [duena] = casa.users;
    const u = await call('GET', '/api/me/uso-ia', { as: duena });
    assert.equal(u.status, 200, JSON.stringify(u.body));
    assert.equal(u.body.sin_tope, true);
    assert.equal(u.body.estado, 'sin_tope');
    assert.equal(u.body.porcentaje, null);
    assert.equal(u.body.usd, undefined);
    const plan = await call('GET', '/api/me/plan', { as: duena });
    assert.equal(plan.body.usuarios.incluidos, null);
    assert.equal(plan.body.cuentas_por_canal, null);
  });
});
