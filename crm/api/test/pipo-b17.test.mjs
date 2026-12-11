// Bloque 17 de la etapa 5 · Pipo según la pantalla y acciones con Confirmar.
//  P2     La pantalla (y la charla o el mail abierto) viene del navegador y se
//         valida acá: empresa, secciones del rol y "solo lo suyo".
//  P3     Acciones que Pipo propone y la persona confirma: mover de etapa,
//         próximo paso, reunión o visita, turno, clase o mesa, contacto,
//         tarea y nota. La API nunca las hace sola; al confirmar, la app usa
//         la ruta de siempre, con los permisos de siempre.
//  AU-16  Si la IA falla después de proponer, no queda nada creado.
//  P6     "¿Qué podés hacer?" con las acciones y lo de cada pantalla.
//  Textos Soporte por mail (no el WhatsApp de Halyon), plan lleno igual en la
//         API y en la pantalla, "Equipo y permisos".
//  Google Calendar: un mensaje distinto para "no autorizada", "se desconectó"
//         (a los 7 días) y otros errores.
//  Bot    "Cuándo responde" y "Derivar a…" generales, que heredan los números.
//  Escribir con Pipo: la descripción de un producto o de una propiedad.
// IA, Zernio y mail simulados: no sale nada real ni se gasta.
process.env.IA_MODE = 'simulado';
process.env.ZERNIO_MODE = 'simulado';
process.env.EMAIL_MODE = 'simulado';

import { after, afterEach, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { call, cleanup, createWorkspace, db, startApi, stopApi } from './helpers.mjs';

const ia = await import('../src/services/ia.js');
const asis = await import('../src/services/asistente.js');
const guia = await import('../src/services/pipo-guia.js');
const { diaLocal, instante } = await import('../src/services/turnos.js');
const { proximosFeriados } = await import('../src/services/feriados.js');
const { pantallaPermitida } = await import('../src/services/pipo-pantalla.js');
const { perfilDe } = await import('../src/services/plantillas.js');
const { botEfectivo, dentroDelHorario } = await import('../src/services/bot-numero.js');
const { textoPlanLleno, MAIL_SOPORTE } = await import('../src/services/planes.js');
const google = await import('../src/lib/google-oauth.js');
const { signOAuthState } = await import('../src/lib/oauth-state.js');

const DIA_MS = 86_400_000;
const TODOS = [['08:00', '22:00']];
const SIEMPRE = { 0: TODOS, 1: TODOS, 2: TODOS, 3: TODOS, 4: TODOS, 5: TODOS, 6: TODOS };
const ahora = () => new Date().toISOString();
/** Un día dentro de n días (hora de Argentina), AAAA-MM-DD. */
const enDias = (n) => diaLocal(new Date(Date.now() + n * DIA_MS));
const a = (dia, hhmm) => instante(dia, Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3))).toISOString();

const pedir = (as, texto, contexto = {}) => call('POST', '/api/asistente', { as, body: { modo: 'ayuda', mensajes: [{ rol: 'usuario', texto }], contexto } });

/** Lo último que se le pidió a la IA simulada para ese uso. */
function ultimoPedido(uso = 'asistente') {
  const p = [...ia._pedidosIA()].reverse().find((x) => x.uso === uso);
  return p ? { sistema: p.mensajes[0]?.content ?? '', texto: JSON.stringify(p.mensajes), herramientas: p.herramientas ?? [] } : null;
}

/** El modelo (simulado) pide esta herramienta y después resume lo que le devolvió. */
function forzar(nombre, args = {}) {
  asis._pruebasPipo.simulador = (mensajes) => {
    const u = mensajes.at(-1);
    if (u.role === 'tool') {
      const r = JSON.parse(u.content);
      return { role: 'assistant', content: r.propuesta ? `Listo para confirmar: ${r.propuesta}` : r.error ?? JSON.stringify(r).slice(0, 400) };
    }
    return { role: 'assistant', content: null, tool_calls: [{ id: 'forzada', type: 'function', function: { name: nombre, arguments: JSON.stringify(args) } }] };
  };
}

let vent; // ventas: dueña, Vale y Beto (ven solo lo suyo), solo lectura y "Mirador" (ve todo, no edita)
let pelu; // turnos de a uno
let yoga; // clases
let resto; // mesas
let inmo; // inmobiliaria
let goo; // Google Calendar
let dueña, vale, beto, lectora, mirador;
let carla;
let leadVale, leadBeto;
let charlaVale, charlaBeto, hiloMail;
const creados = [];

async function charla(w, { asignada = null, canal = 'whatsapp', contacto = null, texto }) {
  const cuenta = canal === 'email' ? 'mail:test' : `cuenta:${randomUUID()}`;
  const ref = canal === 'email' ? `cliente${randomBytes(3).toString('hex')}@test.halyon` : `+549249${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;
  const { data: cv, error } = await db
    .from('conversaciones')
    .insert({ workspace_id: w.id, canal, cuenta, contacto_ref: ref, contact_id: contacto, asignada_a: asignada, ultimo_entrante_at: ahora(), ultimo_mensaje_at: ahora(), ultimo_mensaje_direccion: 'inbound', ultimo_mensaje_texto: texto })
    .select('id')
    .single();
  if (error) throw error;
  await db.from('mensajes').insert({ workspace_id: w.id, conversacion_id: cv.id, channel: canal, direction: 'inbound', waba_phone: cuenta, contact_phone: ref, type: 'text', body: texto, sent_at: ahora() });
  return cv.id;
}

before(async () => {
  const equipo = {
    vendedor_ve: 'lo_suyo',
    roles_personalizados: [{ id: 'mirador', nombre: 'Mirador', base: 'vendedor', secciones: { embudo: 'ver', contactos: 'ver', agenda: 'ver', tareas: 'ver', charlas: 'ver' }, permisos: { asistente: true } }],
    permisos: { vendedor: { asistente: true }, viewer: { asistente: true } },
  };
  vent = await createWorkspace({
    name: 'Ventas B17',
    members: [{ role: 'owner', name: 'Dueña' }, { role: 'vendedor', name: 'Vale' }, { role: 'vendedor', name: 'Beto' }, { role: 'viewer', name: 'Lectora' }, { role: 'vendedor', name: 'Mirador' }],
    extra: { plantillas: ['ventas'], sales_enabled: true, ai_features_enabled: true, config: { negocio: { horarios: SIEMPRE }, equipo } },
  });
  [dueña, vale, beto, lectora, mirador] = vent.users;
  await db.from('team_members').update({ rol_personalizado: 'mirador' }).eq('id', mirador.memberId);
  const { data: c } = await db.from('contacts').insert({ workspace_id: vent.id, name: 'Carla B17', phone: '+5492494555700', email: 'carla.b17@test.halyon' }).select('id').single();
  carla = c.id;
  leadVale = (await db.from('leads').insert({ workspace_id: vent.id, title: 'Web para Carla', stage: 'nuevo', contact_id: carla, assigned_to: vale.memberId }).select('id').single()).data.id;
  leadBeto = (await db.from('leads').insert({ workspace_id: vent.id, title: 'Tienda de Beto', stage: 'nuevo', assigned_to: beto.memberId }).select('id').single()).data.id;
  charlaVale = await charla(vent, { asignada: vale.memberId, contacto: carla, texto: 'Hola, quiero una web para mi panadería SECRETO-VALE' });
  charlaBeto = await charla(vent, { asignada: beto.memberId, texto: 'Consulta privada de Beto SECRETO-BETO' });
  hiloMail = await charla(vent, { asignada: vale.memberId, canal: 'email', contacto: carla, texto: 'Buenas, les escribo por el presupuesto MAIL-CARLA' });

  const turnos = (tipo, extraConfig = {}) => ({ plantillas: ['turnos'], sales_enabled: false, appointments_enabled: true, primary_module: 'appointments', ai_features_enabled: true, config: { turnos: { tipo, horarios: SIEMPRE, intervalo: 60, anticipacion_horas: 0, ...extraConfig } } });
  pelu = await createWorkspace({ name: 'Pelu B17', members: [{ role: 'owner', name: 'Dueña' }], extra: turnos('servicios', { cierres: [{ desde: enDias(4), hasta: enDias(4), motivo: 'Vacaciones' }] }) });
  pelu.corte = (await db.from('services').insert({ workspace_id: pelu.id, name: 'Corte B17', slug: `corte-${randomBytes(3).toString('hex')}`, duration_minutes: 60, active: true, reserva_online: true }).select('id').single()).data.id;
  pelu.ana = (await db.from('contacts').insert({ workspace_id: pelu.id, name: 'Ana B17', phone: '+5492494111222' }).select('id').single()).data.id;
  // 11:00 ocupado dentro de dos días
  await db.from('appointments').insert({ workspace_id: pelu.id, contact_name_snapshot: 'Otro', service_id: pelu.corte, start_at: a(enDias(2), '11:00'), end_at: a(enDias(2), '12:00'), status: 'confirmed', source: 'manual' });

  yoga = await createWorkspace({ name: 'Yoga B17', members: [{ role: 'owner', name: 'Profe' }], extra: turnos('clases') });
  const dow = new Date(`${enDias(2)}T12:00:00Z`).getUTCDay();
  yoga.clase = (await db.from('services').insert({ workspace_id: yoga.id, name: 'Yoga suave B17', slug: `yoga-${randomBytes(3).toString('hex')}`, duration_minutes: 60, cupo: 5, horarios_fijos: { [dow]: ['19:00'] }, active: true, reserva_online: true }).select('id').single()).data.id;
  yoga.alu = (await db.from('contacts').insert({ workspace_id: yoga.id, name: 'Alumna B17' }).select('id').single()).data.id;

  resto = await createWorkspace({ name: 'Resto B17', members: [{ role: 'owner', name: 'Dueño' }], extra: turnos('gastronomia') });
  await db.from('resources').insert([{ workspace_id: resto.id, type: 'mesa', name: 'Mesa 1 B17', capacity: 4, active: true }]);

  inmo = await createWorkspace({
    name: 'Inmo B17',
    members: [{ role: 'owner', name: 'Dueño' }, { role: 'vendedor', name: 'Sin propiedades' }],
    extra: { plantillas: ['inmobiliaria'], sales_enabled: true, ai_features_enabled: true, config: { equipo: { accesos: { vendedor: { proyectos: 'ver' } }, permisos: { vendedor: { asistente: true } } } } },
  });
  goo = await createWorkspace({ name: 'Google B17', members: [{ role: 'owner', name: 'Dueña' }], extra: { plantillas: ['ventas'], sales_enabled: true } });
  creados.push(vent, pelu, yoga, resto, inmo, goo);
});

afterEach(() => {
  asis._pruebasPipo.simulador = null;
  google._pruebasGoogle.refrescar = null;
});

after(async () => {
  for (const w of creados) {
    for (const t of ['appointments', 'reservations', 'resources', 'services', 'reuniones', 'tasks', 'notas', 'actividad', 'mensajes', 'conversaciones', 'integrations', 'notificaciones']) {
      await db.from(t).delete().eq('workspace_id', w.id);
    }
  }
  await cleanup();
  await stopApi();
});

// ═════════════════════════════════════════════════════════════════════════
describe('P2 · la pantalla viene del navegador y se valida en la API', () => {
  it('Reportes: solo para dueños; a ventas le queda como en Hoy', async () => {
    const perfil = perfilDe({ plantillas: ['ventas'] });
    assert.equal(pantallaPermitida('reportes', { user: { role: 'owner' }, accesos: null, perfil }), 'reportes');
    assert.equal(pantallaPermitida('reportes', { user: { role: 'vendedor' }, accesos: null, perfil }), 'general');
    assert.equal(pantallaPermitida('inventada', { user: { role: 'owner' }, accesos: null, perfil }), 'general');
    const v = await pedir(vale, 'Explicame los números del reporte', { pantalla: 'reportes' });
    assert.equal(v.status, 200, JSON.stringify(v.body));
    assert.equal(v.body.pantalla, 'general');
    assert.ok(!ultimoPedido().herramientas.includes('numeros_del_reporte'));
    assert.ok(!/Está en Reportes/.test(ultimoPedido().sistema));
    const d = await pedir(dueña, 'Explicame los números del reporte', { pantalla: 'reportes' });
    assert.equal(d.body.pantalla, 'reportes');
    assert.match(ultimoPedido().sistema, /Está en Reportes/);
    assert.match(d.body.texto, /entraron \d+ charlas/);
  });

  it('una pantalla de otro rubro no vale (Turnos en una empresa de ventas)', async () => {
    const r = await pedir(dueña, 'Hola', { pantalla: 'turnos' });
    assert.equal(r.body.pantalla, 'general');
  });

  it('Embudo: "cómo viene" respeta "solo lo suyo"', async () => {
    const r = await pedir(vale, '¿Cómo viene el embudo?', { pantalla: 'embudo' });
    assert.equal(r.body.pantalla, 'embudo');
    assert.ok(ultimoPedido().herramientas.includes('como_viene_el_embudo'));
    assert.match(r.body.texto, /1 abiertas/);
    assert.ok(!r.body.texto.includes('Tienda de Beto'), 'la de Beto no');
    const d = await pedir(dueña, '¿Cómo viene el embudo?', { pantalla: 'embudo' });
    assert.match(d.body.texto, /2 abiertas/);
  });

  it('Chats: la charla abierta entra solo si es de la empresa, del canal y la persona la ve', async () => {
    await pedir(vale, '¿Qué me falta preguntar?', { pantalla: 'chats', conversacion_id: charlaVale });
    assert.match(ultimoPedido().sistema, /SECRETO-VALE/);
    assert.match(ultimoPedido().sistema, /Charla abierta/);
    // La de Beto: Vale ve solo lo suyo
    await pedir(vale, '¿Qué me falta preguntar?', { pantalla: 'chats', conversacion_id: charlaBeto });
    assert.ok(!ultimoPedido().sistema.includes('SECRETO-BETO'));
    // Un mail no entra como charla de Chats
    await pedir(vale, '¿Qué me falta preguntar?', { pantalla: 'chats', conversacion_id: hiloMail });
    assert.ok(!ultimoPedido().sistema.includes('MAIL-CARLA'));
    // Una charla de otra empresa, tampoco
    const ajena = await charla(pelu, { texto: 'AJENA-B17' });
    await pedir(vale, 'Hola', { pantalla: 'chats', conversacion_id: ajena });
    assert.ok(!ultimoPedido().sistema.includes('AJENA-B17'));
  });

  it('Correo: el mail abierto y la respuesta del mail (sin mandarla)', async () => {
    const r = await pedir(vale, '¿Qué le contesto?', { pantalla: 'correo', conversacion_id: hiloMail });
    assert.equal(r.body.pantalla, 'correo');
    assert.match(ultimoPedido().sistema, /MAIL-CARLA/);
    assert.equal(r.body.propuestas[0].tipo, 'respuesta');
    assert.equal(r.body.propuestas[0].extra.canal, 'email');
    const { count } = await db.from('mensajes').select('id', { count: 'exact', head: true }).eq('conversacion_id', hiloMail).eq('direction', 'outbound');
    assert.equal(count, 0, 'no se mandó nada');
    // "Proponer respuesta" en un mail arma un mail (saludo, cuerpo y despedida)
    await call('POST', `/api/conversaciones/${hiloMail}/sugerir`, { as: vale });
    assert.match(ultimoPedido('sugerir_respuesta').sistema, /un mail prolijo/);
  });

  it('sin Chats (solo lectura con acceso "no") la charla no entra', async () => {
    const perfil = perfilDe({ plantillas: ['ventas'] });
    assert.equal(pantallaPermitida('chats', { user: { role: 'vendedor' }, accesos: { charlas: 'no' }, perfil }), 'general');
  });
});

// ═════════════════════════════════════════════════════════════════════════
describe('P3 · acciones con Confirmar (nada se hace solo)', () => {
  it('mover de etapa: propone, no mueve; al confirmar se mueve con la ruta de siempre', async () => {
    const r = await pedir(vale, 'Pasala a la etapa propuesta', { lead_id: leadVale });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const p = r.body.propuestas[0];
    assert.equal(p.tipo, 'etapa');
    assert.ok(p.extra.etapas.length > 2, 'las etapas vienen para poder corregir');
    const { data: antes } = await db.from('leads').select('stage').eq('id', leadVale).single();
    assert.equal(antes.stage, 'nuevo', 'no se movió sin confirmar');
    const c = await call('PATCH', `/api/leads/${p.extra.oportunidad_id}`, { as: vale, body: p.datos });
    assert.equal(c.status, 200, JSON.stringify(c.body));
    assert.equal(c.body.lead.stage, p.datos.stage);
  });

  it('mover de etapa: la de otro vendedor no; un rol que solo mira no la tiene y la API no la arma', async () => {
    forzar('proponer_etapa', { etapa: 'propuesta', oportunidad_id: leadBeto });
    const r = await pedir(vale, 'Mové la de Beto');
    assert.equal(r.body.propuestas.length, 0);
    assert.match(r.body.texto, /No encontré/);
    const m = await pedir(mirador, 'Hola');
    assert.ok(!ultimoPedido().herramientas.includes('proponer_etapa'), 'no se le ofrece');
    assert.ok(!ultimoPedido().herramientas.includes('proponer_tarea'));
    assert.equal(m.status, 200);
    forzar('proponer_etapa', { etapa: 'propuesta', oportunidad_id: leadVale });
    const f = await pedir(mirador, 'Movela igual');
    assert.equal(f.body.propuestas.length, 0);
    assert.match(f.body.texto, /Sin permiso/);
    // Y aunque la app mande la confirmación, la ruta de siempre la frena
    assert.equal((await call('PATCH', `/api/leads/${leadVale}`, { as: mirador, body: { stage: 'nuevo' } })).status, 403);
  });

  it('próximo paso: propone con fecha; al confirmar queda en la oportunidad', async () => {
    forzar('proponer_proximo_paso', { texto: 'Mandarle el presupuesto', fecha_hora: `${enDias(1)}T10:00`, oportunidad_id: leadVale });
    const r = await pedir(vale, 'Poné el próximo paso');
    const p = r.body.propuestas[0];
    assert.equal(p.tipo, 'proximo_paso');
    assert.equal(p.datos.proxima_accion, 'Mandarle el presupuesto');
    const { data: antes } = await db.from('leads').select('proxima_accion').eq('id', leadVale).single();
    assert.notEqual(antes.proxima_accion, 'Mandarle el presupuesto');
    const c = await call('PATCH', `/api/leads/${leadVale}`, { as: vale, body: p.datos });
    assert.equal(c.status, 200, JSON.stringify(c.body));
    assert.equal(c.body.lead.proxima_accion, 'Mandarle el presupuesto');
  });

  it('reunión: no en un feriado ni encima de otra; la libre se propone y se agenda al confirmar', async () => {
    const feriado = proximosFeriados(enDias(1), 1)[0].fecha;
    forzar('proponer_cita', { fecha_hora: `${feriado}T11:00`, contacto_id: carla });
    const f = await pedir(vale, 'Agendame una reunión el feriado');
    assert.equal(f.body.propuestas.length, 0);
    assert.match(f.body.texto, /no se trabaja \(Feriado/);
    let dia = enDias(3);
    for (let n = 3; proximosFeriados(dia, 1)[0]?.fecha === dia; n++) dia = enDias(n + 1);
    await db.from('reuniones').insert({ workspace_id: vent.id, titulo: 'Ocupado B17', inicio: a(dia, '15:00'), fin: a(dia, '16:00'), estado: 'agendada' });
    forzar('proponer_cita', { fecha_hora: `${dia}T15:30`, contacto_id: carla });
    const o = await pedir(vale, 'Agendame una reunión');
    assert.equal(o.body.propuestas.length, 0);
    assert.match(o.body.texto, /ya hay otra reunión/);
    forzar('proponer_cita', { fecha_hora: `${dia}T11:00`, contacto_id: carla });
    const ok = await pedir(vale, 'Agendame una reunión');
    const p = ok.body.propuestas[0];
    assert.equal(p.tipo, 'cita');
    assert.equal(p.datos.contact_id, carla);
    assert.equal(p.datos.lead_id, leadVale, 'con su oportunidad abierta');
    const { count } = await db.from('reuniones').select('id', { count: 'exact', head: true }).eq('workspace_id', vent.id).eq('contact_id', carla);
    assert.equal(count, 0, 'no se agendó sin confirmar');
    const c = await call('POST', '/api/reuniones', { as: vale, body: p.datos });
    assert.equal(c.status, 201, JSON.stringify(c.body));
  });

  it('turno: revisa el hueco y el cierre; el libre se propone y se saca al confirmar', async () => {
    const dueñaPelu = pelu.users[0];
    forzar('proponer_turno', { servicio: 'Corte B17', fecha_hora: `${enDias(2)}T11:00`, contacto_id: pelu.ana });
    const ocupado = await pedir(dueñaPelu, 'Dale un turno a Ana');
    assert.equal(ocupado.body.propuestas.length, 0);
    assert.match(ocupado.body.texto, /no hay lugar en Corte B17.*10:00/);
    forzar('proponer_turno', { servicio: 'Corte B17', fecha_hora: `${enDias(4)}T10:00`, contacto_id: pelu.ana });
    const cerrado = await pedir(dueñaPelu, 'Dale un turno a Ana');
    assert.match(cerrado.body.texto, /cerrado \(Vacaciones\)/);
    forzar('proponer_turno', { servicio: 'Corte B17', fecha_hora: `${enDias(2)}T10:00`, contacto_id: pelu.ana });
    const r = await pedir(dueñaPelu, 'Dale un turno a Ana');
    const p = r.body.propuestas[0];
    assert.equal(p.tipo, 'turno');
    assert.ok(p.extra.libres.length > 0, 'los horarios libres vienen para poder corregir');
    const { count } = await db.from('appointments').select('id', { count: 'exact', head: true }).eq('workspace_id', pelu.id).eq('contact_id', pelu.ana);
    assert.equal(count, 0, 'no se sacó sin confirmar');
    const c = await call('POST', '/api/turnos', { as: dueñaPelu, body: p.datos });
    assert.equal(c.status, 201, JSON.stringify(c.body));
  });

  it('clase y mesa, con sus palabras y sus rutas', async () => {
    forzar('proponer_turno', { servicio: 'Yoga suave', fecha_hora: `${enDias(2)}T19:00`, contacto_id: yoga.alu });
    const y = await pedir(yoga.users[0], 'Anotala en yoga');
    const pc = y.body.propuestas[0];
    assert.equal(pc.tipo, 'clase');
    assert.match(pc.resumen, /Anotar a Alumna B17 en Yoga suave B17/);
    assert.equal((await call('POST', '/api/turnos', { as: yoga.users[0], body: pc.datos })).status, 201);
    forzar('proponer_turno', { fecha_hora: `${enDias(2)}T20:00`, personas: 2, nombre: 'Familia B17' });
    const m = await pedir(resto.users[0], 'Reservá una mesa');
    const pm = m.body.propuestas[0];
    assert.equal(pm.tipo, 'reserva', JSON.stringify(m.body));
    assert.equal(pm.datos.personas, 2);
    const cm = await call('POST', '/api/turnos/salon/reservas', { as: resto.users[0], body: pm.datos });
    assert.equal(cm.status, 201, JSON.stringify(cm.body));
  });

  it('contacto: no repite uno que ya existe (el mismo teléfono escrito distinto); el nuevo se carga al confirmar', async () => {
    forzar('proponer_contacto', { nombre: 'Carla otra vez', telefono: '+54 9 2494 55-5700' });
    const dup = await pedir(vale, 'Cargá a Carla');
    assert.equal(dup.body.propuestas.length, 0);
    assert.match(dup.body.texto, /Ya existe un contacto con ese teléfono: Carla B17/);
    forzar('proponer_contacto', { nombre: 'Marta Nueva B17', telefono: '+54 9 2494 99-8877', empresa: 'Kiosco Marta' });
    const r = await pedir(vale, 'Cargá a Marta');
    const p = r.body.propuestas[0];
    assert.equal(p.tipo, 'contacto');
    const { count } = await db.from('contacts').select('id', { count: 'exact', head: true }).eq('workspace_id', vent.id).eq('name', 'Marta Nueva B17');
    assert.equal(count, 0);
    const c = await call('POST', '/api/contacts', { as: vale, body: p.datos });
    assert.equal(c.status, 201, JSON.stringify(c.body));
    // Quien solo mira Contactos no la tiene, y la ruta la frena
    assert.equal((await call('POST', '/api/contacts', { as: mirador, body: p.datos })).status, 403);
  });

  it('nota: se propone en el contacto y al confirmar se guarda; sin editar Contactos, la ruta de notas la frena', async () => {
    forzar('proponer_nota', { texto: 'Prefiere que la llamen a la tarde', contacto_id: carla });
    const r = await pedir(vale, 'Guardá una nota');
    const p = r.body.propuestas[0];
    assert.equal(p.tipo, 'nota');
    const { count } = await db.from('notas').select('id', { count: 'exact', head: true }).eq('contact_id', carla);
    assert.equal(count, 0);
    assert.equal((await call('POST', '/api/notas', { as: vale, body: p.datos })).status, 201);
    const m = await call('POST', '/api/notas', { as: mirador, body: p.datos });
    assert.equal(m.status, 403, 'solo mirar Contactos no alcanza para escribir una nota');
    assert.match(m.body.error, /puede ver Contactos, pero no cambiar nada/);
  });

  it('la respuesta para la charla solo existe con una charla abierta que la persona puede escribir', async () => {
    await pedir(vale, 'Hola');
    assert.ok(!ultimoPedido().herramientas.includes('proponer_respuesta'));
    await pedir(vale, 'Hola', { pantalla: 'chats', conversacion_id: charlaVale });
    assert.ok(ultimoPedido().herramientas.includes('proponer_respuesta'));
    await pedir(mirador, 'Hola', { pantalla: 'chats', conversacion_id: charlaVale });
    assert.ok(!ultimoPedido().herramientas.includes('proponer_respuesta'), 'con Chats en "ver" no');
  });

  it('nada se ejecuta sin confirmar: después de proponer de todo, la base está igual', async () => {
    const contar = async () => {
      const q = (t, filtro = (x) => x) => filtro(db.from(t).select('id', { count: 'exact', head: true }).eq('workspace_id', vent.id)).then((r) => r.count);
      const { data: lead } = await db.from('leads').select('stage, proxima_accion').eq('id', leadVale).single();
      return { tareas: await q('tasks'), notas: await q('notas'), reuniones: await q('reuniones'), contactos: await q('contacts'), lead };
    };
    const antes = await contar();
    for (const texto of ['Anotame una tarea para llamar a Carla', 'Pasala a la etapa ganada', 'Poné el próximo paso: llamarla', 'Agendame una reunión con ella', 'Guardá una nota en la ficha', 'Cargá a Julia Pérez como contacto 2494 12-3456']) {
      const r = await pedir(vale, texto, { contact_id: carla, lead_id: leadVale });
      assert.equal(r.status, 200, `${texto}: ${JSON.stringify(r.body)}`);
      assert.equal(r.body.acciones.length, 0);
    }
    assert.deepEqual(await contar(), antes);
  });
});

// ═════════════════════════════════════════════════════════════════════════
describe('AU-16 · si la IA falla después de proponer, no queda nada creado', () => {
  it('la IA pide la tarea y falla en la respuesta final: 502 y ninguna tarea', async () => {
    const { count: antes } = await db.from('tasks').select('id', { count: 'exact', head: true }).eq('workspace_id', vent.id);
    ia._fallarIA(1, { despues: 1 });
    const r = await pedir(vale, 'Anotame una tarea para llamar a Sofía');
    ia._fallarIA(0);
    assert.equal(r.status, 502, JSON.stringify(r.body));
    const { count: despues } = await db.from('tasks').select('id', { count: 'exact', head: true }).eq('workspace_id', vent.id);
    assert.equal(despues, antes, 'al repetir la pregunta no queda duplicada');
  });
});

// ═════════════════════════════════════════════════════════════════════════
describe('P6 · "¿Qué podés hacer?" con las acciones y la pantalla', () => {
  it('ventas: las acciones que confirma y lo de la pantalla, sin gastar IA', async () => {
    const antes = ia._pedidosIA().length;
    const r = await pedir(vale, '¿Qué podés hacer?', { pantalla: 'chats', conversacion_id: charlaVale });
    assert.equal(ia._pedidosIA().length, antes);
    assert.match(r.body.texto, /En esta charla: qué le contestás/);
    assert.match(r.body.texto, /Proponerte acciones que confirmás vos con un toque: anotar una tarea, guardar una nota en un contacto, mover una oportunidad de etapa, poner el próximo paso, agendar una reunión, cargar un contacto nuevo, dejarte lista una respuesta/);
    assert.match(r.body.texto, /lo hago solo si tocás Confirmar/);
  });

  it('turnos: dar un turno; clases: anotar en una clase; solo lectura, ninguna acción', async () => {
    assert.match((await pedir(pelu.users[0], '¿Qué podés hacer?', { pantalla: 'turnos' })).body.texto, /dar un turno/);
    assert.match((await pedir(pelu.users[0], '¿Qué podés hacer?', { pantalla: 'turnos' })).body.texto, /En Turnos: la agenda del día/);
    assert.match((await pedir(yoga.users[0], '¿Qué podés hacer?')).body.texto, /anotar a alguien en una clase/);
    assert.ok(!/Proponerte acciones/.test((await pedir(lectora, '¿Qué podés hacer?')).body.texto));
  });
});

// ═════════════════════════════════════════════════════════════════════════
describe('Textos unificados y soporte por mail', () => {
  it('Pipo deriva a Halyon por mail, nunca por WhatsApp', () => {
    const d = guia.guiaParaPipo(perfilDe({ plantillas: ['turnos'] }), { role: 'owner' });
    assert.match(d, /soporte@example\.com/);
    assert.ok(!/WhatsApp \+54|400-0456/.test(d));
    const v = guia.guiaParaPipo(perfilDe({ plantillas: ['turnos'] }), { role: 'vendedor' });
    assert.match(v, /quien administra el CRM en su empresa \(o, si hace falta, a Halyon por mail, a soporte@example\.com\)/);
  });

  it('plan lleno: el mismo texto para cuentas y personas', () => {
    assert.equal(MAIL_SOPORTE, 'soporte@example.com');
    assert.equal(textoPlanLleno({ maximo: 1, canal: 'WhatsApp' }), 'Tu plan incluye 1 cuenta de WhatsApp y ya está conectada. Para sumar otra, escribinos a soporte@example.com.');
    assert.equal(textoPlanLleno({ maximo: 2, canal: 'Instagram' }), 'Tu plan incluye 2 cuentas de Instagram y ya están todas. Para sumar otra, escribinos a soporte@example.com.');
    assert.equal(textoPlanLleno({ maximo: 3, que: 'persona' }), 'Tu plan incluye 3 personas y ya están todas. Para sumar más, escribinos a soporte@example.com.');
  });

  it('sin el asistente habilitado, el mensaje nombra "Equipo y permisos"', async () => {
    const w = await createWorkspace({ name: 'Sin asistente B17', members: [{ role: 'owner' }, { role: 'vendedor' }], extra: { ai_features_enabled: true, config: { equipo: { permisos: { vendedor: { asistente: false } } } } } });
    creados.push(w);
    const r = await pedir(w.users[1], 'Hola');
    assert.equal(r.status, 403);
    assert.match(r.body.error, /Configuración → Equipo y permisos/);
  });

  it('el tipo de negocio fijo se cambia escribiendo a soporte@example.com', async () => {
    const r = await call('PUT', '/api/turnos/config', { as: pelu.users[0], body: { tipo: 'clases' } });
    assert.equal(r.status, 409, JSON.stringify(r.body));
    assert.match(r.body.error, /soporte@example\.com/);
  });
});

// ═════════════════════════════════════════════════════════════════════════
describe('Google Calendar · un mensaje para cada problema', () => {
  it('clasifica los errores de Google', () => {
    assert.equal(google.clasificarErrorGoogle('access_denied'), 'no_autorizada');
    assert.equal(google.clasificarErrorGoogle(new Error('unauthorized_client')), 'no_autorizada');
    assert.equal(google.clasificarErrorGoogle({ response: { data: { error: 'invalid_grant' } } }), 'vencida');
    assert.equal(google.clasificarErrorGoogle(new Error('Token has been expired or revoked.')), 'vencida');
    assert.equal(google.clasificarErrorGoogle(new Error('ECONNRESET')), 'otro');
  });

  it('volver de Google sin autorizar lleva a "no_autorizada"', async () => {
    const base = await startApi();
    const state = signOAuthState({ workspaceId: goo.id, moduleKey: 'sales', origin: 'http://localhost:5173', proposito: 'google' });
    const r = await fetch(`${base}/api/integrations/google/callback?error=access_denied&state=${encodeURIComponent(state)}`, { redirect: 'manual' });
    assert.equal(r.status, 302);
    assert.match(r.headers.get('location'), /google=no_autorizada/);
  });

  it('si Google cortó la conexión (a los 7 días), se dice "se desconectó" y el estado lo muestra', async () => {
    await db.from('integrations').upsert({ workspace_id: goo.id, module_key: 'sales', provider: 'google', api_key: 'r', config: { refresh_token: 'r-b17', access_token: 'a', expiry_date: Date.now() - 1000, email: 'dueña@test.halyon' } }, { onConflict: 'workspace_id,module_key,provider' });
    google._pruebasGoogle.refrescar = async () => {
      throw Object.assign(new Error('invalid_grant'), { response: { data: { error: 'invalid_grant', error_description: 'Token has been expired or revoked.' } } });
    };
    const ev = await call('GET', `/api/calendar/events?start=${encodeURIComponent(ahora())}&end=${encodeURIComponent(new Date(Date.now() + DIA_MS).toISOString())}`, { as: goo.users[0] });
    assert.equal(ev.status, 409, JSON.stringify(ev.body));
    assert.equal(ev.body.code, 'google_vencido');
    assert.match(ev.body.error, /se desconectó/);
    const st = await call('GET', '/api/integrations/google/status', { as: goo.users[0] });
    assert.equal(st.body.connected, false);
    assert.equal(st.body.vencida, true);
    const s = await call('POST', '/api/reuniones/sincronizar', { as: goo.users[0], body: {} });
    assert.equal(s.body.code, 'google_vencido');
  });
});

// ═════════════════════════════════════════════════════════════════════════
describe('Bot · "Cuándo responde" y "Derivar a…" generales', () => {
  it('se guardan en la configuración general y los ve la pantalla', async () => {
    const r = await call('PUT', '/api/ajustes/bot', { as: dueña, body: { horario: { modo: 'propio', dias: [1, 2, 3, 4, 5], desde: '09:00', hasta: '18:00' }, derivar_a: { ventas: vale.memberId } } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(r.body.opciones.horario, { modo: 'propio', dias: [1, 2, 3, 4, 5], desde: '09:00', hasta: '18:00' });
    assert.equal(r.body.opciones.derivar_a.ventas, vale.memberId);
    const mal = await call('PUT', '/api/ajustes/bot', { as: dueña, body: { derivar_a: { ventas: randomUUID() } } });
    assert.equal(mal.status, 400);
    assert.equal((await call('PUT', '/api/ajustes/bot', { as: vale, body: { horario: { modo: 'siempre' } } })).status, 403);
    const vuelta = await call('PUT', '/api/ajustes/bot', { as: dueña, body: { horario: { modo: 'siempre' }, derivar_a: null } });
    assert.deepEqual(vuelta.body.opciones.horario, { modo: 'siempre' });
    assert.deepEqual(vuelta.body.opciones.derivar_a, {});
  });

  it('los números heredan lo general hasta que lo cambian', () => {
    const perfil = perfilDe({ plantillas: ['ventas'], config: { bot: { horario: { modo: 'fuera' }, derivar_a: { ventas: 'persona-general' } } } });
    const heredado = botEfectivo(perfil, {});
    assert.deepEqual(heredado.horario, { modo: 'fuera' });
    assert.equal(heredado.derivar_a.ventas, 'persona-general');
    const propio = botEfectivo(perfil, { horario: { modo: 'siempre' }, derivar_a: { ventas: 'persona-del-numero' } });
    assert.deepEqual(propio.horario, { modo: 'siempre' });
    assert.equal(propio.derivar_a.ventas, 'persona-del-numero');
    // Fuera del horario general, el agente no responde
    const lunes10 = new Date('2026-10-05T13:00:00Z'); // lunes 10:00 en Argentina
    assert.equal(dentroDelHorario({ modo: 'propio', dias: [1], desde: '09:00', hasta: '18:00' }, null, lunes10), true);
    assert.equal(dentroDelHorario({ modo: 'propio', dias: [2], desde: '09:00', hasta: '18:00' }, null, lunes10), false);
  });
});

// ═════════════════════════════════════════════════════════════════════════
describe('✨ Escribir con Pipo', () => {
  it('producto: con el nombre, el precio y la foto; solo quien administra el catálogo', async () => {
    const foto = `data:image/png;base64,${Buffer.from('foto-b17').toString('base64')}`;
    const r = await call('POST', '/api/asistente/escribir', { as: dueña, body: { tipo: 'producto', datos: { nombre: 'Torta B17', precio: 12000, moneda: 'ARS' }, foto } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.match(r.body.texto, /Torta B17/);
    const p = [...ia._pedidosIA()].reverse().find((x) => x.uso === 'pipo_descripcion_producto');
    const contenido = JSON.stringify(p.mensajes);
    // Una empresa de ventas que no da precios (lo de siempre en la plantilla): el precio no va
    assert.ok(!contenido.includes('12.000'));
    assert.match(contenido, /No pongas precios/);
    assert.match(contenido, /image_url/);
    assert.equal((await call('POST', '/api/asistente/escribir', { as: vale, body: { tipo: 'producto', datos: { nombre: 'Torta' } } })).status, 403);
  });

  it('propiedad: a partir de los datos, sin fotos; solo quien edita Propiedades en una inmobiliaria', async () => {
    const r = await call('POST', '/api/asistente/escribir', { as: inmo.users[0], body: { tipo: 'propiedad', datos: { tipo: 'departamento', operacion: 'alquiler', ambientes: 2, m2_cubiertos: 48, amenities: 'balcón' }, foto: 'data:image/png;base64,AAAA' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const p = [...ia._pedidosIA()].reverse().find((x) => x.uso === 'pipo_descripcion_propiedad');
    assert.ok(!JSON.stringify(p.mensajes).includes('image_url'), 'la propiedad no usa fotos');
    assert.match(JSON.stringify(p.mensajes), /Metros cubiertos: 48/);
    assert.equal((await call('POST', '/api/asistente/escribir', { as: inmo.users[1], body: { tipo: 'propiedad', datos: { tipo: 'casa', operacion: 'venta' } } })).status, 403);
    assert.equal((await call('POST', '/api/asistente/escribir', { as: dueña, body: { tipo: 'propiedad', datos: { tipo: 'casa', operacion: 'venta' } } })).status, 403, 'una empresa sin inmobiliaria no');
  });
});
