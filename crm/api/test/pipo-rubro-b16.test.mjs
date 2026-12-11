// Bloque 16 de la etapa 5 · Pipo por rubro y Laboratorio de Pipo.
//  P1     Instrucciones y herramientas según el rubro (ventas, inmobiliaria,
//         turnos) y el tipo (de a uno, clases, mesas); con dos rubros, los dos.
//  P1     Herramientas nuevas de lectura, con los permisos y secciones del 15 bis.
//  P1 bis "Proponer respuesta" mira la etapa, lo que falta y lo pendiente antes
//         de ofrecer una cita; el apuro depende del rubro.
//  P4     Practicar según el rubro y el tipo; el resto del Laboratorio es de
//         dueños y administradores.
//  P5     Sin la guía del CRM, no inventa: dice que no sabe y a quién ir.
//  P6     "¿Qué podés hacer?" con la lista real (rubro, rol y lo habilitado).
//  DN     Guardar dato por dato, con el valor corregido, y descartar.
// IA, Zernio y mail simulados: no sale nada real ni se gasta.
process.env.IA_MODE = 'simulado';
process.env.ZERNIO_MODE = 'simulado';
process.env.EMAIL_MODE = 'simulado';
process.env.GOOGLE_MODE = 'simulado';

import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

const ia = await import('../src/services/ia.js');
const guia = await import('../src/services/pipo-guia.js');
const { diaLocal, instante } = await import('../src/services/turnos.js');
const { preguntaQuePuedo } = await import('../src/services/pipo-rubro.js');
const { elegirPractica, practicasDe } = await import('../src/services/pipo-practica.js');
const { perfilDe } = await import('../src/services/plantillas.js');
const { queFaltaAveriguar } = await import('../src/services/asistente.js');

const DIA_MS = 86_400_000;
const TODOS = [['08:00', '22:00']];
const SIEMPRE = { 0: TODOS, 1: TODOS, 2: TODOS, 3: TODOS, 4: TODOS, 5: TODOS, 6: TODOS };
const a = (dia, hhmm) => instante(dia, Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3))).toISOString();

/** El último pedido a la IA simulada para ese uso: el texto que le llegó y las herramientas. */
function ultimoPedido(uso) {
  const p = [...ia._pedidosIA()].reverse().find((x) => x.uso === uso);
  return p ? { sistema: p.mensajes[0]?.content ?? '', texto: JSON.stringify(p.mensajes), herramientas: p.herramientas ?? [] } : null;
}
const pedir = (as, texto, extra = {}) => call('POST', '/api/asistente', { as, body: { modo: 'ayuda', mensajes: [{ rol: 'usuario', texto }], ...extra } });

let vent; // ventas, con productos
let inmo; // inmobiliaria
let pelu; // turnos de a uno
let yoga; // clases con cupo
let resto; // mesas
let mixto; // ventas + turnos
const creados = [];

const turnos = (tipo) => ({ plantillas: ['turnos'], sales_enabled: false, appointments_enabled: true, primary_module: 'appointments', ai_features_enabled: true, config: { turnos: { tipo, horarios: SIEMPRE, intervalo: 60, anticipacion_horas: 0 } } });

async function cuentaDe(w) {
  const id = randomUUID();
  const clave = `cuenta:${id}`;
  await db.from('cuentas_canal').insert({ id, workspace_id: w.id, canal: 'whatsapp', nombre: 'WhatsApp', clave, proveedor: 'zernio', proveedor_cuenta_id: `acc-${id.slice(0, 6)}`, estado: 'conectada' });
  return clave;
}
async function contacto(w, name, extra = {}) {
  const { data, error } = await db.from('contacts').insert({ workspace_id: w.id, name, phone: `+549249${randomBytes(3).toString('hex').replace(/\D/g, '7').slice(0, 7).padEnd(7, '1')}`, ...extra }).select('id, name, phone').single();
  if (error) throw error;
  return data;
}
async function charla(w, c, texto) {
  const cuenta = w.cuenta ?? (w.cuenta = await cuentaDe(w));
  const ahora = new Date().toISOString();
  const { data: cv, error } = await db
    .from('conversaciones')
    .insert({ workspace_id: w.id, canal: 'whatsapp', cuenta, contacto_ref: c.phone, contact_id: c.id, ultimo_entrante_at: ahora, ultimo_mensaje_at: ahora, ultimo_mensaje_direccion: 'inbound', ultimo_mensaje_texto: texto })
    .select('id')
    .single();
  if (error) throw error;
  await db.from('mensajes').insert({ workspace_id: w.id, conversacion_id: cv.id, channel: 'whatsapp', direction: 'inbound', waba_phone: cuenta, contact_phone: c.phone, type: 'text', body: texto, sent_at: ahora });
  return cv.id;
}

before(async () => {
  // Ofrecen reuniones en su horario de atención porque lo eligieron (sin elegir, no ofrecerían)
  const conHorarios = { negocio: { horarios: SIEMPRE }, reuniones: { modo: 'atencion' } };
  vent = await createWorkspace({
    name: 'Ventas B16',
    members: [{ role: 'owner', name: 'Dueña' }, { role: 'vendedor', name: 'Vale' }, { role: 'viewer', name: 'Lectora' }],
    extra: { plantillas: ['ventas'], sales_enabled: true, ai_features_enabled: true, config: conHorarios },
  });
  inmo = await createWorkspace({
    name: 'Inmo B16',
    members: [{ role: 'owner', name: 'Dueño' }, { role: 'vendedor', name: 'Sin embudo' }, { role: 'operador', name: 'Sin propiedades' }],
    extra: { plantillas: ['inmobiliaria'], sales_enabled: true, ai_features_enabled: true, config: { ...conHorarios, equipo: { accesos: { vendedor: { embudo: 'no' }, operador: { proyectos: 'no' } }, permisos: { vendedor: { asistente: true }, operador: { asistente: true } } } } },
  });
  pelu = await createWorkspace({
    name: 'Pelu B16',
    members: [{ role: 'owner', name: 'Dueña' }, { role: 'vendedor', name: 'Sin turnos' }, { role: 'viewer', name: 'Lectura' }],
    extra: { ...turnos('servicios'), config: { ...turnos('servicios').config, equipo: { accesos: { vendedor: { turnos: 'no' } }, permisos: { vendedor: { asistente: true }, viewer: { asistente: true } } } } },
  });
  yoga = await createWorkspace({ name: 'Yoga B16', members: [{ role: 'owner', name: 'Profe' }], extra: turnos('clases') });
  resto = await createWorkspace({ name: 'Resto B16', members: [{ role: 'owner', name: 'Dueño' }], extra: turnos('gastronomia') });
  mixto = await createWorkspace({
    name: 'Mixto B16',
    members: [{ role: 'owner', name: 'Dueña' }],
    extra: { plantillas: ['ventas', 'turnos'], sales_enabled: true, appointments_enabled: true, ai_features_enabled: true, config: { ...conHorarios, turnos: { tipo: 'servicios', horarios: SIEMPRE, intervalo: 60, anticipacion_horas: 0 } } },
  });
  creados.push(vent, inmo, pelu, yoga, resto, mixto);

  // Ventas: un producto
  await db.from('products').insert({ workspace_id: vent.id, name: 'Página web B16', description: 'Landing con WhatsApp', precio: 150000, moneda: 'ARS', kind: 'servicio', active: true, share_token: randomBytes(16).toString('hex') });
  await db.from('products').insert({ workspace_id: mixto.id, name: 'Kit de cuidado B16', precio: 9000, moneda: 'ARS', kind: 'fisico', active: true, share_token: randomBytes(16).toString('hex') });

  // Inmobiliaria: dos propiedades (una en alquiler, otra en venta) y una consulta que busca alquilar
  await db.from('projects').insert({ workspace_id: inmo.id, name: 'Depto San Martín B16', stage: 'publicada', rubro_data: { operacion: 'alquiler', direccion: 'San Martín 845, Centro', ambientes: 2, precio: 420000, moneda_precio: 'ARS' }, share_enabled: true, share_token: `tok-b16-${randomBytes(8).toString('hex')}` });
  await db.from('projects').insert({ workspace_id: inmo.id, name: 'Casa con parque B16', stage: 'publicada', rubro_data: { operacion: 'venta', direccion: 'Los Aromos 230, Villa del Lago', ambientes: 4, precio: 118000, moneda_precio: 'USD' } });

  // Turnos de a uno: un servicio con turno online, una persona que atiende, un turno hoy y una clienta que no vuelve
  const { data: corte } = await db.from('services').insert({ workspace_id: pelu.id, name: 'Corte B16', slug: `corte-${randomBytes(3).toString('hex')}`, duration_minutes: 30, active: true, reserva_online: true }).select('id').single();
  pelu.corte = corte.id;
  const hoy = diaLocal(new Date());
  const ana = await contacto(pelu, 'Ana Turnos B16');
  pelu.ana = ana;
  await db.from('appointments').insert({ workspace_id: pelu.id, contact_id: ana.id, contact_name_snapshot: ana.name, service_id: corte.id, start_at: a(hoy, '21:00'), end_at: a(hoy, '21:30'), status: 'confirmed', source: 'manual' });
  // Y uno mañana, para que "sus próximos turnos" no dependa de la hora en que corre la prueba
  const manana = diaLocal(new Date(Date.now() + DIA_MS));
  await db.from('appointments').insert({ workspace_id: pelu.id, contact_id: ana.id, contact_name_snapshot: ana.name, service_id: corte.id, start_at: a(manana, '10:00'), end_at: a(manana, '10:30'), status: 'confirmed', source: 'manual' });
  const rosa = await contacto(pelu, 'Rosa Fiel B16');
  for (const dias of [130, 115, 100, 85]) {
    const d = diaLocal(new Date(Date.now() - dias * DIA_MS));
    await db.from('appointments').insert({ workspace_id: pelu.id, contact_id: rosa.id, contact_name_snapshot: rosa.name, service_id: corte.id, start_at: a(d, '10:00'), end_at: a(d, '10:30'), status: 'completed', source: 'manual' });
  }

  // Clases: una clase con cupo 5 hoy a la noche y una alumna anotada
  const horaClase = { [new Date(`${hoy}T12:00:00Z`).getUTCDay()]: ['21:00'] };
  const { data: clase } = await db.from('services').insert({ workspace_id: yoga.id, name: 'Yoga suave B16', slug: `yoga-${randomBytes(3).toString('hex')}`, duration_minutes: 60, cupo: 5, horarios_fijos: horaClase, active: true, reserva_online: true }).select('id').single();
  const alumna = await contacto(yoga, 'Alumna B16');
  await db.from('appointments').insert({ workspace_id: yoga.id, contact_id: alumna.id, contact_name_snapshot: alumna.name, service_id: clase.id, start_at: a(hoy, '21:00'), end_at: a(hoy, '22:00'), status: 'confirmed', source: 'manual' });

  // Mesas: dos mesas y una reserva hoy
  const { data: mesas } = await db.from('resources').insert([{ workspace_id: resto.id, type: 'mesa', name: 'Mesa 1 B16', capacity: 4, active: true }, { workspace_id: resto.id, type: 'mesa', name: 'Mesa 2 B16', capacity: 2, active: true }]).select('id');
  await db.from('reservations').insert({ workspace_id: resto.id, resource_id: mesas[0].id, contact_name: 'Familia Pérez B16', guests: 4, start_at: a(hoy, '21:00'), end_at: a(hoy, '23:00'), status: 'confirmed' });
});

after(async () => {
  guia._usarGuiaDePrueba(null);
  for (const w of creados) {
    for (const t of ['appointments', 'reservations', 'resources', 'services', 'products', 'reuniones', 'tasks', 'actividad', 'mensajes', 'conversaciones', 'cuentas_canal', 'notificaciones']) {
      await db.from(t).delete().eq('workspace_id', w.id);
    }
  }
  await cleanup();
  await stopApi();
});

// ═════════════════════════════════════════════════════════════════════════
describe('I1 · Pipo y el catálogo de productos', () => {
  it('la inmobiliaria no tiene catálogo de tienda (como el menú); ventas sí', async () => {
    const { modulosDe } = await import('../src/services/pipo-rubro.js');
    assert.equal((await modulosDe(inmo.id)).productos, false);
    assert.equal((await modulosDe(vent.id)).productos, true);
  });
});

describe('P1 · instrucciones y herramientas según el rubro y el tipo', () => {
  const herramientasDe = async (w, as = w.users[0]) => {
    const r = await pedir(as, 'Hola');
    assert.equal(r.status, 200, JSON.stringify(r.body));
    return ultimoPedido('asistente');
  };

  it('ventas: embudo, semáforo y productos; nada de turnos ni propiedades', async () => {
    const p = await herramientasDe(vent);
    assert.match(p.sistema, /Ventas: el equipo trabaja oportunidades en el Embudo/);
    assert.match(p.sistema, /semáforo/);
    assert.ok(p.herramientas.includes('buscar_productos'));
    assert.ok(p.herramientas.includes('resumen_ventas'), 'la dueña ve los números');
    for (const h of ['agenda_del_dia', 'huecos_libres', 'buscar_propiedades']) assert.ok(!p.herramientas.includes(h), h);
  });

  it('inmobiliaria: consultas, visitas y la cartera; primero operación, zona y presupuesto', async () => {
    const p = await herramientasDe(inmo);
    assert.match(p.sistema, /Inmobiliaria: las consultas/);
    assert.match(p.sistema, /visitas \(no reuniones\)/);
    assert.match(p.sistema, /operación, la zona, el presupuesto y los ambientes/);
    assert.ok(p.herramientas.includes('buscar_propiedades'));
    assert.ok(p.herramientas.includes('interesados_en_propiedad'));
    assert.ok(!p.herramientas.includes('buscar_productos'), 'productos es de ventas');
    assert.ok(!p.herramientas.includes('agenda_del_dia'));
  });

  it('turnos de a uno: turnos y clientes, sin oportunidades ni semáforo; agenda, huecos y "hace rato que no vienen"', async () => {
    const p = await herramientasDe(pelu);
    assert.match(p.sistema, /Turnos: el negocio atiende con turno, de a una persona/);
    assert.match(p.sistema, /No hables de oportunidades, embudo ni semáforo/);
    assert.ok(!/Ventas: el equipo/.test(p.sistema));
    for (const h of ['agenda_del_dia', 'huecos_libres', 'hace_rato_que_no_vienen']) assert.ok(p.herramientas.includes(h), h);
    assert.ok(!p.herramientas.includes('resumen_ventas'), 'sin ventas no hay números de ventas');
    assert.ok(!p.herramientas.includes('buscar_productos'));
  });

  it('clases y mesas, cada una con sus palabras', async () => {
    const y = await herramientasDe(yoga);
    assert.match(y.sistema, /Clases con cupo: a cada clase se anotan varios alumnos/);
    assert.ok(!/de a una persona/.test(y.sistema));
    const r = await herramientasDe(resto);
    assert.match(r.sistema, /Reservas de mesa: el lugar reserva mesas/);
    assert.match(r.sistema, /no de turnos/);
    const desc = JSON.stringify(ia._pedidosIA().at(-1).herramientas);
    assert.ok(desc.includes('huecos_libres'));
  });

  it('una empresa con ventas y turnos sabe de los dos', async () => {
    const p = await herramientasDe(mixto);
    assert.match(p.sistema, /más de una cosa/);
    assert.match(p.sistema, /Ventas: el equipo/);
    assert.match(p.sistema, /Turnos: el negocio atiende/);
    assert.ok(!/No hables de oportunidades/.test(p.sistema), 'con ventas, las oportunidades sí existen');
    for (const h of ['buscar_productos', 'agenda_del_dia', 'huecos_libres', 'resumen_ventas']) assert.ok(p.herramientas.includes(h), h);
  });
});

describe('P1 · las herramientas nuevas traen datos reales', () => {
  it('turnos: la agenda de hoy, los horarios libres y quién hace rato que no viene', async () => {
    const ag = await pedir(pelu.users[0], '¿Cómo viene la agenda de hoy?');
    assert.equal(ag.status, 200, JSON.stringify(ag.body));
    assert.match(ag.body.texto, /Ana Turnos B16/);
    assert.match(ag.body.texto, /Corte B16/);
    const libres = await pedir(pelu.users[0], '¿Qué huecos libres me quedan?');
    assert.match(libres.body.texto, /Corte B16: /);
    const vuelven = await pedir(pelu.users[0], '¿Quiénes hace rato que no vienen?');
    assert.match(vuelven.body.texto, /Rosa Fiel B16/);
    // Sin teléfonos en lo que le llega al modelo
    assert.ok(!ultimoPedido('asistente').texto.includes(pelu.ana.phone));
  });

  it('clases: anotados, cupo y lugares; mesas: reservas del día y mesa para 4', async () => {
    const c = await pedir(yoga.users[0], '¿Cómo viene la agenda de hoy?');
    assert.match(c.body.texto, /Yoga suave B16: 1 de 5 \(quedan 4\)/);
    const r = await pedir(resto.users[0], '¿Cómo viene la agenda de hoy?');
    assert.match(r.body.texto, /Familia Pérez B16, 4 personas/);
    const m = await pedir(resto.users[0], '¿Hay mesa para 4 el sábado?');
    assert.match(m.body.texto, /Horarios libres para 4/);
  });

  it('inmobiliaria: busca en la cartera por operación y dice a qué consultas ofrecer una propiedad', async () => {
    const c = await contacto(inmo, 'Lucas Busca B16');
    await db.from('leads').insert({ workspace_id: inmo.id, contact_id: c.id, title: 'Busca alquilar en el centro', stage: 'contactado', necesidad: 'alquiler', campos: { zona: 'centro', ambientes: '2', presupuesto: 'hasta $ 500.000' } });
    const b = await pedir(inmo.users[0], 'Buscame un depto para alquilar');
    assert.match(b.body.texto, /Depto San Martín B16/);
    assert.ok(!b.body.texto.includes('Casa con parque'), 'la de venta no sirve para alquilar');
    // Como lo pide el modelo real: el tipo y la zona en el texto ("departamento en el centro")
    const { ejecutarDelRubro } = await import('../src/services/pipo-rubro.js');
    const { empresaConPerfil } = await import('../src/services/bot.js');
    const { w, perfil } = await empresaConPerfil(inmo.id);
    const ctx = { ws: inmo.id, w, perfil, user: { role: 'owner', workspaceId: inmo.id }, accesos: null, modulos: {} };
    const porTexto = await ejecutarDelRubro('buscar_propiedades', { texto: 'deptos en el centro', operacion: 'alquiler' }, ctx);
    assert.deepEqual(porTexto.propiedades.map((p) => p.nombre), ['Depto San Martín B16']);
    assert.deepEqual((await ejecutarDelRubro('buscar_propiedades', { tipo: 'casa' }, ctx)).propiedades.map((p) => p.nombre), ['Casa con parque B16']);
    const i = await pedir(inmo.users[0], '¿A quién le ofrezco la propiedad san martín?');
    assert.match(i.body.texto, /Lucas Busca B16/);
  });

  it('ventas: busca productos con su precio', async () => {
    const r = await pedir(vent.users[0], '¿Qué productos tenemos?');
    assert.match(r.body.texto, /Página web B16: \$ 150\.000/);
  });
});

describe('P1 · permisos de las herramientas nuevas (como en el 15 bis)', () => {
  it('sin la sección Turnos no se le ofrecen, y si el modelo las pide igual, no se ejecutan', async () => {
    const r = await pedir(pelu.users[1], '¿Cómo viene la agenda de hoy?');
    assert.equal(r.status, 200);
    const p = ultimoPedido('asistente');
    assert.ok(!p.herramientas.includes('agenda_del_dia'));
    assert.ok(!p.herramientas.includes('hace_rato_que_no_vienen'));
    assert.match(r.body.texto, /Sin permiso/);
    assert.ok(!r.body.texto.includes('Ana Turnos B16'));
    assert.ok(!p.texto.includes('Ana Turnos B16'), 'al modelo no le llega el turno');
  });

  it('inmobiliaria: sin Embudo no ve a quién ofrecer; sin Proyectos no busca en la cartera', async () => {
    const sinEmbudo = await pedir(inmo.users[1], '¿A quién le ofrezco la propiedad san martín?');
    assert.ok(!ultimoPedido('asistente').herramientas.includes('interesados_en_propiedad'));
    assert.match(sinEmbudo.body.texto, /Sin permiso/);
    assert.ok(!sinEmbudo.body.texto.includes('Lucas'));
    const sinCartera = await pedir(inmo.users[2], 'Buscame un depto para alquilar');
    assert.ok(!ultimoPedido('asistente').herramientas.includes('buscar_propiedades'));
    assert.match(sinCartera.body.texto, /Sin permiso/);
    assert.ok(!sinCartera.body.texto.includes('San Martín'));
  });

  it('solo lectura: no se le ofrece crear tareas ni notas', async () => {
    await pedir(vent.users[2], 'Hola');
    const p = ultimoPedido('asistente');
    assert.ok(!p.herramientas.includes('crear_tarea'));
    assert.ok(!p.herramientas.includes('crear_nota'));
    assert.ok(p.herramientas.includes('mi_dia'));
  });

  it('otra empresa: las herramientas solo miran lo propio', async () => {
    const r = await pedir(mixto.users[0], '¿Qué productos tenemos?');
    assert.match(r.body.texto, /Kit de cuidado B16/);
    assert.ok(!r.body.texto.includes('Página web B16'));
  });
});

describe('P6 · "¿Qué podés hacer?" con la lista real', () => {
  it('reconoce la pregunta', () => {
    for (const t of ['¿Qué podés hacer?', 'que podes hacer', '¿En qué me podés ayudar?', 'Qué sabés hacer?']) assert.ok(preguntaQuePuedo(t), t);
    for (const t of ['¿Qué podés hacer con este cliente que no contesta?', 'hola']) assert.ok(!preguntaQuePuedo(t), t);
  });

  it('turnos: lista lo del rubro, sin semáforo ni números de ventas, y no gasta IA', async () => {
    const antes = ia._pedidosIA().length;
    const r = await pedir(pelu.users[0], '¿Qué podés hacer?');
    assert.equal(r.status, 200);
    assert.equal(ia._pedidosIA().length, antes, 'se responde sin llamar a la IA');
    assert.match(r.body.texto, /los turnos de un día/);
    assert.match(r.body.texto, /clientes hace rato que no vienen/);
    // Bloque 17 (P3): las tareas se proponen y se confirman
    assert.match(r.body.texto, /anotar una tarea/);
    assert.ok(!/semáforo|ventas del mes/.test(r.body.texto));
    assert.match(r.body.texto, /No mando mensajes/);
  });

  it('según el rol: sin Turnos no ofrece la agenda; solo lectura no ofrece tareas', async () => {
    const sinTurnos = await pedir(pelu.users[1], 'que podes hacer');
    assert.ok(!/turnos de un día|hace rato que no vienen/.test(sinTurnos.body.texto));
    const lectura = await pedir(vent.users[2], '¿Qué podés hacer?');
    assert.ok(!/anotar una tarea|guardar una nota|Proponerte acciones/.test(lectura.body.texto));
    assert.ok(!/números de la empresa/.test(lectura.body.texto));
  });

  it('inmobiliaria y clases, cada una con lo suyo', async () => {
    const i = await pedir(inmo.users[0], '¿Qué podés hacer?');
    assert.match(i.body.texto, /propiedades de la cartera/);
    assert.match(i.body.texto, /semáforo/);
    const y = await pedir(yoga.users[0], '¿Qué podés hacer?');
    assert.match(y.body.texto, /clases de un día con sus anotados/);
    assert.match(y.body.texto, /alumnos hace rato que no vienen/);
  });
});

describe('P5 · con la guía del CRM (CV-59), y sin inventar lo que no está', () => {
  it('las instrucciones dicen que busque en la guía y a quién derivar (dueña: Configuración y Halyon; ventas: quien administra)', async () => {
    await pedir(vent.users[0], '¿Cómo conecto el WhatsApp?');
    const d = ultimoPedido('asistente').sistema;
    assert.match(d, /buscar_en_la_ayuda/);
    assert.match(d, /ayuda\.halyon\.app/);
    assert.match(d, /no lo inventes ni supongas/);
    assert.match(d, /Configuración → Canales/);
    // Bloque 17: el soporte de Halyon es por mail (decisión de Maxi); el WhatsApp no se ofrece más
    assert.match(d, /Halyon por mail, a soporte@example\.com/);
    assert.ok(!/WhatsApp \+54|400-0456/.test(d), 'el WhatsApp de Halyon no se ofrece como soporte');
    await pedir(vent.users[1], '¿Cómo conecto el WhatsApp?');
    const v = ultimoPedido('asistente').sistema;
    assert.match(v, /quien administra el CRM en su empresa/);
    assert.ok(!v.includes('Configuración → Canales'), 'a ventas no le manda a una sección que no ve');
    assert.match(v, /Configuración → Laboratorio de Pipo/);
  });

  it('cuando se cargue la guía (B7), entra a las instrucciones según el rubro', async () => {
    guia._usarGuiaDePrueba([
      { id: 'wa', titulo: 'Conectar el WhatsApp', rubros: null, solo_gestion: true, texto: 'Configuración → Canales → Conectar WhatsApp.', link: '/crm/ajustes?seccion=canales' },
      { id: 'mesas', titulo: 'Cargar las mesas', rubros: ['turnos'], texto: 'En Reservas, el engranaje.', link: null },
    ]);
    try {
      await pedir(vent.users[0], 'Hola');
      const d = ultimoPedido('asistente').sistema;
      assert.match(d, /Guía del CRM/);
      assert.match(d, /Conectar el WhatsApp/);
      assert.ok(!d.includes('Cargar las mesas'), 'lo de otro rubro no entra');
      assert.ok(!d.includes('buscá primero con buscar_en_la_ayuda'), 'con la guía en las instrucciones no hace falta buscar');
      await pedir(vent.users[1], 'Hola');
      assert.ok(!ultimoPedido('asistente').sistema.includes('Conectar el WhatsApp'), 'lo de dueños no le llega a ventas');
    } finally {
      guia._usarGuiaDePrueba(null);
    }
  });
});

describe('P4 · practicar según el rubro y el tipo', () => {
  const practicar = (w, semilla = 0, practica = undefined, mensajes = []) => call('POST', '/api/asistente', { as: w.users[0], body: { modo: 'entrenador', semilla, mensajes, ...(practica ? { practica } : {}) } });

  it('un restaurante practica reservas de mesa (no "sacar un turno"); clases, anotarse', async () => {
    const r = await practicar(resto);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.practica, 'gastronomia');
    const p = ultimoPedido('entrenador').sistema;
    assert.match(p, /alguien que quiere reservar una mesa/);
    assert.ok(!/turno/.test(p));
    const y = await practicar(yoga);
    assert.equal(y.body.practica, 'clases');
    assert.match(ultimoPedido('entrenador').sistema, /anotarse a una clase/);
    const i = await practicar(inmo);
    assert.equal(i.body.practica, 'inmobiliaria');
  });

  it('con ventas y turnos se practica de los dos, y se puede elegir cuál', async () => {
    assert.deepEqual(practicasDe(perfilDe({ plantillas: ['ventas', 'turnos'], config: { turnos: { tipo: 'clases' } } })), ['ventas', 'clases']);
    assert.equal((await practicar(mixto, 0)).body.practica, 'ventas');
    assert.equal((await practicar(mixto, 1)).body.practica, 'servicios');
    assert.equal((await practicar(mixto, 0, 'servicios')).body.practica, 'servicios');
    // Lo que no es de la empresa no se practica
    assert.notEqual((await practicar(mixto, 0, 'inmobiliaria')).body.practica, 'inmobiliaria');
    const e = elegirPractica(perfilDe({ plantillas: ['turnos'], config: { turnos: { tipo: 'gastronomia' } } }), 3);
    assert.equal(e.clave, 'gastronomia');
  });

  it('la corrección usa el semáforo solo donde se vende', async () => {
    const charlaCorta = [{ rol: 'asistente', texto: 'hola' }, { rol: 'usuario', texto: 'Hola, ¿cuántos son?' }, { rol: 'usuario', texto: 'terminar' }];
    await practicar(resto, 0, undefined, charlaCorta);
    const r = ultimoPedido('entrenador_correccion').sistema;
    assert.match(r, /entrenador\/a de atención/);
    assert.match(r, /cuántos son, qué día, a qué hora/);
    assert.ok(!/semáforo/.test(r.split('Tené en cuenta')[0]));
    await practicar(vent, 0, undefined, charlaCorta);
    assert.match(ultimoPedido('entrenador_correccion').sistema, /4\. Qué semáforo/);
  });

  it('practicar es para todos; probar el agente y el laboratorio del agente, solo dueños y administradores', async () => {
    const vendedora = await call('POST', '/api/asistente', { as: vent.users[1], body: { modo: 'entrenador', semilla: 0, mensajes: [] } });
    assert.equal(vendedora.status, 200);
    assert.equal((await call('POST', '/api/ajustes/bot/probar', { as: vent.users[1], body: { mensajes: [{ rol: 'cliente', texto: 'hola' }] } })).status, 403);
    assert.equal((await call('GET', '/api/ajustes/bot', { as: vent.users[1] })).status, 403);
    assert.equal((await call('POST', '/api/ajustes/bot/laboratorio', { as: vent.users[1], body: {} })).status, 403);
    assert.equal((await call('GET', '/api/ajustes/bot', { as: vent.users[0] })).status, 200);
  });
});

describe('P1 bis · "Proponer respuesta" piensa antes de ofrecer una cita', () => {
  const sugerir = async (w, conv, as = w.users[0]) => {
    const r = await call('POST', `/api/conversaciones/${conv}/sugerir`, { as });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    return ultimoPedido('sugerir_respuesta').sistema;
  };

  it('qué falta averiguar, según el rubro', () => {
    const inmob = perfilDe({ plantillas: ['inmobiliaria'] });
    assert.equal(queFaltaAveriguar(inmob, null).listo, false);
    assert.deepEqual(queFaltaAveriguar(inmob, { necesidad: 'alquiler', campos: { zona: 'centro' } }).falta, ['el presupuesto', 'cuántos ambientes']);
    assert.equal(queFaltaAveriguar(inmob, { necesidad: 'alquiler', campos: { zona: 'centro', presupuesto: '400 mil' } }).listo, true);
    assert.equal(queFaltaAveriguar(inmob, { necesidad: 'tasacion', campos: {} }).listo, true);
    const ventas = perfilDe({ plantillas: ['ventas'] });
    assert.equal(queFaltaAveriguar(ventas, { campos: {} }).listo, false);
    assert.equal(queFaltaAveriguar(ventas, { problema: 'Pierde consultas por Instagram', campos: {} }).listo, true);
    assert.equal(queFaltaAveriguar(ventas, { campos: {} }, { rol: 'interesado' }).listo, true);
    assert.equal(queFaltaAveriguar(perfilDe({ plantillas: ['turnos'] }), null).listo, true);
  });

  it('inmobiliaria sin zona ni presupuesto: no ofrece la visita ni pasa horarios; completa, sí', async () => {
    const c = await contacto(inmo, 'Julia Consulta B16');
    const { data: lead } = await db.from('leads').insert({ workspace_id: inmo.id, contact_id: c.id, title: 'Consulta de Julia', stage: 'nuevo', necesidad: 'alquiler', campos: {} }).select('id').single();
    const conv = await charla(inmo, c, 'Hola, busco alquilar');
    let s = await sugerir(inmo, conv);
    assert.match(s, /todavía no ofrezcas una visita ni propiedades/);
    assert.match(s, /Falta averiguar: la zona o el barrio, el presupuesto, cuántos ambientes/);
    assert.match(s, /Etapa: Consulta nueva/);
    assert.ok(!s.includes('Horarios libres para una visita'));
    assert.ok(!s.includes('Si conviene ofrecer una cita'), 'ya no se le pide ofrecer la cita siempre');
    await db.from('leads').update({ campos: { zona: 'Centro', presupuesto: 'hasta $ 450.000', ambientes: '2' } }).eq('id', lead.id);
    s = await sugerir(inmo, conv);
    assert.match(s, /Eso ya se sabe: si le interesa algo, podés ofrecer una visita con los horarios libres/);
    assert.match(s, /Horarios libres para una visita/);
    // Con una visita ya agendada, no ofrece otra
    const inicio = new Date(Date.now() + 2 * DIA_MS);
    await db.from('reuniones').insert({ workspace_id: inmo.id, contact_id: c.id, lead_id: lead.id, titulo: 'Visita San Martín', inicio: inicio.toISOString(), fin: new Date(inicio.getTime() + 3_600_000).toISOString() });
    s = await sugerir(inmo, conv);
    assert.match(s, /Ya tiene agendada: Visita San Martín/);
    assert.match(s, /no le ofrezcas otra/);
    assert.ok(!s.includes('Horarios libres para una visita'));
  });

  it('ventas: primero la necesidad; con tareas pendientes, las tiene en cuenta', async () => {
    const c = await contacto(vent, 'Sofía Consulta B16');
    const conv = await charla(vent, c, 'Hola, ¿cuánto sale?');
    let s = await sugerir(vent, conv);
    assert.match(s, /En ventas, primero se entiende la necesidad: todavía no ofrezcas una reunión/);
    assert.match(s, /Falta averiguar: qué necesita/);
    assert.ok(!s.includes('Horarios libres para una reunión'));
    const { data: lead } = await db.from('leads').insert({ workspace_id: vent.id, contact_id: c.id, title: 'Web para Sofía', stage: 'contactado', problema: 'Pierde consultas por Instagram' }).select('id').single();
    await db.from('tasks').insert({ workspace_id: vent.id, contact_id: c.id, lead_id: lead.id, title: 'Mandarle ejemplos de webs', status: 'pendiente', priority: 'media', due_date: new Date(Date.now() + DIA_MS).toISOString() });
    s = await sugerir(vent, conv);
    assert.match(s, /Eso ya se sabe: si hay interés, podés ofrecer una reunión corta/);
    assert.match(s, /Horarios libres para una reunión/);
    assert.match(s, /Tareas pendientes con este cliente: Mandarle ejemplos de webs/);
  });

  it('turnos: va rápido al turno, con el link, y tiene en cuenta sus próximos turnos', async () => {
    const conv = await charla(pelu, pelu.ana, 'Hola, ¿tenés lugar el jueves?');
    const s = await sugerir(pelu, conv);
    assert.match(s, /en turnos se va rápido/);
    assert.match(s, /Servicios con su link para sacar un turno:\n- Corte B16: http/);
    assert.match(s, /Sus próximos turnos: Corte B16 el/);
    assert.ok(!/Falta averiguar|semáforo sin marcar/.test(s));
  });
});

describe('DN · "Encontré información nueva": dato por dato', () => {
  it('guarda solo lo tildado con el valor corregido, lo destildado queda y "No es así" lo descarta', async () => {
    const c = await contacto(vent, 'Mora Datos B16');
    const conv = await charla(vent, c, 'Tengo una veterinaria en Azul');
    await db
      .from('conversaciones')
      .update({ deteccion: { hasta_at: new Date().toISOString(), nuevos: { ciudad: { valor: 'Azull', confianza: 'alta', nombre: 'Ciudad' }, rubro: { valor: 'veterinaria', confianza: 'media', nombre: 'Rubro' } }, guardados: [] } })
      .eq('id', conv);
    const g = await call('POST', `/api/conversaciones/${conv}/detectados/guardar`, { as: vent.users[0], body: { datos: { ciudad: 'Azul' } } });
    assert.equal(g.status, 200, JSON.stringify(g.body));
    assert.deepEqual(g.body.guardados, ['ciudad']);
    const { data: despues } = await db.from('contacts').select('ciudad, rubro').eq('id', c.id).single();
    assert.equal(despues.ciudad, 'Azul', 'con el valor corregido');
    assert.equal(despues.rubro, null, 'lo destildado no se guarda');
    const { data: cv } = await db.from('conversaciones').select('deteccion').eq('id', conv).single();
    assert.deepEqual(Object.keys(cv.deteccion.nuevos), ['rubro'], 'lo destildado sigue propuesto');
    // Solo lectura no descarta; la dueña sí
    assert.equal((await call('POST', `/api/conversaciones/${conv}/detectados/descartar`, { as: vent.users[2], body: { campos: ['rubro'] } })).status, 403);
    const d = await call('POST', `/api/conversaciones/${conv}/detectados/descartar`, { as: vent.users[0], body: { campos: ['rubro', 'inventado'] } });
    assert.equal(d.status, 200, JSON.stringify(d.body));
    assert.deepEqual(d.body.descartados, ['rubro']);
    const { data: cv2 } = await db.from('conversaciones').select('deteccion').eq('id', conv).single();
    assert.deepEqual(cv2.deteccion.nuevos, {});
    assert.equal((await db.from('contacts').select('rubro').eq('id', c.id).single()).data.rubro, null);
    // Otra empresa no la toca
    assert.equal((await call('POST', `/api/conversaciones/${conv}/detectados/descartar`, { as: pelu.users[0], body: { campos: ['ciudad'] } })).status, 404);
  });
});
