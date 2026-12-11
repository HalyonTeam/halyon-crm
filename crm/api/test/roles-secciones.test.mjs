// Bloque 3 de la etapa 4 · Roles por sección, varias empresas y Mi cuenta.
//  - Un rol propio sin acceso a una sección recibe 403 en TODAS las rutas de
//    esa sección (recorre la lista de rutas, como la prueba de aislamiento).
//    Con "ver", puede leer pero no cambiar nada.
//  - Los roles de siempre se ajustan por sección y los propios tienen nombre.
//  - Un dueño con dos empresas pasa de una a otra y cada equipo ve solo lo suyo.
//  - Mi cuenta: la persona cambia su teléfono.
import { randomBytes, randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

const { ROUTES } = await import('../src/routes/index.js');
const { SECCIONES, seccionDeRuta } = await import('../src/services/accesos.js');

let ws;
let dueña;
let cadete;
let vendedor;
let lector;
let rolCadete;
const creadas = [];

before(async () => {
  ws = await createWorkspace({ name: 'Roles B3', members: [{ role: 'owner' }, { role: 'vendedor' }, { role: 'vendedor' }, { role: 'viewer' }] });
  [dueña, cadete, vendedor, lector] = ws.users;
});

after(async () => {
  for (const id of creadas) await db.from('workspaces').delete().eq('id', id);
  await cleanup();
  await stopApi();
});

/** La ruta con ids de mentira en sus parámetros (lo que importa es si llega a la sección). */
const conIds = (patron) => patron.replace(/:[a-zA-Z_]+/g, () => randomUUID());

describe('roles por sección (FB-G4)', () => {
  it('solo dueños y administradores ven y cambian los roles', async () => {
    assert.equal((await call('GET', '/api/roles', { as: vendedor })).status, 403);
    const r = await call('GET', '/api/roles', { as: dueña });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    // A21: una empresa de ventas ve las secciones de su menú (sin Turnos)
    assert.deepEqual(r.body.secciones.map((s) => s.id), Object.keys(SECCIONES).filter((id) => id !== 'turnos'));
    assert.ok(r.body.roles.some((x) => x.id === 'vendedor' && x.ajustable));
  });

  it('un rol propio con nombre, sin Embudo y con Chats solo para mirar', async () => {
    const r = await call('POST', '/api/roles', { as: dueña, body: { nombre: 'Cadete', base: 'vendedor', secciones: { embudo: 'no', charlas: 'ver' } } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    rolCadete = r.body.rol;
    assert.equal(rolCadete.secciones.embudo, 'no');
    assert.equal(rolCadete.secciones.contactos, 'editar', 'lo demás, como su base');
    const asignar = await call('PATCH', `/api/team/${cadete.memberId}`, { as: dueña, body: { rol_personalizado: rolCadete.id } });
    assert.equal(asignar.status, 200, JSON.stringify(asignar.body));
    assert.equal(asignar.body.member.rol_personalizado, rolCadete.id);
    const w = await call('GET', '/api/workspace', { as: cadete });
    assert.equal(w.body.accesos.embudo, 'no');
    assert.equal(w.body.me.rol_nombre, 'Cadete');
  });

  it('recibe 403 en todas las rutas de la sección que no ve', async () => {
    const delEmbudo = ROUTES.filter(([, patron]) => seccionDeRuta(patron) === 'embudo');
    assert.ok(delEmbudo.length >= 4, 'hay rutas de embudo para probar');
    for (const [metodo, patron] of delEmbudo) {
      const r = await call(metodo, conIds(patron), { as: cadete, body: metodo === 'GET' ? undefined : {} });
      assert.equal(r.status, 403, `${metodo} ${patron}: ${JSON.stringify(r.body)}`);
      assert.equal(r.body.code, 'sin_acceso', `${metodo} ${patron}`);
    }
  });

  it('con "ver" lee pero no cambia nada, en todas las rutas de la sección', async () => {
    const deCharlas = ROUTES.filter(([, patron]) => seccionDeRuta(patron) === 'charlas');
    for (const [metodo, patron] of deCharlas) {
      const r = await call(metodo, conIds(patron), { as: cadete, body: metodo === 'GET' ? undefined : {} });
      if (metodo === 'GET') assert.notEqual(r.body?.code, 'sin_acceso', `GET ${patron} se puede leer`);
      else assert.equal(r.body?.code, 'sin_acceso', `${metodo} ${patron} no se puede cambiar`);
    }
  });

  it('el mismo rol de siempre (ventas) sigue con acceso', async () => {
    for (const [metodo, patron] of ROUTES.filter(([, p]) => seccionDeRuta(p) === 'embudo')) {
      const r = await call(metodo, conIds(patron), { as: vendedor, body: metodo === 'GET' ? undefined : {} });
      assert.notEqual(r.body?.code, 'sin_acceso', `${metodo} ${patron}`);
    }
  });

  it('Hoy y el buscador no muestran lo de la sección que no ve', async () => {
    await db.from('leads').insert({ workspace_id: ws.id, title: 'Oportunidad escondida zqx', stage: 'nuevo' });
    const b = await call('GET', '/api/buscar?q=zqx', { as: cadete });
    assert.equal(b.status, 200);
    assert.deepEqual(b.body.oportunidades, []);
    const b2 = await call('GET', '/api/buscar?q=zqx', { as: vendedor });
    assert.ok(b2.body.oportunidades.length >= 1, 'ventas sí la encuentra');
    const h = await call('GET', '/api/hoy', { as: cadete });
    assert.equal(h.status, 200);
    assert.equal(h.body.numeros.abiertas, 0);
  });

  it('"Para recuperar" y Pipo tampoco muestran lo de la sección que no ve', async () => {
    // Una oportunidad quieta, sin asignar: a ventas le aparece para recuperar
    const viejo = new Date(Date.now() - 20 * 86_400_000).toISOString();
    const { data: c } = await db.from('contacts').insert({ workspace_id: ws.id, name: 'Clienta quieta zqy' }).select('id').single();
    const { error } = await db.from('leads').insert({ workspace_id: ws.id, contact_id: c.id, title: 'Oportunidad quieta zqy', stage: 'propuesta', monto: 100000, etapa_cambiada_at: viejo, created_at: viejo, updated_at: viejo });
    assert.equal(error, null, JSON.stringify(error));
    const conAcceso = await call('GET', '/api/hoy/recuperar', { as: vendedor });
    assert.equal(conAcceso.status, 200, JSON.stringify(conAcceso.body));
    assert.ok(conAcceso.body.total >= 1, 'ventas la ve');
    const sin = await call('GET', '/api/hoy/recuperar', { as: cadete });
    assert.equal(sin.status, 403, JSON.stringify(sin.body));
    assert.equal(sin.body.code, 'sin_acceso');
    assert.doesNotMatch(JSON.stringify(sin.body), /zqy/);
    const preparar = await call('POST', '/api/hoy/recuperar/preparar', { as: cadete, body: { ids: [randomUUID()] } });
    assert.equal(preparar.status, 403);
    // Pipo: lo del día y la búsqueda de contactos, con los mismos recortes
    const { miDia, buscarContactos } = await import('../src/services/asistente.js');
    const como = (u, extra = {}) => ({ uid: u.uid, memberId: u.memberId, workspaceId: ws.id, role: 'vendedor', roles: ['vendedor'], ...extra });
    const delCadete = await miDia(ws.id, como(cadete, { rolPersonalizado: rolCadete.id }));
    // 14/10: "qué tengo hoy" con cantidades completas; sin Embudo no trae nada de oportunidades
    assert.equal(delCadete.oportunidades, undefined, 'Pipo no le cuenta oportunidades a quien no ve el Embudo');
    const delVendedor = await miDia(ws.id, como(vendedor));
    assert.ok(delVendedor.oportunidades.para_mover.some((o) => /zqy/.test(o.titulo)), JSON.stringify(delVendedor.oportunidades));
    const encontrados = await buscarContactos(ws.id, 'zqy', como(cadete, { rolPersonalizado: rolCadete.id }));
    assert.equal(encontrados.length, 1, 'Contactos sí los ve');
    assert.deepEqual(encontrados[0].oportunidades, [], 'pero sin sus oportunidades');
    assert.equal((await buscarContactos(ws.id, 'zqy', como(vendedor)))[0].oportunidades.length, 1);
  });

  it('los roles de siempre se ajustan por sección', async () => {
    const r = await call('PUT', '/api/roles/viewer', { as: dueña, body: { secciones: { contactos: 'no' } } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const c = await call('GET', '/api/contacts', { as: lector });
    assert.equal(c.status, 403);
    assert.equal(c.body.code, 'sin_acceso');
    assert.equal((await call('PUT', '/api/roles/owner', { as: dueña, body: { secciones: { contactos: 'no' } } })).status, 400, 'los dueños ven todo');
  });

  it('la ficha, la oportunidad y las notas no muestran lo de las secciones que el rol no ve', async () => {
    const { recortarFicha } = await import('../src/routes/contacts.js');
    const ficha = {
      ok: true,
      contact: { id: 'c1' },
      leads: [{ id: 'l1' }],
      projects: [{ id: 'p1' }],
      tasks: [{ id: 't1', lead_id: null }, { id: 't2', lead_id: 'l1' }],
      reuniones: [{ id: 'r1', lead_id: null }],
      notas: [{ id: 'n1', lead_id: null }, { id: 'n2', lead_id: 'l1' }],
      actividad: [{ tipo: 'contacto_creado' }, { tipo: 'etapa', lead_id: 'l1' }, { tipo: 'turno' }, { tipo: 'reunion' }, { tipo: 'pipo' }],
      mensajes: [{ id: 'm1' }],
    };
    const todo = recortarFicha(ficha, { embudo: 'editar', charlas: 'ver', turnos: 'ver', agenda: 'ver', tareas: 'ver', proyectos: 'ver' });
    assert.deepEqual(todo, ficha, 'con todo a la vista no cambia nada');
    const poco = recortarFicha(ficha, { embudo: 'no', charlas: 'no', turnos: 'no', agenda: 'no', tareas: 'ver', proyectos: 'no' });
    assert.deepEqual(poco.leads, []);
    assert.deepEqual(poco.projects, []);
    assert.deepEqual(poco.mensajes, [], 'sin Chats no se leen los mensajes desde la ficha');
    assert.deepEqual(poco.reuniones, []);
    assert.deepEqual(poco.tasks.map((t) => t.id), ['t1'], 'la tarea que cuelga de una oportunidad tampoco');
    assert.deepEqual(poco.notas.map((n) => n.id), ['n1']);
    assert.deepEqual(poco.actividad.map((a) => a.tipo), ['contacto_creado', 'pipo']);
    assert.deepEqual(poco.contact, { id: 'c1' }, 'los datos del contacto sí');

    // De punta a punta, con el rol Cadete (sin Embudo, Chats solo para mirar)
    const { data: c } = await db.from('contacts').insert({ workspace_id: ws.id, name: 'Contacto con todo zqw' }).select('id').single();
    const { data: l } = await db.from('leads').insert({ workspace_id: ws.id, contact_id: c.id, title: 'Su oportunidad zqw', stage: 'nuevo' }).select('id').single();
    await db.from('notas').insert([{ workspace_id: ws.id, contact_id: c.id, texto: 'Nota del contacto zqw' }, { workspace_id: ws.id, lead_id: l.id, texto: 'Nota de la oportunidad zqw' }]);
    const f = await call('GET', `/api/contacts/${c.id}/ficha`, { as: cadete });
    assert.equal(f.status, 200, JSON.stringify(f.body));
    assert.deepEqual(f.body.leads, []);
    assert.doesNotMatch(JSON.stringify(f.body), /Su oportunidad zqw|Nota de la oportunidad zqw/);
    assert.match(JSON.stringify(f.body.notas), /Nota del contacto zqw/);
    const fv = await call('GET', `/api/contacts/${c.id}/ficha`, { as: vendedor });
    assert.equal(fv.body.leads.length, 1, 'ventas sí ve la oportunidad');
    // Notas por la API: las de la oportunidad, no; las del contacto, sí
    const deLaOportunidad = await call('GET', `/api/notas?lead_id=${l.id}`, { as: cadete });
    assert.equal(deLaOportunidad.status, 403, JSON.stringify(deLaOportunidad.body));
    assert.equal(deLaOportunidad.body.code, 'sin_acceso');
    assert.equal((await call('GET', `/api/notas?contact_id=${c.id}`, { as: cadete })).status, 200);
    assert.equal((await call('GET', `/api/notas?lead_id=${l.id}`, { as: vendedor })).status, 200);
  });

  it('dos guardados de configuración a la vez no se pisan', async () => {
    const { cambiosEntre, guardarConfig } = await import('../src/services/config-empresa.js');
    // Qué cambió, hasta dos niveles
    const antes = { equipo: { vendedor_ve: 'todo', permisos: { vendedor: { montos: true } } }, whatsapp: { estado: 'ok' }, plan: { id: 'negocio' } };
    assert.deepEqual(cambiosEntre(antes, antes), []);
    assert.deepEqual(cambiosEntre(antes, { ...antes, equipo: { ...antes.equipo, vendedor_ve: 'lo_suyo' } }), [{ ruta: ['equipo', 'vendedor_ve'], valor: 'lo_suyo' }]);
    assert.deepEqual(cambiosEntre(antes, { equipo: antes.equipo, plan: null, bot: { saludo: 'Hola' } }), [{ ruta: ['whatsapp'], quitar: true }, { ruta: ['plan'], valor: null }, { ruta: ['bot'], valor: { saludo: 'Hola' } }]);
    assert.deepEqual(cambiosEntre(null, { a: 1 }), [{ ruta: ['a'], valor: 1 }]);

    // De punta a punta: la dueña abre Fidelización y, mientras tanto, otra persona crea un rol
    const sola = await createWorkspace({ name: 'Dos a la vez', members: [{ role: 'owner' }, { role: 'admin' }], extra: { plantillas: ['turnos'], appointments_enabled: true, sales_enabled: false } });
    const { data: leido } = await db.from('workspaces').select('config').eq('id', sola.id).single();
    const rol = await call('POST', '/api/roles', { as: sola.users[1], body: { nombre: 'Recepción', base: 'vendedor', secciones: { embudo: 'no' } } });
    assert.equal(rol.status, 201, JSON.stringify(rol.body));
    // Ahora guarda la primera, con lo que había leído ANTES de que existiera el rol
    const { error } = await guardarConfig(sola.id, leido.config, { ...(leido.config ?? {}), fidelidad: { activa: true, meta: 8 } });
    assert.equal(error, null, JSON.stringify(error));
    const { data: w } = await db.from('workspaces').select('config').eq('id', sola.id).single();
    assert.equal(w.config.fidelidad.activa, true, 'la fidelización quedó');
    assert.equal(w.config.equipo?.roles_personalizados?.[0]?.nombre, 'Recepción', 'y el rol que se creó mientras tanto, también');
    // Por la API: prender la fidelización no toca los roles
    const f = await call('PUT', '/api/turnos/fidelidad/config', { as: sola.users[0], body: { premio: 'Un café gratis' } });
    assert.equal(f.status, 200, JSON.stringify(f.body));
    const { data: w2 } = await db.from('workspaces').select('config').eq('id', sola.id).single();
    assert.equal(w2.config.fidelidad.premio, 'Un café gratis');
    assert.equal(w2.config.fidelidad.meta, 8);
    assert.equal(w2.config.equipo.roles_personalizados.length, 1);
  });

  it('solo lectura nunca edita, aunque a su rol le pongan "editar"', async () => {
    const r = await call('PUT', '/api/roles/viewer', { as: dueña, body: { secciones: { tareas: 'editar', agenda: 'no' } } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const w = await call('GET', '/api/workspace', { as: lector });
    assert.equal(w.body.accesos.tareas, 'ver', 'queda en ver');
    assert.equal(w.body.accesos.agenda, 'no', 'sacarle una sección sí vale');
    assert.equal((await call('POST', '/api/tasks', { as: lector, body: { title: 'No debería' } })).status, 403);
    const { accesosDeRol } = await import('../src/services/accesos.js');
    const config = { equipo: { roles_personalizados: [{ id: 'r1', nombre: 'Mira todo', base: 'viewer', secciones: { contactos: 'editar', embudo: 'no' } }] } };
    assert.deepEqual([accesosDeRol(config, 'r1', 'viewer').contactos, accesosDeRol(config, 'r1', 'viewer').embudo], ['ver', 'no'], 'un rol propio armado sobre solo lectura, tampoco');
    assert.equal(accesosDeRol({ equipo: { accesos: { vendedor: { contactos: 'editar' } } } }, 'vendedor').contactos, 'editar', 'ventas sí edita');
  });

  it('Hoy sin una sección no deja ni sus números', async () => {
    const { recortarHoy } = await import('../src/routes/hoy.js');
    const h = { esperan: [], reuniones: [{ id: 1 }], tareas: { vencidas: [], hoy: [] }, oportunidades: { atrasadas: [], sin_paso: [], quietas: [] }, turnos: { hoy: [{ id: 1 }] }, numeros: { reuniones_semana: 4, turnos_semana: 9, atendidos_semana: 7, no_vinieron_semana: 1, abiertas: 3 }, graficos: { agenda: [1, 2], etapas: [] } };
    const sinTurnos = recortarHoy(h, { turnos: 'no', agenda: 'no' });
    assert.equal(sinTurnos.turnos, null);
    assert.deepEqual([sinTurnos.numeros.turnos_semana, sinTurnos.numeros.atendidos_semana, sinTurnos.numeros.no_vinieron_semana, sinTurnos.numeros.reuniones_semana], [0, 0, 0, 0]);
    assert.deepEqual(sinTurnos.graficos.agenda, []);
    assert.equal(sinTurnos.numeros.abiertas, 3, 'lo del Embudo, que sí ve, queda');
    assert.equal(h.numeros.turnos_semana, 9, 'no toca el original');
  });

  it('el límite de pedidos de un día no se pierde cuando hay muchas claves', async () => {
    const { dentroDelLimite, _cubetas } = await import('../src/lib/limite.js');
    const larga = `control-dia-${randomUUID()}`;
    assert.equal(dentroDelLimite(larga, 1, 86_400_000), true);
    // Muchas claves de ventana corta disparan la limpieza
    for (let i = 0; i < 5100; i++) dentroDelLimite(`control-corta-${i}-${larga}`, 5, 1);
    await new Promise((r) => setTimeout(r, 5));
    dentroDelLimite(`control-corta-ultima-${larga}`, 5, 1);
    assert.equal(dentroDelLimite(larga, 1, 86_400_000), false, 'sigue contando: antes la limpieza la borraba y el límite de un día duraba lo que la ventana más corta');
    for (const k of _cubetas.keys()) if (k.includes(larga)) _cubetas.delete(k);
  });

  it('borrar un rol propio devuelve a la persona a su rol de base', async () => {
    const r = await call('DELETE', `/api/roles/${rolCadete.id}`, { as: dueña });
    assert.equal(r.status, 200);
    const { data } = await db.from('team_members').select('rol_personalizado, role').eq('id', cadete.memberId).single();
    assert.deepEqual(data, { rol_personalizado: null, role: 'vendedor' });
    const l = await call('GET', '/api/leads', { as: cadete });
    assert.equal(l.status, 200, 'vuelve a ver el embudo');
  });
});

describe('varias empresas por dueño (FB-G2)', () => {
  let segunda;
  it('la dueña crea otra empresa con su logo y pasa de una a otra', async () => {
    await db.from('workspaces').update({ logo_url: 'https://ejemplo.test/logo.png', brand_color: '#123456' }).eq('id', ws.id);
    const nombre = `Sucursal ${randomBytes(2).toString('hex')}`;
    const r = await call('POST', '/api/me/empresas', { as: dueña, body: { nombre } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    segunda = r.body.empresa.id;
    creadas.push(segunda);
    const { data: w } = await db.from('workspaces').select('logo_url, brand_color, config').eq('id', segunda).single();
    assert.equal(w.logo_url, 'https://ejemplo.test/logo.png', 'copia el logo de la actual');
    assert.equal(w.config.primer_ingreso, 'pendiente');

    const mias = await call('GET', '/api/me/empresas', { as: dueña });
    assert.ok(mias.body.empresas.some((e) => e.id === segunda && e.rol === 'owner'));
    const alla = await call('GET', '/api/workspace', { as: dueña, headers: { 'x-halyon-empresa': segunda } });
    assert.equal(alla.status, 200);
    assert.equal(alla.body.workspace.id, segunda);
  });

  it('cada equipo ve solo lo suyo', async () => {
    await db.from('contacts').insert({ workspace_id: ws.id, name: 'Cliente de la primera' });
    const enLaSegunda = await call('GET', '/api/contacts', { as: dueña, headers: { 'x-halyon-empresa': segunda } });
    assert.equal(enLaSegunda.status, 200);
    assert.ok(!(enLaSegunda.body.contacts ?? enLaSegunda.body.contactos ?? []).some((c) => c.name === 'Cliente de la primera'));
    const ajeno = await call('GET', '/api/workspace', { as: vendedor, headers: { 'x-halyon-empresa': segunda } });
    assert.equal(ajeno.status, 403, 'el equipo de la primera no entra a la segunda');
  });

  it('una empresa creada durante la prueba de 7 días vence el mismo día que la primera', async () => {
    const { data: antes } = await db.from('workspaces').select('config').eq('id', ws.id).single();
    const hasta = new Date(Date.now() + 5 * 86_400_000).toISOString();
    const prueba = { plan: 'negocio', vuelve_a: 'prueba', desde: new Date().toISOString(), hasta, avisos: { 3: new Date().toISOString() }, vencida_at: null };
    await db.from('workspaces').update({ config: { ...antes.config, plan: { id: 'negocio', nombre: 'Negocio' }, prueba } }).eq('id', ws.id);
    try {
      const r = await call('POST', '/api/me/empresas', { as: dueña, body: { nombre: `En prueba ${randomBytes(2).toString('hex')}` } });
      assert.equal(r.status, 201, JSON.stringify(r.body));
      creadas.push(r.body.empresa.id);
      const { data: w } = await db.from('workspaces').select('config').eq('id', r.body.empresa.id).single();
      assert.equal(w.config.plan?.id, 'negocio', 'arranca con el mismo plan');
      assert.equal(w.config.prueba?.hasta, hasta, 'y vence el mismo día: no se queda con el plan de la prueba para siempre');
      assert.deepEqual(w.config.prueba?.avisos, {}, 'sus avisos de vencimiento son propios');
      // Con la prueba ya vencida no se copia nada: la actual ya está en el plan gratis
      await db.from('workspaces').update({ config: { ...antes.config, plan: { id: 'prueba', nombre: 'Prueba' }, prueba: { ...prueba, vencida_at: new Date().toISOString() } } }).eq('id', ws.id);
      const v = await call('POST', '/api/me/empresas', { as: dueña, body: { nombre: `Después ${randomBytes(2).toString('hex')}` } });
      assert.equal(v.status, 201, JSON.stringify(v.body));
      creadas.push(v.body.empresa.id);
      const { data: w2 } = await db.from('workspaces').select('config').eq('id', v.body.empresa.id).single();
      assert.equal(w2.config.plan?.id, 'prueba');
      assert.equal(w2.config.prueba, undefined);
    } finally {
      await db.from('workspaces').update({ config: antes.config }).eq('id', ws.id);
    }
  });

  it('auditoría 14/10: desde una empresa con plan pago, la nueva arranca en Gratis (sin extras ni la IA comprada)', async () => {
    const { data: antes } = await db.from('workspaces').select('config').eq('id', ws.id).single();
    const pago = { id: 'pro', nombre: 'Pro', extras: { cuentas: 3, pos: true } };
    await db.from('workspaces').update({ config: { ...antes.config, plan: pago, prueba: undefined, ia: { tope_usd_mes: 40, extra_usd: 20 }, cobro: { suscripcion: 'sub_prueba' } } }).eq('id', ws.id);
    try {
      const r = await call('POST', '/api/me/empresas', { as: dueña, body: { nombre: `Desde pago ${randomBytes(2).toString('hex')}` } });
      assert.equal(r.status, 201, JSON.stringify(r.body));
      creadas.push(r.body.empresa.id);
      const { data: w } = await db.from('workspaces').select('config').eq('id', r.body.empresa.id).single();
      assert.equal(w.config.plan?.id, 'prueba', 'arranca en Gratis');
      assert.ok(!w.config.plan?.extras?.pos && !w.config.plan?.extras?.cuentas, 'sin los extras pagos');
      assert.equal(w.config.ia?.extra_usd, undefined, 'sin la IA comprada');
      assert.equal(w.config.cobro, undefined);
    } finally {
      await db.from('workspaces').update({ config: antes.config }).eq('id', ws.id);
    }
  });

  it('solo un dueño crea empresas', async () => {
    const r = await call('POST', '/api/me/empresas', { as: vendedor, body: { nombre: 'No debería' } });
    assert.equal(r.status, 403);
  });
});

describe('Mi cuenta (FB-G1)', () => {
  it('la persona cambia su nombre y su teléfono', async () => {
    const r = await call('PATCH', '/api/yo', { as: vendedor, body: { name: 'Vero Ventas', telefono: '+54 9 249 400-1111' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.me.telefono, '+54 9 249 400-1111');
    const w = await call('GET', '/api/workspace', { as: vendedor });
    assert.equal(w.body.me.telefono, '+54 9 249 400-1111');
    assert.equal((await call('PATCH', '/api/yo', { as: vendedor, body: { telefono: 'no es un teléfono' } })).status, 400);
  });
});
