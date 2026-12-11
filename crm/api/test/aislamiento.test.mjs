// Aislamiento entre empresas (handoff 4.8): un usuario de la empresa A no
// puede leer ni cambiar nada de la empresa B, en ninguna ruta.
// B carga un dato de cada tipo; A prueba cada ruta con los ids de B, las
// listas no muestran nada de B y las altas de A no pueden apuntar a B.
process.env.GOOGLE_MODE = 'simulado';
process.env.EMAIL_MODE = 'simulado';
process.env.IA_MODE = 'simulado';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';
import { ROUTES } from '../src/routes/index.js';

const MARCA = `SECRETO-B-${randomBytes(4).toString('hex')}`;
let A;
let B;
let a;
let b;
const ids = {};

before(async () => {
  // Las dos con mesas y tarjeta de fidelidad (Bloque 12), así esas rutas llegan hasta mirar de quién es el dato
  const extra = { plantillas: ['ventas', 'turnos'], appointments_enabled: true, ai_features_enabled: true, config: { turnos: { tipo: 'gastronomia' }, fidelidad: { activa: true }, pedidos: { usar: true, caja: true } } };
  A = await createWorkspace({ name: 'Empresa A', members: [{ role: 'owner' }], extra });
  B = await createWorkspace({ name: 'Empresa B', members: [{ role: 'owner' }, { role: 'vendedor' }], extra });
  a = A.users[0];
  b = B.users[0];
  const crear = async (ruta, body, clave) => {
    const r = await call('POST', ruta, { as: b, body });
    assert.ok(r.status < 300, `${ruta}: ${JSON.stringify(r.body)}`);
    return r.body[clave];
  };
  ids.contacto = (await crear('/api/contacts', { name: `${MARCA} contacto`, phone: '+5492494999777' }, 'contact')).id;
  ids.lead = (await crear('/api/leads', { title: `${MARCA} oportunidad`, contact_id: ids.contacto }, 'lead')).id;
  ids.tarea = (await crear('/api/tasks', { title: `${MARCA} tarea`, contact_id: ids.contacto }, 'task')).id;
  ids.proyecto = (await crear('/api/projects', { name: `${MARCA} proyecto`, lead_id: ids.lead }, 'project')).id;
  ids.nota = (await crear('/api/notas', { texto: `${MARCA} nota`, contact_id: ids.contacto }, 'nota')).id;
  // CV-171: un ticket de ayuda de B
  ids.ticket = (await crear('/api/ayuda/tickets', { asunto: `${MARCA} ticket`, texto: `${MARCA} no anda algo` }, 'ticket')).id;
  const inicio = new Date(Date.now() + 3 * 86_400_000);
  ids.reunion = (await crear('/api/reuniones', { titulo: `${MARCA} reunión`, inicio: inicio.toISOString(), fin: new Date(inicio.getTime() + 1_800_000).toISOString(), contact_id: ids.contacto }, 'reunion')).id;
  const sn = await call('POST', '/api/snippets', { as: b, body: { label: `${MARCA} respuesta`, body: `${MARCA} texto`, shortcut: 'secreto' } });
  ids.snippet = sn.body.snippet?.id;
  ids.servicio = (await crear('/api/turnos/servicios', { name: `${MARCA} servicio`, duration_minutes: 30 }, 'servicio')).id;
  ids.persona = (await crear('/api/turnos/equipo', { name: `${MARCA} persona` }, 'persona')).id;
  ids.turno = (await crear('/api/turnos', { servicio_id: ids.servicio, inicio: inicio.toISOString(), contacto_id: ids.contacto, forzar: true }, 'turno')).id;
  const { data: conv } = await db.from('conversaciones').insert({ workspace_id: B.id, cuenta: 'cuenta:b', contacto_ref: '+5492494999777', contact_id: ids.contacto, ultimo_mensaje_texto: `${MARCA} mensaje` }).select('id').single();
  ids.charla = conv.id;
  const { data: firma } = await db.from('pending_signups').insert({ workspace_id: B.id, firebase_uid: `x-${randomBytes(4).toString('hex')}`, email: 'quiere@test.halyon', status: 'pending' }).select('id').single();
  ids.solicitud = firma.id;
  ids.miembro = B.users[1].memberId;
  // Una cuenta de Instagram de B (por Zernio) y un comentario en ella
  const { data: cuenta } = await db
    .from('cuentas_canal')
    .insert({ workspace_id: B.id, canal: 'instagram', nombre: `${MARCA} cuenta`, clave: `ig:b-${randomBytes(4).toString('hex')}`, proveedor: 'zernio', proveedor_cuenta_id: `b-${randomBytes(6).toString('hex')}`, estado: 'conectada' })
    .select('id')
    .single();
  ids.cuenta = cuenta.id;
  const { data: comentario } = await db
    .from('comentarios')
    .insert({ workspace_id: B.id, cuenta_id: cuenta.id, plataforma: 'instagram', externo_id: `cm-${randomBytes(4).toString('hex')}`, post_externo_id: 'post-b', texto: `${MARCA} comentario`, autor_usuario: 'alguien' })
    .select('id')
    .single();
  ids.comentario = comentario.id;
  // Un rol propio de B (FB-G4): A no lo puede cambiar ni borrar
  ids.rol = (await crear('/api/roles', { nombre: `${MARCA} rol`, base: 'vendedor' }, 'rol')).id;
  // Una corrección del agente de B (D3, Bloque 9): A no la puede borrar
  ids.correccion = (await crear('/api/ajustes/bot/correcciones', { cliente: `${MARCA} pregunta`, deberia: `${MARCA} respuesta` }, 'correcciones'))[0].id;
  // Un dispositivo con avisos de la dueña de B (A5.3): A no lo puede cambiar ni quitar
  const { data: disp } = await db
    .from('dispositivos_push')
    .insert({ workspace_id: B.id, member_id: b.memberId, endpoint: `https://push.test/${randomBytes(6).toString('hex')}`, p256dh: 'x'.repeat(20), auth: 'y'.repeat(10), nombre: `${MARCA} celu` })
    .select('id')
    .single();
  ids.dispositivo = disp.id;
  // Una mesa, una reserva y una gift card de B (Bloque 12)
  ids.mesa = (await crear('/api/turnos/salon/mesas', { nombre: `${MARCA} mesa`, capacidad: 4 }, 'mesa')).id;
  ids.reserva = (await crear('/api/turnos/salon/reservas', { inicio: new Date(inicio.getTime() + 86_400_000).toISOString(), personas: 2, mesa_id: ids.mesa, contacto_id: ids.contacto, notas: `${MARCA} reserva` }, 'reserva')).id;
  ids.gift = (await crear('/api/turnos/fidelidad/gift-cards', { concepto: `${MARCA} regalo`, para_nombre: `${MARCA} para`, para_contacto_id: ids.contacto }, 'gift_card')).id;
  await call('POST', `/api/turnos/fidelidad/cliente/${ids.contacto}/sumar`, { as: b, body: { motivo: `${MARCA} sello` } });
  // Un producto y su categoría (Bloque 11), y una nota de voz en la charla de B (Bloque 10)
  ids.categoria = (await crear('/api/product-categories', { name: `${MARCA} categoría` }, 'category')).id;
  ids.producto = (await crear('/api/products', { name: `${MARCA} producto`, precio: 1000, category_id: ids.categoria }, 'product')).id;
  // CV-170: un pedido de B
  ids.pedido = (await crear('/api/pedidos', { cliente_nombre: `${MARCA} cliente`, notas: `${MARCA} pedido`, items: [{ product_id: ids.producto, cantidad: 1 }] }, 'pedido')).id;
  // CV-186 y CV-189: un cupón de B y un movimiento de la cuenta corriente de su cliente
  ids.cupon = (await crear('/api/cupones', { codigo: `B${randomBytes(3).toString('hex').toUpperCase()}`, tipo: 'monto', valor: 100 }, 'cupon')).id;
  // CV-210: una promo de B (14/10, auditoría: faltaba en esta prueba)
  const { data: promo, error: ePromo } = await db.from('promociones').insert({ workspace_id: B.id, nombre: `${MARCA} promo`, tipo: 'porcentaje', valor: 10 }).select('id').single();
  assert.equal(ePromo, null, JSON.stringify(ePromo));
  ids.promo = promo.id;
  await call('PUT', `/api/contacts/${ids.contacto}/cuenta`, { as: b, body: { habilitada: true } });
  ids.movimiento = (await crear(`/api/contacts/${ids.contacto}/cuenta/movimientos`, { monto: 100, ajuste: 'resta', nota: `${MARCA} ajuste`, operacion: randomUUID() }, 'movimientos'))[0].id;
  const { data: audio, error: eAudio } = await db
    .from('mensajes')
    .insert({ workspace_id: B.id, conversacion_id: ids.charla, channel: 'whatsapp', direction: 'inbound', waba_phone: 'cuenta:b', contact_phone: '+5492494999777', type: 'audio', body: `${MARCA} audio`, transcripcion: `${MARCA} lo que dijo`, sent_at: new Date().toISOString() })
    .select('id')
    .single();
  assert.equal(eAudio, null, JSON.stringify(eAudio));
  ids.mensaje = audio.id;
  // Una clase con un alumno fijo de B (CL1, Bloque 17 bis)
  const claseB = await crear('/api/turnos/servicios', { name: `${MARCA} clase`, duration_minutes: 60, cupo: 3, horarios_fijos: { 1: ['18:00'] } }, 'servicio');
  ids.fija = (await crear('/api/turnos/fijas', { contacto_id: ids.contacto, horarios: [{ servicio_id: claseB.id, dia: 1, hora: '18:00' }], notas: `${MARCA} fija` }, 'fija')).id;
  // Una sugerencia del Laboratorio de B (05/10): A no la puede agregar ni descartar
  ids.sugerencia = randomUUID();
  const { data: wB } = await db.from('workspaces').select('config').eq('id', B.id).single();
  const aprendizaje = { cuando: new Date().toISOString(), respuestas_leidas: 1, sugerencias: [{ id: ids.sugerencia, texto: `${MARCA} sugerencia`, ejemplo: null, estado: 'nueva', cuando: new Date().toISOString() }] };
  const { error: eSug } = await db.from('workspaces').update({ config: { ...wB.config, bot: { ...(wB.config?.bot ?? {}), aprendizaje } } }).eq('id', B.id);
  assert.equal(eSug, null, JSON.stringify(eSug));
});

after(async () => {
  await db.from('pending_signups').delete().eq('workspace_id', B.id);
  await db.from('appointments').delete().in('workspace_id', [A.id, B.id]);
  await db.from('inscripciones_fijas').delete().in('workspace_id', [A.id, B.id]);
  for (const t of ['gift_cards', 'fidelidad_tarjetas', 'reservations', 'resources', 'products', 'product_categories', 'mensajes']) await db.from(t).delete().in('workspace_id', [A.id, B.id]);
  await db.from('tickets').delete().in('workspace_id', [A.id, B.id]);
  await db.from('conversaciones').delete().in('workspace_id', [A.id, B.id]);
  await cleanup();
  await stopApi();
});

// Qué id de B va en cada ruta y con qué cuerpo se intenta cambiar
const DESTINO = [
  [/^\/api\/contacts\/:id/, 'contacto', { name: 'hackeado' }],
  [/^\/api\/leads\/:id/, 'lead', { title: 'hackeado' }],
  [/^\/api\/tasks\/:id/, 'tarea', { title: 'hackeado' }],
  [/^\/api\/projects\/:id/, 'proyecto', { name: 'hackeado' }],
  [/^\/api\/notas\/:id/, 'nota', { texto: 'hackeado' }],
  [/^\/api\/ayuda\/tickets\/:id/, 'ticket', { texto: 'hackeado' }],
  // CV-170
  [/^\/api\/pedidos\/:id/, 'pedido', { notas: 'hackeado', estado: 'cancelado', pago_forma: 'efectivo' }],
  [/^\/api\/cupones\/:id/, 'cupon', { valor: 99, activo: false }],
  [/^\/api\/promociones\/:id/, 'promo', { nombre: 'hackeado', activa: false }],
  [/^\/api\/cuenta\/movimientos\/:id/, 'movimiento', {}],
  [/^\/api\/reuniones\/:id/, 'reunion', { titulo: 'hackeado' }],
  [/^\/api\/snippets\/:id/, 'snippet', { label: 'hackeado', body: 'hackeado' }],
  [/^\/api\/turnos\/salon\/mesas\/:id/, 'mesa', { nombre: 'hackeado' }],
  [/^\/api\/turnos\/salon\/reservas\/:id/, 'reserva', { estado: 'cancelled', notas: 'hackeado' }],
  [/^\/api\/turnos\/fidelidad\/cliente\/:id/, 'contacto', { cantidad: 5, motivo: 'hackeado' }],
  [/^\/api\/turnos\/fidelidad\/gift-cards\/:id/, 'gift', { monto: 1, nota: 'hackeado' }],
  [/^\/api\/turnos\/clientes\/:id\/preferencias/, 'contacto', { nota: 'hackeado' }],
  [/^\/api\/turnos\/servicios\/:id/, 'servicio', { name: 'hackeado' }],
  [/^\/api\/turnos\/equipo\/:id/, 'persona', { name: 'hackeado' }],
  // CL1 (Bloque 17 bis): la inscripción fija de un alumno de B
  [/^\/api\/turnos\/fijas\/:id/, 'fija', { estado: 'activa', motivo: 'hackeado', inicio: new Date().toISOString() }],
  [/^\/api\/turnos\/:id/, 'turno', { notas: 'hackeado' }],
  // El audio va primero: si no, la regla general de las charlas la tapa
  [/^\/api\/conversaciones\/:id\/mensajes\/:mensaje\/audio/, 'charla', {}],
  [/^\/api\/conversaciones\/:id/, 'charla', { texto: 'hackeado', estado: 'archivada', datos: { ciudad: 'hackeado' } }],
  [/^\/api\/products\/:id/, 'producto', { name: 'hackeado', precio: 1 }],
  [/^\/api\/product-categories\/:id/, 'categoria', { name: 'hackeado' }],
  [/^\/api\/team\/pending-signups\/:id/, 'solicitud', { role: 'owner' }],
  [/^\/api\/team\/:id/, 'miembro', { role: 'owner' }],
  [/^\/api\/canales\/:id/, 'cuenta', { nombre: 'hackeado' }],
  [/^\/api\/comentarios\/:id/, 'comentario', { texto: 'hackeado', estado: 'visto', ocultar: true }],
  [/^\/api\/roles\/:id/, 'rol', { nombre: 'hackeado', secciones: { embudo: 'no' } }],
  [/^\/api\/yo\/avisos\/dispositivos\/:id/, 'dispositivo', { nombre: 'hackeado', apagados: ['mensaje'] }],
  [/^\/api\/ajustes\/bot\/correcciones\/:id/, 'correccion', {}],
  [/^\/api\/ajustes\/bot\/aprender\/:id/, 'sugerencia', { estado: 'agregada' }],
  // Bloque 16 bis: el agente de un WhatsApp de B
  [/^\/api\/ajustes\/bot\/numero\/:id/, 'cuenta', { tareas: ['atencion'], prompt: 'hackeado' }],
];

// Las rutas con más de un id: qué dato de B va en cada uno
const OTROS_IDS = { mensaje: 'mensaje' };

// Rutas que no son de datos de una empresa (o que llaman a servicios externos)
// (los productos salieron de acá en la pasada de control: desde el Bloque 11 son de cada empresa que vende)
// El panel de soporte (CV-19) es de plataforma como Super Admin: lo prueba test/soporte-halyon.test.mjs
const FUERA = [/^\/api\/super\//, /^\/api\/soporte\//, /^\/api\/integrations\/:provider/, /^\/api\/calendar\/events\/:id/];

describe('aislamiento: rutas con el id de otra empresa', () => {
  for (const [metodo, ruta] of ROUTES) {
    if (!ruta.includes(':') || FUERA.some((r) => r.test(ruta))) continue;
    const destino = DESTINO.find(([r]) => r.test(ruta));
    it(`${metodo} ${ruta}`, async () => {
      assert.ok(destino, `falta decir qué id de B usar en ${ruta}`);
      const [, clave, cuerpo] = destino;
      assert.ok(ids[clave], `no hay ${clave} de B`);
      // Cada id de la ruta con un dato de B (el primero, el de la regla; los demás, por su nombre)
      let primero = true;
      const conIds = ruta.replace(/:([a-z_]+)/gi, (_m, nombre) => {
        const id = primero ? ids[clave] : ids[OTROS_IDS[nombre]];
        primero = false;
        assert.ok(id, `no hay un dato de B para :${nombre} en ${ruta}`);
        return id;
      });
      const r = await call(metodo, conIds, { as: a, body: metodo === 'GET' || metodo === 'DELETE' ? undefined : { ...cuerpo, con: ids.contacto } });
      // 415: la foto de un producto se rechaza por el tipo de archivo antes de mirar nada
      assert.ok([400, 403, 404, 409, 415].includes(r.status), `${metodo} ${ruta} respondió ${r.status}: ${JSON.stringify(r.body).slice(0, 200)}`);
      assert.ok(!JSON.stringify(r.body).includes(MARCA), 'no muestra datos de B');
    });
  }
});

describe('aislamiento: listas y búsquedas', () => {
  for (const [metodo, ruta] of ROUTES) {
    if (metodo !== 'GET' || ruta.includes(':') || FUERA.some((r) => r.test(ruta))) continue;
    it(`GET ${ruta}`, async () => {
      const r = await call('GET', ruta, { as: a });
      assert.ok(!JSON.stringify(r.body).includes(MARCA), `${ruta} muestra datos de B`);
    });
  }

  it('los filtros con ids de B no muestran nada', async () => {
    for (const q of [
      `/api/leads?contact_id=${ids.contacto}`,
      `/api/tasks?contact_id=${ids.contacto}`,
      `/api/tasks?lead_id=${ids.lead}`,
      `/api/projects?contact_id=${ids.contacto}`,
      `/api/notas?contact_id=${ids.contacto}`,
      `/api/notas?lead_id=${ids.lead}`,
      `/api/turnos?contacto=${ids.contacto}`,
      `/api/turnos/libres?servicio=${ids.servicio}&dia=2030-01-07`,
      `/api/reuniones?contact_id=${ids.contacto}`,
      `/api/contacts?q=${MARCA}`,
      `/api/turnos/clases?dia=${new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10)}`,
      `/api/turnos/salon?dia=${new Date(Date.now() + 4 * 86_400_000).toISOString().slice(0, 10)}`,
      `/api/turnos/salon/libres?dia=${new Date(Date.now() + 4 * 86_400_000).toISOString().slice(0, 10)}&personas=2`,
      `/api/turnos/para-volver`,
      `/api/products?category_id=${ids.categoria}`,
      `/api/notas?conversacion=${ids.charla}`,
    ]) {
      const r = await call('GET', q, { as: a });
      assert.ok(!JSON.stringify(r.body).includes(MARCA), `${q} muestra datos de B`);
      assert.ok(!JSON.stringify(r.body).includes(ids.contacto), `${q} menciona un id de B`);
    }
  });
});

describe('aislamiento: altas que apuntan a datos de B', () => {
  const inicio = new Date(Date.now() + 5 * 86_400_000).toISOString();
  const fin = new Date(Date.now() + 5 * 86_400_000 + 1_800_000).toISOString();
  const intentos = () => [
    ['/api/leads', { title: 'X', contact_id: ids.contacto }],
    ['/api/tasks', { title: 'X', contact_id: ids.contacto }],
    ['/api/tasks', { title: 'X', lead_id: ids.lead }],
    ['/api/tasks', { title: 'X', project_id: ids.proyecto }],
    ['/api/tasks', { title: 'X', assigned_to: ids.miembro }],
    ['/api/projects', { name: 'X', lead_id: ids.lead }],
    ['/api/projects', { name: 'X', contact_id: ids.contacto }],
    ['/api/notas', { texto: 'X', contact_id: ids.contacto }],
    ['/api/notas', { texto: 'X', lead_id: ids.lead }],
    ['/api/reuniones', { titulo: 'X', inicio, fin, contact_id: ids.contacto }],
    ['/api/reuniones', { titulo: 'X', inicio, fin, lead_id: ids.lead }],
    ['/api/turnos', { servicio_id: ids.servicio, inicio, nombre: 'X', forzar: true }],
    ['/api/turnos', { servicio_id: ids.servicio, inicio, contacto_id: ids.contacto, forzar: true }],
    ['/api/turnos/salon/reservas', { inicio, personas: 2, mesa_id: ids.mesa, nombre: 'X' }],
    ['/api/turnos/salon/reservas', { inicio, personas: 2, contacto_id: ids.contacto }],
    ['/api/turnos/fidelidad/gift-cards', { concepto: 'X', para_contacto_id: ids.contacto }],
  ];
  it('no se puede', async () => {
    for (const [ruta, body] of intentos()) {
      const r = await call('POST', ruta, { as: a, body });
      assert.ok(r.status >= 400, `${ruta} ${JSON.stringify(body)} respondió ${r.status}`);
    }
    // Cambiar algo propio para que apunte a B tampoco
    const propio = (await call('POST', '/api/leads', { as: a, body: { title: 'De A' } })).body.lead;
    const r = await call('PATCH', `/api/leads/${propio.id}`, { as: a, body: { contact_id: ids.contacto } });
    assert.ok(r.status >= 400, `PATCH lead con contacto de B: ${r.status}`);
    const r2 = await call('PATCH', `/api/leads/${propio.id}`, { as: a, body: { assigned_to: ids.miembro } });
    assert.ok(r2.status >= 400, `PATCH lead asignado a alguien de B: ${r2.status}`);
    // Lo nuevo de la etapa 4: con datos propios, apuntar a una mesa, una persona, una categoría o un rol de B
    for (const [ruta, body] of [
      ['/api/turnos', { servicio_id: null, inicio, nombre: 'X', persona_id: ids.persona, forzar: true }],
      ['/api/products', { name: 'De A', category_id: ids.categoria }],
      ['/api/team/invite', { email: `alguien-${randomBytes(3).toString('hex')}@test.halyon`, role: 'vendedor', rol_personalizado: ids.rol }],
    ]) {
      const x = await call('POST', ruta, { as: a, body });
      assert.ok(x.status >= 400, `${ruta} ${JSON.stringify(body)} respondió ${x.status}`);
    }
    const mesaA = (await call('POST', '/api/turnos/salon/mesas', { as: a, body: { nombre: 'Mesa de A', capacidad: 4 } })).body.mesa;
    const reservaA = (await call('POST', '/api/turnos/salon/reservas', { as: a, body: { inicio, personas: 2, mesa_id: mesaA.id, nombre: 'De A' } })).body.reserva;
    assert.ok(reservaA?.id, 'A reserva en su mesa');
    const aLaMesaDeB = await call('PATCH', `/api/turnos/salon/reservas/${reservaA.id}`, { as: a, body: { mesa_id: ids.mesa } });
    assert.ok(aLaMesaDeB.status >= 400, `pasar una reserva propia a una mesa de B: ${aLaMesaDeB.status}`);
    // Pedirle a Pipo seguimientos de oportunidades de B no devuelve nada de B
    const seguimientos = await call('POST', '/api/hoy/recuperar/preparar', { as: a, body: { ids: [ids.lead] } });
    assert.ok(!JSON.stringify(seguimientos.body).includes(MARCA), 'los seguimientos no muestran datos de B');
    assert.deepEqual(seguimientos.body.borradores ?? [], []);
  });

  it('los datos de B quedaron como estaban', async () => {
    const { data: c } = await db.from('contacts').select('name, deleted_at').eq('id', ids.contacto).single();
    assert.equal(c.name, `${MARCA} contacto`);
    assert.equal(c.deleted_at, null);
    const { data: l } = await db.from('leads').select('title, deleted_at').eq('id', ids.lead).single();
    assert.equal(l.title, `${MARCA} oportunidad`);
    const { data: m } = await db.from('team_members').select('role, deleted_at').eq('id', ids.miembro).single();
    assert.equal(m.role, 'vendedor');
    assert.equal(m.deleted_at, null);
    const { data: ch } = await db.from('conversaciones').select('estado').eq('id', ids.charla).single();
    assert.equal(ch.estado, 'abierta');
    const { count } = await db.from('mensajes').select('id', { count: 'exact', head: true }).eq('conversacion_id', ids.charla).neq('direction', 'inbound');
    assert.equal(count, 0, 'A no mandó mensajes en la charla de B');
    // Mesas, reservas, tarjeta y gift card de B (Bloque 12)
    const { data: mesa } = await db.from('resources').select('name, deleted_at').eq('id', ids.mesa).single();
    assert.deepEqual(mesa, { name: `${MARCA} mesa`, deleted_at: null });
    const { data: reserva } = await db.from('reservations').select('status, notes, deleted_at').eq('id', ids.reserva).single();
    assert.deepEqual(reserva, { status: 'confirmed', notes: `${MARCA} reserva`, deleted_at: null });
    const { data: gift } = await db.from('gift_cards').select('estado').eq('id', ids.gift).single();
    assert.equal(gift.estado, 'activa');
    const { data: tarjeta } = await db.from('fidelidad_tarjetas').select('saldo, canjes').eq('contact_id', ids.contacto).single();
    assert.deepEqual(tarjeta, { saldo: 1, canjes: 0 });
    const { data: contacto } = await db.from('contacts').select('preferencias').eq('id', ids.contacto).single();
    assert.deepEqual(contacto.preferencias, {});
    const { data: producto } = await db.from('products').select('name, precio, deleted_at').eq('id', ids.producto).single();
    assert.deepEqual({ ...producto, precio: Number(producto.precio) }, { name: `${MARCA} producto`, precio: 1000, deleted_at: null });
    const { data: categoria } = await db.from('product_categories').select('name, deleted_at').eq('id', ids.categoria).single();
    assert.deepEqual(categoria, { name: `${MARCA} categoría`, deleted_at: null });
    const { data: wB } = await db.from('workspaces').select('config').eq('id', B.id).single();
    assert.equal(wB.config.bot.aprendizaje.sugerencias[0].estado, 'nueva', 'la sugerencia de B sigue sin revisar');
  });
});
