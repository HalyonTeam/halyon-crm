// Bloque 10 de la etapa 4 · IA para todos los rubros (PR-1 a PR-4) y los
// adjuntos de Pipo. Cada función tiene tope de gasto (el cupo de la empresa y
// el límite por persona), respeta permisos (rol, "lo suyo", montos) y nunca
// guarda nada sin confirmación, salvo lo que la empresa marcó como confiable.
process.env.IA_MODE = 'simulado';
process.env.ZERNIO_MODE = 'simulado';
process.env.GOOGLE_MODE = 'simulado';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { call, cleanup, createWorkspace, db, stopApi } from './helpers.mjs';

const ia = await import('../src/services/ia.js');
const { transcribirAudio } = await import('../src/services/ia-todos.js');
const { olvidarPermisos } = await import('../src/services/permisos.js');

let ws;
let duena;
let vendedora;
let contacto;
let lead;
let conv;
let cuenta;
const usosDeIA = async (uso = null) => {
  let q = db.from('agent_runs').select('id', { count: 'exact', head: true }).eq('workspace_id', ws.id);
  if (uso) q = q.eq('use_case', uso);
  return (await q).count;
};
const ahora = () => new Date().toISOString();
async function mensajeEntrante(texto, extra = {}) {
  const sent = extra.sent_at ?? ahora();
  const { data } = await db
    .from('mensajes')
    .insert({ workspace_id: ws.id, conversacion_id: conv, channel: 'whatsapp', direction: 'inbound', waba_phone: cuenta, contact_phone: '+5492494111222', type: 'text', body: texto, sent_at: sent, ...extra })
    .select('id')
    .single();
  return data.id;
}

before(async () => {
  ws = await createWorkspace({
    name: 'IA B10',
    members: [{ role: 'owner', name: 'Lucía' }, { role: 'vendedor', name: 'Vale' }, { role: 'vendedor', name: 'Sin montos' }, { role: 'viewer', name: 'Lectora' }],
    extra: { ai_features_enabled: true, plantillas: ['inmobiliaria'], config: { equipo: { vendedor_ve: 'lo_suyo', permisos: { vendedor: { montos: true, asistente: true } } } } },
  });
  duena = ws.users[0];
  vendedora = ws.users[1];
  // La tercera persona no ve montos (se le saca el permiso a su rol propio: usamos el permiso por rol 'viewer' para no tocar a Vale)
  const { data: c } = await db.from('contacts').insert({ workspace_id: ws.id, name: 'Carla Cliente', phone: '+5492494111222' }).select('id').single();
  contacto = c.id;
  const { data: l } = await db
    .from('leads')
    .insert({ workspace_id: ws.id, title: 'Depto para Carla', stage: 'oferta', necesidad: 'alquiler', monto: 850000, moneda: 'ARS', contact_id: contacto, assigned_to: duena.memberId, updated_at: new Date(Date.now() - 10 * 86_400_000).toISOString(), etapa_cambiada_at: new Date(Date.now() - 10 * 86_400_000).toISOString() })
    .select('id')
    .single();
  lead = l.id;
  // Una oportunidad de Vale (para "lo suyo")
  await db.from('leads').insert({ workspace_id: ws.id, title: 'Casa de Vale', stage: 'contactado', monto: 3000000, moneda: 'ARS', assigned_to: vendedora.memberId, updated_at: new Date(Date.now() - 12 * 86_400_000).toISOString(), etapa_cambiada_at: new Date(Date.now() - 12 * 86_400_000).toISOString() });
  const idCuenta = randomUUID();
  cuenta = `cuenta:${idCuenta}`;
  await db.from('cuentas_canal').insert({ id: idCuenta, workspace_id: ws.id, canal: 'whatsapp', nombre: 'WhatsApp', clave: cuenta, proveedor: 'zernio', proveedor_cuenta_id: 'acc-b10', estado: 'conectada' });
  const { data: cv } = await db
    .from('conversaciones')
    .insert({ workspace_id: ws.id, canal: 'whatsapp', cuenta, contacto_ref: '+5492494111222', contact_id: contacto, asignada_a: duena.memberId, ultimo_entrante_at: ahora(), ultimo_mensaje_at: ahora(), ultimo_mensaje_direccion: 'inbound', ultimo_mensaje_texto: 'Hola' })
    .select('id')
    .single();
  conv = cv.id;
  await mensajeEntrante('Hola, busco alquilar un depto de 2 ambientes en Tandil, hasta 400 mil', { sent_at: new Date(Date.now() - 3600_000).toISOString() });
});

after(async () => {
  ia._simularTokens?.(null);
  await cleanup();
  await stopApi();
});

describe('PR-1 · oportunidades para recuperar, con monto', () => {
  it('la dueña ve el desglose con plata; "todo el equipo" suma lo de Vale', async () => {
    const r = await call('GET', '/api/hoy/recuperar?todo=1', { as: duena });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.con_montos, true);
    assert.ok(r.body.total >= 2, JSON.stringify(r.body));
    assert.equal(r.body.monto_total, 850000 + 3000000);
    const propuestas = r.body.grupos.find((g) => g.id === 'propuestas');
    assert.equal(propuestas.cantidad, 1, 'la oferta de Carla es un presupuesto sin seguimiento');
    assert.equal(propuestas.monto, 850000);
    assert.ok(r.body.grupos.find((g) => g.id === 'quietas').oportunidades.some((o) => o.title === 'Casa de Vale'));
  });

  it('quien ve solo lo suyo no ve la plata de otros; sin permiso de montos no llegan montos', async () => {
    const r = await call('GET', '/api/hoy/recuperar?todo=1', { as: vendedora });
    assert.equal(r.status, 200);
    assert.ok(r.body.grupos.every((g) => g.oportunidades.every((o) => o.title !== 'Depto para Carla')), 'no ve la de la dueña');
    assert.equal(r.body.monto_total, 3000000);
    // Sin el permiso de montos
    const { data: w } = await db.from('workspaces').select('config').eq('id', ws.id).single();
    await db.from('workspaces').update({ config: { ...w.config, equipo: { ...w.config.equipo, permisos: { vendedor: { montos: false, asistente: true } } } } }).eq('id', ws.id);
    olvidarPermisos(ws.id);
    const sin = await call('GET', '/api/hoy/recuperar', { as: vendedora });
    assert.equal(sin.body.con_montos, false);
    assert.equal(sin.body.monto_total, null);
    assert.ok(sin.body.grupos.every((g) => g.monto === null && g.oportunidades.every((o) => !('monto' in o))));
    await db.from('workspaces').update({ config: w.config }).eq('id', ws.id);
    olvidarPermisos(ws.id);
  });

  it('"Preparar seguimientos" arma un borrador por oportunidad, hasta 5, sin mandar nada', async () => {
    const antes = (await db.from('mensajes').select('id', { count: 'exact', head: true }).eq('workspace_id', ws.id)).count;
    const r = await call('POST', '/api/hoy/recuperar/preparar', { as: duena, body: { ids: [lead] } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.borradores.length, 1);
    assert.equal(r.body.borradores[0].oportunidad_id, lead);
    assert.match(r.body.borradores[0].texto, /Carla/);
    assert.equal((await db.from('mensajes').select('id', { count: 'exact', head: true }).eq('workspace_id', ws.id)).count, antes, 'no manda nada');
    const muchos = await call('POST', '/api/hoy/recuperar/preparar', { as: duena, body: { ids: Array.from({ length: 6 }, () => randomUUID()) } });
    assert.equal(muchos.status, 400, 'como mucho 5 por pedido');
    // Vale no puede preparar seguimientos de la oportunidad de la dueña
    const ajena = await call('POST', '/api/hoy/recuperar/preparar', { as: vendedora, body: { ids: [lead] } });
    assert.equal(ajena.status, 200);
    assert.equal(ajena.body.borradores.length, 0);
  });
});

describe('PR-2 · ponerme al día con memoria', () => {
  it('la primera vez lee la charla y guarda la memoria en el contacto; sin mensajes nuevos no gasta IA', async () => {
    const r = await call('POST', `/api/conversaciones/${conv}/ponerme-al-dia`, { as: duena, body: {} });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.gasto_ia, true);
    assert.equal(r.body.nuevos_leidos, 1);
    const m = r.body.memoria;
    assert.ok(m.resumen);
    assert.ok(m.pendientes.some((p) => p.urgente), 'marca lo pendiente urgente');
    assert.equal(m.fuentes.mensajes, 1);
    const { data: c } = await db.from('contacts').select('memoria').eq('id', contacto).single();
    assert.equal(c.memoria.hasta_at, m.hasta_at);
    const usos = await usosDeIA('ponerme_al_dia');
    const r2 = await call('POST', `/api/conversaciones/${conv}/ponerme-al-dia`, { as: duena, body: {} });
    assert.equal(r2.body.gasto_ia, false);
    assert.equal(r2.body.nuevos_leidos, 0);
    assert.equal(await usosDeIA('ponerme_al_dia'), usos, 'no volvió a llamar a la IA');
  });

  it('con un mensaje nuevo actualiza solo con lo nuevo (no relee todo)', async () => {
    await mensajeEntrante('Dale, el sábado a la mañana puedo ir a verlo');
    const r = await call('POST', `/api/conversaciones/${conv}/ponerme-al-dia`, { as: duena, body: {} });
    assert.equal(r.status, 200);
    assert.equal(r.body.gasto_ia, true);
    assert.equal(r.body.nuevos_leidos, 1, 'leyó solo el mensaje nuevo');
    assert.equal(r.body.memoria.fuentes.mensajes, 2);
  });

  it('con otra charla del mismo cliente (otro canal), lee la suya entera aunque sea más vieja', async () => {
    // Carla también escribió por Instagram, antes de lo último que se resumió de WhatsApp
    const { data: cv2 } = await db
      .from('conversaciones')
      .insert({ workspace_id: ws.id, canal: 'instagram', cuenta, contacto_ref: 'carla.ig', contact_id: contacto, asignada_a: duena.memberId, ultimo_entrante_at: ahora(), ultimo_mensaje_at: ahora(), ultimo_mensaje_direccion: 'inbound', ultimo_mensaje_texto: 'Hola' })
      .select('id')
      .single();
    await db.from('mensajes').insert({ workspace_id: ws.id, conversacion_id: cv2.id, channel: 'instagram', direction: 'inbound', waba_phone: cuenta, contact_phone: 'carla.ig', type: 'text', body: 'Tengo un perro chico, ¿aceptan mascotas?', sent_at: new Date(Date.now() - 2 * 3600_000).toISOString() });
    const r = await call('POST', `/api/conversaciones/${cv2.id}/ponerme-al-dia`, { as: duena, body: {} });
    assert.equal(r.status, 200);
    assert.equal(r.body.nuevos_leidos, 1, 'no se salteó el mensaje de Instagram');
    // Y WhatsApp sigue con su propia marca: sin nada nuevo, no gasta
    const r2 = await call('POST', `/api/conversaciones/${conv}/ponerme-al-dia`, { as: duena, body: {} });
    assert.equal(r2.body.gasto_ia, false);
  });

  it('quien ve solo lo suyo no se pone al día con la charla de otra persona', async () => {
    const r = await call('POST', `/api/conversaciones/${conv}/ponerme-al-dia`, { as: vendedora, body: {} });
    assert.equal(r.status, 404);
  });
});

describe('PR-3 · audios que se vuelven datos y acciones', () => {
  let audio;
  it('transcribe una sola vez (con la IA simulada), guarda de dónde salió y cuenta en el cupo', async () => {
    const { data } = await db
      .from('mensajes')
      .insert({ workspace_id: ws.id, conversacion_id: conv, channel: 'whatsapp', direction: 'inbound', waba_phone: cuenta, contact_phone: '+5492494111222', type: 'audio', media_path: `${ws.id}/${conv}/audio-de-prueba.ogg`, media_mime_type: 'audio/ogg', sent_at: ahora() })
      .select('id')
      .single();
    audio = data.id;
    const usos = await usosDeIA('transcripcion');
    const t = await transcribirAudio(audio);
    assert.equal(t.ok, true, JSON.stringify(t));
    assert.match(t.transcripcion, /turno para el sábado/);
    const { data: m } = await db.from('mensajes').select('transcripcion, transcripcion_origen').eq('id', audio).single();
    assert.equal(m.transcripcion_origen, 'propia');
    assert.equal(await usosDeIA('transcripcion'), usos + 1);
    const otra = await transcribirAudio(audio);
    assert.equal(otra.ya, true, 'la segunda vez no vuelve a transcribir');
    assert.equal(await usosDeIA('transcripcion'), usos + 1);
  });

  it('resumen, datos detectados y botones de acción, sin aplicar nada solo', async () => {
    const { data: antes } = await db.from('leads').select('campos, updated_at').eq('id', lead).single();
    const r = await call('POST', `/api/conversaciones/${conv}/mensajes/${audio}/audio`, { as: duena });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.ok(r.body.resumen);
    assert.equal(r.body.datos.presupuesto, 'hasta $ 40.000');
    assert.ok(r.body.acciones.length >= 2);
    assert.ok(r.body.acciones.some((a) => a.tipo === 'agendar'));
    assert.ok(r.body.acciones.some((a) => a.tipo === 'crear_tarea'));
    assert.equal(r.body.oportunidad_id, lead);
    assert.equal(r.body.cita, 'visita');
    const { data: despues } = await db.from('leads').select('campos, updated_at').eq('id', lead).single();
    assert.deepEqual(despues, antes, 'nada se aplicó solo');
    const { count: tareas } = await db.from('tasks').select('id', { count: 'exact', head: true }).eq('workspace_id', ws.id);
    assert.equal(tareas, 0);
  });

  it('un audio de otra persona (lo suyo) o de otra empresa no se lee', async () => {
    const r = await call('POST', `/api/conversaciones/${conv}/mensajes/${audio}/audio`, { as: vendedora });
    assert.equal(r.status, 404);
  });
});

describe('PR-4 · el CRM se completa solo mientras se charla', () => {
  it('encuentra información nueva en lo que dijo el cliente y la propone; no la guarda hasta "Guardar todo"', async () => {
    await mensajeEntrante('Tengo una veterinaria en Azul y me mudo por trabajo');
    const r = await call('POST', `/api/conversaciones/${conv}/detectar`, { as: duena, body: {} });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.gasto_ia, true);
    assert.equal(r.body.nuevos.rubro?.valor, 'veterinaria');
    assert.equal(r.body.nuevos.ciudad?.valor, 'Tandil', 'la ciudad la dijo en el primer mensaje');
    assert.equal(r.body.nuevos.rubro.nombre, 'Rubro');
    const { data: c } = await db.from('contacts').select('rubro, ciudad').eq('id', contacto).single();
    assert.equal(c.rubro, null, 'todavía no se guardó nada');
    // Sin mensajes nuevos no vuelve a gastar y devuelve lo mismo
    const usos = await usosDeIA('completar_solo');
    const r2 = await call('POST', `/api/conversaciones/${conv}/detectar`, { as: duena, body: {} });
    assert.equal(r2.body.gasto_ia, false);
    assert.equal(r2.body.nuevos.rubro?.valor, 'veterinaria');
    assert.equal(await usosDeIA('completar_solo'), usos);
    // AU-15: un "gracias" después no borra lo detectado que nadie aceptó todavía
    await mensajeEntrante('Gracias!');
    const rg = await call('POST', `/api/conversaciones/${conv}/detectar`, { as: duena, body: {} });
    assert.equal(rg.body.nuevos.rubro?.valor, 'veterinaria', JSON.stringify(rg.body.nuevos));
    assert.equal(rg.body.nuevos.ciudad?.valor, 'Tandil');
    // Guardar todo
    const g = await call('POST', `/api/conversaciones/${conv}/detectados/guardar`, { as: duena, body: { datos: { rubro: 'veterinaria', ciudad: 'Tandil', presupuesto: 'hasta 400 mil' } } });
    assert.equal(g.status, 200, JSON.stringify(g.body));
    assert.deepEqual(g.body.guardados.sort(), ['ciudad', 'presupuesto', 'rubro']);
    const { data: c2 } = await db.from('contacts').select('rubro, ciudad').eq('id', contacto).single();
    assert.deepEqual(c2, { rubro: 'veterinaria', ciudad: 'Tandil' });
    const { data: l } = await db.from('leads').select('campos').eq('id', lead).single();
    assert.equal(l.campos.presupuesto, 'hasta 400 mil');
    const r3 = await call('POST', `/api/conversaciones/${conv}/detectar`, { as: duena, body: {} });
    assert.deepEqual(r3.body.nuevos, {}, 'lo guardado ya no aparece como nuevo');
    assert.ok(r3.body.guardados.some((x) => x.campo === 'rubro' && !x.automatico));
    const { data: act } = await db.from('actividad').select('tipo, detalle').eq('workspace_id', ws.id).eq('tipo', 'pipo');
    assert.ok(act.length >= 1, 'queda en la actividad como hecho por Pipo con confirmación');
  });

  it('con "guardar lo confiable" prendido, lo de confianza alta se guarda solo y queda marcado', async () => {
    await call('PUT', '/api/ajustes/bot', { as: duena, body: { autoguardar_confiable: true } });
    await db.from('contacts').update({ ciudad: null }).eq('id', contacto);
    await mensajeEntrante('Vivo actualmente en Azul, cerca del centro');
    const r = await call('POST', `/api/conversaciones/${conv}/detectar`, { as: duena, body: {} });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.nuevos.ciudad, undefined, 'lo confiable ya no queda como propuesta');
    assert.ok(r.body.guardados.some((x) => x.campo === 'ciudad' && x.automatico), JSON.stringify(r.body.guardados));
    const { data: c } = await db.from('contacts').select('ciudad').eq('id', contacto).single();
    assert.equal(c.ciudad, 'Azul');
    // Si quien abre la charla es de solo lectura, no se guarda nada solo
    const lectora = ws.users[3];
    await db.from('contacts').update({ ciudad: null }).eq('id', contacto);
    await mensajeEntrante('Vivo actualmente en Azul, a dos cuadras de la plaza');
    const rl = await call('POST', `/api/conversaciones/${conv}/detectar`, { as: lectora, body: { forzar: true } });
    assert.equal(rl.status, 403, JSON.stringify(rl.body));
    // Aunque al rol de solo lectura le pongan Chats en "editar", sigue sin poder
    await call('PUT', '/api/roles/viewer', { as: duena, body: { secciones: { charlas: 'editar' } } });
    const otra = await call('POST', `/api/conversaciones/${conv}/detectar`, { as: lectora, body: { forzar: true } });
    assert.equal(otra.status, 403, JSON.stringify(otra.body));
    const { data: c2 } = await db.from('contacts').select('ciudad').eq('id', contacto).single();
    assert.equal(c2.ciudad, null, 'solo lectura no escribe en el contacto');
    await db.from('mensajes').delete().eq('workspace_id', ws.id).ilike('body', '%a dos cuadras de la plaza%');
    await call('PUT', '/api/ajustes/bot', { as: duena, body: { autoguardar_confiable: false } });
  });
});

describe('Pipo lee adjuntos (audio, imagen, texto)', () => {
  const mandar = (as, mime, nombre, cuerpo) => call('POST', '/api/asistente/adjunto', { as, body: cuerpo, headers: { 'content-type': mime, 'x-nombre': encodeURIComponent(nombre) } });
  it('un audio se transcribe, una imagen se describe y un texto se lee; el PDF todavía no', async () => {
    const a = await mandar(duena, 'audio/webm', 'nota.webm', 'x'.repeat(2000));
    assert.equal(a.status, 200, JSON.stringify(a.body));
    assert.match(a.body.texto, /^\[audio\]: Recordame llamar/);
    const i = await mandar(duena, 'image/png', 'captura.png', 'y'.repeat(500));
    assert.equal(i.status, 200, JSON.stringify(i.body));
    assert.match(i.body.texto, /^\[imagen captura\.png\]:/);
    const t = await mandar(duena, 'text/plain', 'notas.txt', 'Sofía pide presupuesto por una web');
    assert.equal(t.status, 200);
    assert.match(t.body.texto, /Sofía pide presupuesto/);
    const p = await mandar(duena, 'application/pdf', 'doc.pdf', 'z'.repeat(100));
    assert.equal(p.status, 415);
    assert.ok((await usosDeIA('pipo_adjunto')) >= 2, 'cuenta en el gasto de la empresa');
  });

  it('respeta el cupo de IA de la empresa', async () => {
    const chica = await createWorkspace({ name: 'Adjunto sin cupo', members: [{ role: 'owner' }], extra: { ai_features_enabled: true, config: { ia: { tope_usd_mes: 0.00001 } } } });
    ia._simularTokens?.({ salida: 600 });
    try {
      await mandar(chica.users[0], 'image/png', 'a.png', 'y'.repeat(500));
      const r = await mandar(chica.users[0], 'image/png', 'b.png', 'y'.repeat(500));
      assert.equal(r.status, 402, JSON.stringify(r.body));
    } finally {
      ia._simularTokens?.(null);
    }
  });
});
