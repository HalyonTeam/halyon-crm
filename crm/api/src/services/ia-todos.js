// IA para todos los rubros (Bloque 10 de la etapa 4, PR-1 a PR-4):
//  PR-1 Oportunidades para recuperar, con monto y "Preparar seguimientos".
//  PR-2 "Ponerme al día" con memoria por contacto que se actualiza solo con lo nuevo.
//  PR-3 Audios: transcripción propia (una sola vez), resumen, datos y acciones.
//  PR-4 El CRM se completa solo mientras una persona charla: "Encontré
//       información nueva → Guardar todo" (y guardado automático de lo confiable, si se prende).
// Reglas de todo esto: tope de gasto (el cupo de la empresa y límites por
// persona), permisos (rol, "lo suyo", montos) y nada se guarda sin confirmar,
// salvo lo que la empresa marcó como confiable.
import { Idioma, idioma } from '../lib/pais.js';
import { formateador } from '../lib/hora.js';
import { supabase } from '../db.js';
import { calcularHoy, recortarHoy } from '../routes/hoy.js';
import { registrarActividad } from './actividad.js';
import { empresaConPerfil, lineaMensaje, mailDichoEnElChat, oportunidadAbierta, promptPorDefecto, reglasFijas, respuestaSegura, tienePrecio, tituloOportunidad } from './bot.js';
import { chat, IA_APAGADA, iaSimulada, maximoTranscripcion, revisarCupo, transcribir, vision } from './ia.js';
import { accesosDe } from './accesos.js';
import { filtroDeMemoria } from './memoria-contacto.js';
import { instruccionImagenPipo } from './pipo-limites.js';
import { puede, puedeVerFila } from './permisos.js';
const DIA = 86_400_000;
const ahoraAR = () => formateador('es-AR', { dateStyle: 'full', timeStyle: 'short' }).format(new Date());
const limpiarJson = (t) => JSON.parse(String(t || '').replace(/^```(json)?|```$/g, '').trim());
const texto = (v, max = 300) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);

// ─── PR-1 · Oportunidades para recuperar ────────────────────────────────────

/**
 * Lo que necesita atención en plata: presupuestos (propuestas) sin
 * seguimiento, clientes que esperan respuesta con una oportunidad abierta, y
 * oportunidades quietas hace más de 7 días. Respeta "lo suyo" (sale de Hoy) y
 * el permiso de montos (se quitan si el rol no los ve).
 */
export async function oportunidadesParaRecuperar(ws, user, todo = false) {
  // Auditoría 14/10 (verificación final): con lo mismo que ve en Hoy (sin las charlas si su rol no ve Chats)
  // 14/10: con todas las oportunidades (Hoy corta cada grupo en 20 y el total no coincidía con el Embudo)
  const h = recortarHoy(await calcularHoy(ws, user, todo, { oportunidadesCompletas: true }), await accesosDe(user));
  const { perfil } = await empresaConPerfil(ws);
  const conMontos = await puede(user, 'montos');
  const idPropuesta = perfil.embudo.etapas.find((e) => e.rol === 'propuesta')?.id ?? 'propuesta';
  const todas = [...h.oportunidades.atrasadas, ...h.oportunidades.sin_paso, ...h.oportunidades.quietas];
  const unicas = todas.filter((o, i) => todas.findIndex((x) => x.id === o.id) === i);
  const esperanIds = new Set(h.esperan.map((c) => c.contact?.id).filter(Boolean));
  const grupos = [
    { id: 'propuestas', titulo: 'Presupuestos sin seguimiento', ayuda: 'Mandaste una propuesta y no hubo respuesta ni próximo paso.', oportunidades: unicas.filter((o) => o.stage === idPropuesta) },
    { id: 'esperan', titulo: 'Clientes esperando respuesta', ayuda: 'Tienen una oportunidad abierta y te escribieron; todavía no les respondiste.', oportunidades: unicas.filter((o) => o.stage !== idPropuesta && esperanIds.has(o.contact?.id)) },
    { id: 'quietas', titulo: 'Quietas hace más de 7 días', ayuda: 'Sin movimiento hace más de una semana.', oportunidades: unicas.filter((o) => o.stage !== idPropuesta && !esperanIds.has(o.contact?.id) && o.dias_en_etapa > 7) },
  ];
  const suma = (lista) => lista.filter((o) => (o.moneda ?? 'ARS') === 'ARS').reduce((s, o) => s + Number(o.monto || 0), 0);
  const quitar = (o) => {
    const { monto, moneda, ...resto } = o;
    return conMontos ? { ...resto, monto, moneda } : resto;
  };
  const enGrupos = grupos.flatMap((g) => g.oportunidades);
  return {
    ok: true,
    con_montos: conMontos,
    total: enGrupos.length,
    // 14/10: todos los ids (los grupos traen hasta 10 con datos), así el Embudo filtrado muestra lo mismo que se contó
    ids: enGrupos.map((o) => o.id),
    monto_total: conMontos ? suma(enGrupos) : null,
    grupos: grupos.map((g) => ({ id: g.id, titulo: g.titulo, ayuda: g.ayuda, cantidad: g.oportunidades.length, monto: conMontos ? suma(g.oportunidades) : null, oportunidades: g.oportunidades.slice(0, 10).map(quitar) })),
  };
}

const MAX_SEGUIMIENTOS = 5;

/**
 * "Preparar seguimientos con IA": un mensaje de WhatsApp por oportunidad,
 * listo para revisar (nunca se manda solo). Hasta 5 por pedido.
 */
export async function prepararSeguimientos({ ws, user, ids }) {
  const { w, perfil } = await empresaConPerfil(ws);
  if (!w?.ai_features_enabled) return { ok: false, status: 409, error: IA_APAGADA };
  const { data: cfg } = await supabase.from('ai_settings').select('whatsapp_system_prompt').eq('workspace_id', ws).eq('module_key', 'sales').maybeSingle();
  const { data: leads } = await supabase
    .from('leads')
    .select('id, title, stage, semaforo, necesidad, problema, proxima_accion, proxima_accion_at, updated_at, assigned_to, contact:contacts(id, name, company, phone, memoria)')
    .eq('workspace_id', ws)
    .in('id', ids.slice(0, MAX_SEGUIMIENTOS))
    .is('deleted_at', null)
    .is('cerrada_at', null);
  const borradores = [];
  // AU-02: la memoria del contacto entra solo si la persona ve todas las charlas de las que salió
  const veMemoria = await filtroDeMemoria(user);
  for (const l of leads ?? []) {
    if (!(await puedeVerFila(user, l.assigned_to))) continue;
    const etapa = perfil.embudo.etapas.find((e) => e.id === l.stage)?.nombre || l.stage;
    const dias = Math.floor((Date.now() - new Date(l.updated_at)) / DIA);
    const memoria = veMemoria(l.contact?.memoria) ? l.contact.memoria : null;
    const sistema = `Escribís por WhatsApp en nombre de ${w.commercial_name || w.name}, como ${user.memberName || 'quien vende'}, para retomar una conversación que quedó quieta. ${Idioma()}, cálido, corto (2 o 3 frases), una sola pregunta, sin presión ni frases de vendedor. No inventes precios ni datos.

Cómo vende la empresa:
${cfg?.whatsapp_system_prompt?.trim() || promptPorDefecto(perfil, w)}

${reglasFijas(perfil, w)}

Devolvé solo el texto del mensaje.`;
    const usuario = `Cliente: ${l.contact?.name || 'sin nombre'}${l.contact?.company ? ` (${l.contact.company})` : ''}. Oportunidad: "${l.title}", etapa ${etapa}, semáforo ${l.semaforo || 'sin marcar'}${l.necesidad ? `, necesita ${l.necesidad}` : ''}${l.problema ? `, problema: ${l.problema}` : ''}. Hace ${dias} días que no hay movimiento.${l.proxima_accion ? ` El próximo paso anotado era: ${l.proxima_accion}.` : ''}${memoria?.resumen ? `\nLo que sabemos: ${memoria.resumen}${memoria.ultimo_acuerdo ? ` Último acuerdo: ${memoria.ultimo_acuerdo}.` : ''}` : ''}\n\nEscribí el mensaje para retomar.`;
    const msg = await chat({
      workspaceId: ws,
      uso: 'seguimientos',
      canal: 'whatsapp',
      maxTokens: 250,
      mensajes: [
        { role: 'system', content: sistema },
        { role: 'user', content: usuario },
      ],
      simular: () => ({ role: 'assistant', content: `¡Hola${l.contact?.name ? ` ${l.contact.name.split(' ')[0]}` : ''}! Te escribo para retomar lo de ${l.title.toLowerCase()}. ¿Seguís con ganas de avanzar o preferís que lo veamos más adelante?` }),
    });
    let t = (msg.content || '').trim().replace(/^["“]|["”]$/g, '');
    if (perfil.bot.sinPrecios && tienePrecio(t)) t = respuestaSegura(perfil);
    borradores.push({ oportunidad_id: l.id, titulo: l.title, contacto: l.contact ? { id: l.contact.id, nombre: l.contact.name, telefono: l.contact.phone } : null, texto: t });
  }
  return { ok: true, borradores };
}

// ─── CV-166 · Pipo arma las oportunidades de varias charlas ─────────────────

export const MAX_CHARLAS_OPORTUNIDADES = 10;

/**
 * Lee las charlas elegidas y propone una oportunidad por cada una (título,
 * etapa del embudo, qué necesita y el próximo paso). No guarda nada: la
 * persona las revisa y confirma antes de que entren al embudo. Las charlas
 * que ya tienen una oportunidad abierta vuelven marcadas (no se duplican).
 */
/** Pipo lee una charla (o un comentario) y propone la oportunidad (no guarda nada). */
async function proponerUna({ ws, w, perfil, abiertas, base, quien, historia, uso, canal }) {
  const sistema = `Ayudás a ${w.commercial_name || w.name} a ordenar su embudo de ventas. Leés una charla con un cliente y proponés una oportunidad, solo si hay algo para vender o seguir. ${Idioma()}.
Etapas posibles (usá el id): ${abiertas.map((e) => `${e.id} = ${e.nombre}${e.terminadoCuando ? ` (se pasa a la siguiente cuando: ${e.terminadoCuando})` : ''}`).join('; ')}.
Devolvé solo un JSON: {"crear": true|false, "titulo": "qué necesita, corto (ej: Web para su bicicletería)", "etapa": "id", "proxima_accion": "qué hacer ahora, corto", "motivo": "por qué, en una frase"}. Si es un saludo suelto, spam o algo que no es una venta, "crear": false. No inventes montos ni datos.`;
  try {
    const msg = await chat({
      workspaceId: ws,
      uso,
      canal,
      maxTokens: 220,
      mensajes: [
        { role: 'system', content: sistema },
        { role: 'user', content: `Cliente: ${quien}.\nCharla:\n${historia}` },
      ],
      simular: () => ({ role: 'assistant', content: JSON.stringify({ crear: true, titulo: tituloOportunidad(perfil, null, { name: quien }), etapa: abiertas[0]?.id ?? 'nuevo', proxima_accion: 'Responderle la consulta', motivo: 'Preguntó por lo que vendemos.' }) }),
    });
    const j = limpiarJson(msg.content);
    const etapa = abiertas.some((e) => e.id === j.etapa) ? j.etapa : abiertas[0]?.id ?? 'nuevo';
    return { ...base, crear: j.crear !== false, titulo: texto(j.titulo, 200) ?? 'Consulta', etapa, proxima_accion: texto(j.proxima_accion, 200), motivo: texto(j.motivo, 200) };
  } catch (err) {
    console.warn(`[${uso}]`, base.conversacion_id ?? base.comentario_id, err.message);
    return { ...base, crear: false, motivo: 'Pipo no pudo leer esta charla. Probá de nuevo.' };
  }
}

export async function proponerOportunidades({ ws, user, ids = [], comentarios = [] }) {
  const { w, perfil } = await empresaConPerfil(ws);
  if (!w?.ai_features_enabled) return { ok: false, status: 409, error: IA_APAGADA };
  if (!perfil.ventas) return { ok: false, status: 400, error: 'Tu negocio no tiene embudo de oportunidades.' };
  if ((await accesosDe(user)).embudo === 'no') return { ok: false, status: 403, error: 'Tu rol no puede crear oportunidades.' };
  const abiertas = perfil.embudo.etapas.filter((e) => e.tipo === 'abierta');
  const propuestas = [];
  const { data: charlas } = ids.length
    ? await supabase
        .from('conversaciones')
        .select('id, canal, contacto_ref, contact_id, asignada_a, contact:contacts(id, name, company, rubro, ciudad)')
        .eq('workspace_id', ws)
        .in('id', ids.slice(0, MAX_CHARLAS_OPORTUNIDADES))
    : { data: [] };
  for (const c of charlas ?? []) {
    if (!(await puedeVerFila(user, c.asignada_a))) continue;
    const contacto = c.contact ? { id: c.contact.id, nombre: c.contact.name, empresa: c.contact.company } : null;
    const base = { conversacion_id: c.id, canal: c.canal, contacto, contacto_ref: c.contacto_ref };
    const ya = await oportunidadAbierta(ws, c.contact_id);
    if (ya) {
      propuestas.push({ ...base, ya_tiene: { id: ya.id, titulo: ya.title } });
      continue;
    }
    const { data: msgs } = await supabase
      .from('mensajes')
      .select('direction, type, body, transcripcion, created_at')
      .eq('workspace_id', ws)
      .eq('conversacion_id', c.id)
      .is('deleted_at', null)
      .order('created_at', { ascending: false })
      .limit(30);
    const historia = (msgs ?? []).reverse().map((m) => `${m.direction === 'inbound' ? 'Cliente' : 'Nosotros'}: ${lineaMensaje(m)}`).join('\n');
    if (!historia.trim()) {
      propuestas.push({ ...base, crear: false, motivo: 'La charla todavía no tiene mensajes.' });
      continue;
    }
    const quien = contacto?.nombre ? `${contacto.nombre}${contacto.empresa ? ` (${contacto.empresa})` : ''}` : (c.contact?.name ?? c.contacto_ref ?? 'sin nombre');
    propuestas.push(await proponerUna({ ws, w, perfil, abiertas, base, quien, historia, uso: 'oportunidades-de-charlas', canal: 'whatsapp' }));
  }

  // CV-166 en Comentarios: lo mismo con comentarios de Instagram y Facebook (la publicación y lo que escribió)
  if (comentarios.length) {
    if ((await accesosDe(user)).charlas === 'no') return { ok: false, status: 403, error: 'Tu rol no ve los comentarios.' };
    const { data: coms } = await supabase
      .from('comentarios')
      .select('id, plataforma, post_texto, autor_usuario, autor_nombre, texto, contact_id, contact:contacts(id, name, company)')
      .eq('workspace_id', ws)
      .eq('propio', false)
      .in('id', comentarios.slice(0, MAX_CHARLAS_OPORTUNIDADES));
    for (const k of coms ?? []) {
      const contacto = k.contact ? { id: k.contact.id, nombre: k.contact.name, empresa: k.contact.company } : null;
      const ref = k.autor_usuario ? `@${k.autor_usuario}` : k.autor_nombre || 'Sin nombre';
      const base = { comentario_id: k.id, canal: k.plataforma, contacto, contacto_ref: k.autor_nombre || ref };
      const ya = await oportunidadAbierta(ws, k.contact_id);
      if (ya) {
        propuestas.push({ ...base, ya_tiene: { id: ya.id, titulo: ya.title } });
        continue;
      }
      if (!k.texto?.trim()) {
        propuestas.push({ ...base, crear: false, motivo: 'El comentario no tiene texto.' });
        continue;
      }
      const historia = `${k.post_texto ? `Publicación nuestra: ${k.post_texto.slice(0, 400)}\n` : ''}Cliente comentó: ${k.texto.slice(0, 800)}`;
      propuestas.push(await proponerUna({ ws, w, perfil, abiertas, base, quien: contacto?.nombre || k.autor_nombre || ref, historia, uso: 'oportunidades-de-comentarios', canal: k.plataforma }));
    }
  }
  return { ok: true, propuestas };
}

// ─── PR-2 · Ponerme al día con memoria ──────────────────────────────────────

/**
 * La memoria del contacto al día: lee solo los mensajes y notas nuevos desde
 * la última vez y actualiza el resumen. Si no hay nada nuevo, devuelve lo
 * guardado sin gastar IA. `forzar`: releer todo.
 */
export async function ponermeAlDia({ ws, conversacionId, user = null, forzar = false }) {
  const { data: conv } = await supabase.from('conversaciones').select('id, contact_id, asignada_a, canal').eq('id', conversacionId).eq('workspace_id', ws).maybeSingle();
  if (!conv) return { ok: false, status: 404, error: 'Conversación no encontrada' };
  if (user && !(await puedeVerFila(user, conv.asignada_a))) return { ok: false, status: 404, error: 'Conversación no encontrada' };
  const { w, perfil } = await empresaConPerfil(ws);
  if (!w?.ai_features_enabled) return { ok: false, status: 409, error: IA_APAGADA };
  const { data: contacto } = conv.contact_id ? await supabase.from('contacts').select('id, name, company, rubro, ciudad, memoria').eq('id', conv.contact_id).eq('workspace_id', ws).maybeSingle() : { data: null };
  // AU-02: la memoria guardada puede venir de charlas de otra persona. Si quien
  // pide no las ve todas, no se usa (ni al texto ni a la respuesta) y lo que se
  // arme con esta charla no pisa la memoria del contacto.
  const accesos = user ? await accesosDe(user) : null;
  const veMemoria = user ? await filtroDeMemoria(user, accesos) : () => true;
  const guardada = contacto?.memoria?.hasta_at ? contacto.memoria : null;
  const ajena = !!guardada && !veMemoria(guardada);
  const memoria = !forzar && guardada && !ajena ? guardada : null;
  let lead = await oportunidadAbierta(ws, conv.contact_id);
  if (lead && user && !(await puedeVerFila(user, lead.assigned_to))) lead = null;
  // AU-03: sin Embudo, la oportunidad no entra
  if (accesos?.embudo === 'no') lead = null;

  let qm = supabase.from('mensajes').select('id, direction, type, body, transcripcion, sent_by, sent_at, created_at').eq('conversacion_id', conversacionId).is('deleted_at', null).order('sent_at', { ascending: true }).order('created_at', { ascending: true }).limit(60);
  let qn = supabase.from('notas').select('texto, autor_nombre, created_at').eq('workspace_id', ws).eq('conversacion', conversacionId).is('deleted_at', null).order('created_at').limit(20);
  // Auditoría 05/10 (operativos): "leído hasta acá" va por charla. Si el
  // cliente escribe por dos canales, resumir una no saltea lo de la otra. Una
  // memoria de antes (sin cursores) vale solo para las charlas que ya leyó.
  const cursor = memoria ? (memoria.cursores?.[conversacionId] ?? (!memoria.cursores && memoria.charlas?.includes(conversacionId) ? memoria.hasta_at : null)) : null;
  if (cursor) {
    qm = qm.gt('sent_at', cursor);
    qn = qn.gt('created_at', cursor);
  }
  const [{ data: mensajes }, { data: notas }] = await Promise.all([qm, qn]);
  const nuevos = mensajes ?? [];
  const notasNuevas = notas ?? [];
  const ultimoContacto = nuevos.filter((m) => m.direction === 'inbound').at(-1)?.sent_at ?? memoria?.ultimo_contacto_at ?? null;

  if (!nuevos.length && !notasNuevas.length && memoria) {
    return { ok: true, memoria: { ...memoria, contacto_id: contacto?.id ?? null, oportunidad_id: lead?.id ?? null }, nuevos_leidos: 0, gasto_ia: false };
  }
  if (!nuevos.length && !memoria) return { ok: false, status: 400, error: 'Todavía no hay mensajes para resumir.' };

  const etapa = lead ? perfil.embudo.etapas.find((e) => e.id === lead.stage)?.nombre || lead.stage : null;
  const sistema = `Sos Pipo, el copiloto de ${w.commercial_name || w.name}. Mantenés al día la memoria sobre un cliente para que quien vende se ponga al día en 10 segundos. Leé lo nuevo y devolvé un JSON con la memoria ACTUALIZADA (no repitas lo viejo si cambió; conservá lo que sigue valiendo):
- "resumen": 2 o 3 frases, ${idioma()}: quién es, qué necesita y en qué quedó.
- "busca": qué busca o necesita, en una frase (o null).
- "ultimo_acuerdo": lo último que se acordó entre las partes (o null).
- "pendientes": lista de cosas que quedaron pendientes, cada una { "texto": "…", "de": "nosotros" | "cliente", "urgente": true|false }. Urgente = algo prometido que todavía no se hizo (ej: "la propuesta todavía no se mandó").
- "compromisos": lista de compromisos con fecha si la hay, cada uno { "texto": "…", "cuando": "…" | null }.
- "proximo_paso": la próxima acción concreta para quien vende, en infinitivo (o null).
- "cuando": "hoy", "mañana", "en 3 días" o "la semana que viene".
- "semaforo": "verde", "amarillo", "rojo" o null.
Nunca inventes datos que no estén en la charla ni en la memoria anterior.

Hoy es ${ahoraAR()}. Cliente: ${[contacto?.name && `nombre ${contacto.name}`, contacto?.company && `negocio ${contacto.company}`, contacto?.rubro && `rubro ${contacto.rubro}`, contacto?.ciudad && `ciudad ${contacto.ciudad}`].filter(Boolean).join(', ') || 'sin datos'}.${lead ? ` Oportunidad: ${lead.title}, etapa ${etapa}, semáforo ${lead.semaforo || 'sin marcar'}.` : ''}`;
  const usuario = `${memoria ? `Memoria anterior (actualizada ${memoria.actualizado_at}):\n${JSON.stringify({ resumen: memoria.resumen, busca: memoria.busca, ultimo_acuerdo: memoria.ultimo_acuerdo, pendientes: memoria.pendientes, compromisos: memoria.compromisos })}\n\n` : ''}${nuevos.length ? `Mensajes nuevos:\n${nuevos.map((m) => `${m.direction === 'inbound' ? 'Cliente' : m.sent_by === 'bot' ? 'Bot' : 'Nosotros'}: ${lineaMensaje(m)}`).join('\n')}` : 'Sin mensajes nuevos.'}${notasNuevas.length ? `\n\nNotas internas nuevas:\n${notasNuevas.map((n) => `- ${n.texto}`).join('\n')}` : ''}`;
  const msg = await chat({
    workspaceId: ws,
    uso: 'ponerme_al_dia',
    canal: conv.canal,
    maxTokens: 600,
    json: true,
    mensajes: [
      { role: 'system', content: sistema },
      { role: 'user', content: usuario },
    ],
    simular: () => ({
      role: 'assistant',
      content: JSON.stringify({
        resumen: `${memoria?.resumen ? 'Sigue la charla. ' : ''}Consultó por ${nuevos.find((m) => m.direction === 'inbound')?.body?.slice(0, 60) || 'lo que necesita'}. Quedó en que le pasamos opciones.`,
        busca: nuevos.find((m) => m.direction === 'inbound')?.body?.slice(0, 80) || memoria?.busca || null,
        ultimo_acuerdo: 'Le pasamos opciones y vuelve a escribir.',
        pendientes: [{ texto: 'La propuesta todavía no se mandó', de: 'nosotros', urgente: true }],
        compromisos: [],
        proximo_paso: 'Mandarle la propuesta',
        cuando: 'hoy',
        semaforo: 'verde',
      }),
    }),
  });
  let r;
  try {
    r = limpiarJson(msg.content);
  } catch {
    return { ok: false, status: 502, error: 'Pipo no devolvió un resumen válido. Probá de nuevo.' };
  }
  const lista = (v, campos) => (Array.isArray(v) ? v.slice(0, 8).map((x) => Object.fromEntries(campos.map((c) => [c, typeof x?.[c] === 'boolean' ? x[c] : texto(x?.[c], 200)]))).filter((x) => x.texto) : []);
  const hasta = nuevos.at(-1)?.sent_at ?? notasNuevas.at(-1)?.created_at ?? cursor ?? new Date().toISOString();
  const cursores = { ...(memoria?.cursores ?? {}), [conversacionId]: hasta };
  const nueva = {
    resumen: texto(r.resumen, 800) ?? memoria?.resumen ?? '',
    busca: texto(r.busca, 300),
    ultimo_acuerdo: texto(r.ultimo_acuerdo, 300),
    pendientes: lista(r.pendientes, ['texto', 'de', 'urgente']),
    compromisos: lista(r.compromisos, ['texto', 'cuando']),
    proximo_paso: texto(r.proximo_paso, 200),
    cuando: ['hoy', 'mañana', 'en 3 días', 'la semana que viene'].includes(r.cuando) ? r.cuando : 'mañana',
    semaforo: ['verde', 'amarillo', 'rojo'].includes(r.semaforo) ? r.semaforo : null,
    // El más nuevo de todas las charlas (lo usan otras pantallas); el de cada una, en cursores
    hasta_at: [hasta, memoria?.hasta_at].filter(Boolean).sort().at(-1),
    cursores,
    ultimo_contacto_at: ultimoContacto,
    actualizado_at: new Date().toISOString(),
    fuentes: { mensajes: (memoria?.fuentes?.mensajes ?? 0) + nuevos.length, notas: (memoria?.fuentes?.notas ?? 0) + notasNuevas.length },
    // De qué charlas salió (AU-02). Una memoria vieja, sin lista, queda marcada.
    charlas: [...new Set([...(memoria?.charlas ?? []), conversacionId])],
    // Auditoría 05/10 (medio 9): también de qué oportunidades salió (el prompt incluye la abierta)
    oportunidades: [...new Set([...(memoria?.oportunidades ?? []), ...(lead?.id ? [lead.id] : [])])],
    ...(memoria && !Array.isArray(memoria.charlas) ? { previas_sin_registro: true } : memoria?.previas_sin_registro ? { previas_sin_registro: true } : {}),
  };
  // Si había una memoria que esta persona no puede ver, no se pisa con esta
  if (contacto && !ajena) await supabase.from('contacts').update({ memoria: nueva }).eq('id', contacto.id).eq('workspace_id', ws);
  return { ok: true, memoria: { ...nueva, contacto_id: contacto?.id ?? null, oportunidad_id: lead?.id ?? null }, nuevos_leidos: nuevos.length, gasto_ia: true };
}

// ─── PR-3 · Audios ──────────────────────────────────────────────────────────

// AU-13: los audios respetan el tope como el chat. La llamada, la reserva del
// cupo, el tope de tamaño y el registro están en la capa de IA
// (transcribir() de services/ia.js):
//  - antes de llamar se RESERVA el costo máximo en la base (con candado por
//    empresa): varias transcripciones a la vez no se pasan del tope;
//  - el mismo audio no se paga dos veces: si ya se está transcribiendo, el
//    segundo pedido espera al primero y usa su resultado (acá abajo);
//  - un audio de más de IA_MAX_AUDIO_MB (16 MB por defecto, el tope de WhatsApp) no se transcribe.
export const AUDIO_MAX_BYTES = 16 * 1024 * 1024;
export { maximoTranscripcion };
/** Tamaño que se supone en modo simulado (no se baja el archivo). */
const BYTES_SIMULADOS = 1_000_000;

const transcribiendo = new Map(); // mensajeId → promesa

/**
 * Transcribe un audio de la charla (una sola vez) y lo guarda en el mensaje.
 * Con IA_MODE=simulado devuelve un texto fijo. Cuenta en el cupo de la empresa
 * con reserva previa (AU-13).
 */
export function transcribirAudio(mensajeId) {
  const enCurso = transcribiendo.get(mensajeId);
  if (enCurso) return enCurso;
  const p = transcribirUnaVez(mensajeId).finally(() => transcribiendo.delete(mensajeId));
  transcribiendo.set(mensajeId, p);
  return p;
}

async function transcribirUnaVez(mensajeId) {
  const { data: m } = await supabase.from('mensajes').select('id, workspace_id, type, media_path, media_mime_type, transcripcion').eq('id', mensajeId).maybeSingle();
  if (!m || m.type !== 'audio') return { ok: false, motivo: 'no_es_audio' };
  if (m.transcripcion) return { ok: true, transcripcion: m.transcripcion, ya: true };
  if (!m.media_path) return { ok: false, motivo: 'sin_archivo' };
  const { data: w } = await supabase.from('workspaces').select('ai_features_enabled').eq('id', m.workspace_id).maybeSingle();
  if (!w?.ai_features_enabled) return { ok: false, motivo: 'ia_apagada' };
  await revisarCupo(m.workspace_id);
  let archivo = null;
  if (!iaSimulada()) {
    const { data, error } = await supabase.storage.from('medios').download(m.media_path);
    if (error || !data) return { ok: false, motivo: 'no_se_pudo_bajar' };
    archivo = data;
  }
  const bytes = archivo ? archivo.size ?? 0 : (_bytesSimulados ?? BYTES_SIMULADOS);
  const r = await transcribirConReserva({
    workspaceId: m.workspace_id,
    uso: 'transcripcion',
    archivo,
    bytes,
    nombreArchivo: `audio.${(m.media_mime_type || 'audio/ogg').split('/')[1] || 'ogg'}`,
    simulado: 'Hola, quería consultar por un turno para el sábado a la mañana, y si tienen precio para color completo. Tengo un presupuesto de hasta cuarenta mil.',
  });
  if (!r.ok) return { ok: false, motivo: r.motivo };
  const textoAudio = r.texto;
  // Se guarda una sola vez: si mientras tanto llegó la del proveedor, se respeta la que hay
  const { data: guardado } = await supabase.from('mensajes').update({ transcripcion: textoAudio.slice(0, 5000), transcripcion_origen: 'propia' }).eq('id', m.id).is('transcripcion', null).select('id').maybeSingle();
  return { ok: true, transcripcion: textoAudio, guardado: !!guardado };
}

/**
 * Transcribir con la reserva del cupo (AU-13), por la capa de IA. La usan los
 * audios de las charlas y los que se le mandan a Pipo. Tira SinCupoIA si el
 * máximo no entra en el tope. Devuelve { ok, texto } o { ok: false, motivo }.
 */
async function transcribirConReserva(datos) {
  try {
    return await transcribir({ ...datos, demoraSimulada: _demoraAudio });
  } catch (err) {
    if (err.code === 'IA_ARCHIVO_GRANDE') return { ok: false, motivo: 'audio_muy_grande' };
    throw err;
  }
}

// Solo pruebas: el tamaño del audio en modo simulado (null = 1 MB) y cuánto tarda en "transcribir".
let _bytesSimulados = null;
let _demoraAudio = 0;
export function _simularAudio({ bytes = null, demoraMs = 0 } = {}) {
  _bytesSimulados = bytes;
  _demoraAudio = demoraMs;
}

/**
 * Qué dijo el audio: resumen, datos detectados y acciones sugeridas
 * (actualizar la oportunidad, agendar, crear una tarea). Nada se aplica solo.
 */
export async function accionesDeAudio({ ws, mensajeId, user }) {
  const { data: m } = await supabase.from('mensajes').select('id, conversacion_id, type, transcripcion, sent_at, direction').eq('id', mensajeId).eq('workspace_id', ws).maybeSingle();
  if (!m || m.type !== 'audio') return { ok: false, status: 404, error: 'Audio no encontrado' };
  const { data: conv } = await supabase.from('conversaciones').select('id, contact_id, asignada_a').eq('id', m.conversacion_id).eq('workspace_id', ws).maybeSingle();
  if (!conv || !(await puedeVerFila(user, conv.asignada_a))) return { ok: false, status: 404, error: 'Audio no encontrado' };
  const { w, perfil } = await empresaConPerfil(ws);
  if (!w?.ai_features_enabled) return { ok: false, status: 409, error: IA_APAGADA };
  if (!m.transcripcion) {
    const t = await transcribirAudio(m.id);
    if (!t.ok) return { ok: false, status: 502, error: 'No se pudo transcribir el audio todavía. Probá en un rato.' };
    m.transcripcion = t.transcripcion;
  }
  let lead = await oportunidadAbierta(ws, conv.contact_id);
  if (lead && !(await puedeVerFila(user, lead.assigned_to))) lead = null;
  if (lead && (await accesosDe(user)).embudo === 'no') lead = null;
  const campos = perfil.embudo.campos.filter((c) => c.tipo !== 'dominio').map((c) => c.id);
  const cita = perfil.bot.cita === 'visita' ? 'visita' : perfil.bot.cita ? 'reunión' : perfil.turnos ? 'turno' : null;
  const sistema = `Sos Pipo, el copiloto de ${w.commercial_name || w.name}. Un cliente mandó una nota de voz. Devolvé un JSON con:
- "resumen": una o dos frases, ${idioma()}, qué dijo y qué pide.
- "datos": objeto con lo que dijo de forma explícita, solo estas claves si aparecen: ${['presupuesto', 'ciudad', 'rubro', 'necesidad', 'cuando', ...campos].join(', ')}. No inventes.
- "acciones": lista de hasta 3 acciones sugeridas, cada una { "tipo": "actualizar_oportunidad" | "agendar" | "crear_tarea", "titulo": "…", "detalle": "…", "cuando": "…" | null }. "agendar" solo si pidió ${cita ? `una ${cita}` : 'una cita'} y dijo cuándo; "crear_tarea" para lo que hay que hacer nosotros.
Hoy es ${ahoraAR()}.`;
  const msg = await chat({
    workspaceId: ws,
    uso: 'audio_acciones',
    canal: 'whatsapp',
    maxTokens: 400,
    json: true,
    mensajes: [
      { role: 'system', content: sistema },
      { role: 'user', content: `Nota de voz: "${m.transcripcion.slice(0, 3000)}"` },
    ],
    simular: () => ({
      role: 'assistant',
      content: JSON.stringify({
        resumen: 'Quiere un turno el sábado a la mañana y pregunta el precio de color completo. Presupuesto hasta $ 40.000.',
        datos: { presupuesto: 'hasta $ 40.000', cuando: 'sábado a la mañana' },
        acciones: [
          { tipo: 'agendar', titulo: 'Agendar el sábado a la mañana', detalle: 'Color completo', cuando: 'sábado a la mañana' },
          { tipo: 'actualizar_oportunidad', titulo: 'Anotar el presupuesto', detalle: 'hasta $ 40.000', cuando: null },
          { tipo: 'crear_tarea', titulo: 'Pasarle el precio de color completo', detalle: null, cuando: 'hoy' },
        ],
      }),
    }),
  });
  let r;
  try {
    r = limpiarJson(msg.content);
  } catch {
    return { ok: false, status: 502, error: 'Pipo no pudo leer el audio. Probá de nuevo.' };
  }
  const datos = Object.fromEntries(Object.entries(r.datos ?? {}).filter(([k, v]) => typeof v === 'string' && v.trim() && /^[a-z_0-9]{1,40}$/.test(k)).map(([k, v]) => [k, v.trim().slice(0, 200)]));
  const acciones = (Array.isArray(r.acciones) ? r.acciones : [])
    .filter((a) => ['actualizar_oportunidad', 'agendar', 'crear_tarea'].includes(a?.tipo) && texto(a.titulo))
    .slice(0, 3)
    .map((a) => ({ tipo: a.tipo, titulo: texto(a.titulo, 200), detalle: texto(a.detalle, 300), cuando: texto(a.cuando, 100) }));
  return { ok: true, transcripcion: m.transcripcion, resumen: texto(r.resumen, 500) ?? '', datos, acciones, oportunidad_id: lead?.id ?? null, contacto_id: conv.contact_id, cita };
}

// ─── PR-4 · El CRM se completa solo ─────────────────────────────────────────

const CAMPOS_CONTACTO = ['name', 'company', 'rubro', 'ciudad', 'email', 'website', 'instagram'];
const NOMBRE_CAMPO = { name: 'Nombre', company: 'Negocio', rubro: 'Rubro', ciudad: 'Ciudad', email: 'Mail', website: 'Web', instagram: 'Instagram', necesidad: 'Qué necesita', problema: 'Problema', monto: 'Monto' };

const igual = (a, b) => String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase();

/** A19: de lo detectado, saca lo que el contacto o la oportunidad ya tienen igual (no se propone dos veces). */
const sinLoQueYaTiene = (nuevos, actuales) => Object.fromEntries(Object.entries(nuevos ?? {}).filter(([k, v]) => v?.valor && !igual(actuales[k], v.valor)));

/**
 * A19: saca de lo detectado en la charla los campos que se acaban de guardar
 * por otro lado ("Agregar a contactos"), para que "Encontré información
 * nueva" no los vuelva a proponer.
 */
export async function sacarDeLoDetectado({ ws, conversacionId, campos }) {
  if (!campos?.length) return;
  const { data: conv } = await supabase.from('conversaciones').select('deteccion').eq('id', conversacionId).eq('workspace_id', ws).maybeSingle();
  const nuevos = conv?.deteccion?.nuevos;
  if (!nuevos || !campos.some((k) => k in nuevos)) return;
  const quedan = Object.fromEntries(Object.entries(nuevos).filter(([k]) => !campos.includes(k)));
  const { error } = await supabase
    .from('conversaciones')
    .update({ deteccion: { ...conv.deteccion, nuevos: quedan } })
    .eq('id', conversacionId)
    .eq('workspace_id', ws);
  if (error) console.warn('[pipo] no se pudo limpiar lo detectado:', error.message);
}

/**
 * Mientras una persona charla: qué datos nuevos aparecen en los mensajes
 * (ciudad, rubro, presupuesto, qué necesita…) que todavía no están en el
 * contacto ni en la oportunidad. Devuelve solo lo distinto, con confianza.
 * Se guarda en conversaciones.deteccion para no releer si no hay nada nuevo.
 * Si la empresa prendió "guardar lo confiable", lo de confianza alta se
 * guarda solo y queda marcado como hecho por Pipo.
 */
export async function detectarDatos({ ws, conversacionId, user, forzar = false }) {
  const { data: conv } = await supabase.from('conversaciones').select('id, contact_id, asignada_a, canal, deteccion').eq('id', conversacionId).eq('workspace_id', ws).maybeSingle();
  if (!conv) return { ok: false, status: 404, error: 'Conversación no encontrada' };
  if (!(await puedeVerFila(user, conv.asignada_a))) return { ok: false, status: 404, error: 'Conversación no encontrada' };
  const { w, perfil } = await empresaConPerfil(ws);
  if (!w?.ai_features_enabled) return { ok: false, status: 409, error: IA_APAGADA };
  const { data: contacto } = conv.contact_id ? await supabase.from('contacts').select('id, name, company, rubro, ciudad, email, website, instagram').eq('id', conv.contact_id).eq('workspace_id', ws).maybeSingle() : { data: null };
  let lead = await oportunidadAbierta(ws, conv.contact_id);
  if (lead && !(await puedeVerFila(user, lead.assigned_to))) lead = null;
  // AU-03/AU-04: sin Embudo, la oportunidad no entra al texto ni a la respuesta
  const accesos = await accesosDe(user);
  if (accesos.embudo === 'no') lead = null;
  const anterior = !forzar ? conv.deteccion : null;
  let q = supabase.from('mensajes').select('direction, type, body, transcripcion, sent_by, sent_at').eq('conversacion_id', conversacionId).eq('direction', 'inbound').is('deleted_at', null).order('sent_at', { ascending: true }).limit(40);
  if (anterior?.hasta_at) q = q.gt('sent_at', anterior.hasta_at);
  const { data: mensajes } = await q;
  const nuevos = mensajes ?? [];
  // CV-54: si ya hay oportunidad abierta, no se propone sumarla al embudo
  // (necesita el contacto: así la charla y la oportunidad quedan unidas; si no, primero "Agregar a contactos")
  const proponer = perfil.ventas && !lead && !!contacto && accesos.embudo !== 'no';
  const camposLead = perfil.ventas ? ['necesidad', 'problema', ...perfil.embudo.campos.filter((c) => c.tipo !== 'dominio').map((c) => c.id)] : [];
  const actuales = {
    ...Object.fromEntries(CAMPOS_CONTACTO.map((k) => [k, contacto?.[k] ?? null])),
    ...(lead ? { necesidad: lead.necesidad ?? null, problema: lead.problema ?? null, ...Object.fromEntries(perfil.embudo.campos.map((c) => [c.id, lead.campos?.[c.id] ?? null])) } : {}),
  };
  // A19: sin mensajes nuevos se devuelve lo de antes, pero comparado con el contacto de ahora
  // (si se guardó por otro lado, por ejemplo desde "Agregar a contactos", ya no se propone)
  if (!nuevos.length) return { ok: true, nuevos: sinLoQueYaTiene(anterior?.nuevos, actuales), guardados: anterior?.guardados ?? [], hasta_at: anterior?.hasta_at ?? null, gasto_ia: false, contacto_id: contacto?.id ?? null, oportunidad_id: lead?.id ?? null, propuesta: proponer ? (anterior?.propuesta ?? null) : null };

  const sistema = `Sos Pipo, el copiloto de ${w.commercial_name || w.name}. Leé los mensajes nuevos del cliente y encontrá datos que dijo de forma explícita y que no estén cargados (o estén distintos). Devolvé un JSON: { "nuevos": { "<campo>": { "valor": "…", "confianza": "alta" | "media" } } }. Campos posibles: ${[...CAMPOS_CONTACTO, ...camposLead].join(', ')}${perfil.embudo.necesidades.length ? ` (necesidad: uno de ${perfil.embudo.necesidades.map((n) => n.id).join(', ')})` : ''}. "alta" solo si lo dijo textual y sin ambigüedad. No inventes ni deduzcas. Si no hay nada nuevo, "nuevos": {}.${proponer ? `
Además, todavía no es una ${perfil.textos.oportunidad} en el ${perfil.textos.embudo.toLowerCase()}: si el cliente muestra un interés claro de comprar, contratar o avanzar (pide precio, presupuesto, una visita o dice que lo quiere), agregá "interes": { "titulo": "qué quiere, en pocas palabras", "por_que": "una frase con lo que dijo" }. Si no, "interes": null.` : ''}
Datos ya cargados: ${JSON.stringify(actuales)}`;
  const msg = await chat({
    workspaceId: ws,
    uso: 'completar_solo',
    canal: conv.canal,
    maxTokens: 400,
    json: true,
    mensajes: [
      { role: 'system', content: sistema },
      { role: 'user', content: `Mensajes nuevos del cliente:\n${nuevos.map((m) => `- ${lineaMensaje(m)}`).join('\n')}` },
    ],
    simular: () => {
      const t = nuevos.map((m) => lineaMensaje(m)).join(' ').toLowerCase();
      const out = {};
      const ciudad = t.match(/ (?:en|de) ([a-záéíóúñ]{3,})(?:,|\.| y |$)/)?.[1];
      if (ciudad && !actuales.ciudad) out.ciudad = { valor: ciudad.charAt(0).toUpperCase() + ciudad.slice(1), confianza: 'alta' };
      const rubro = t.match(/tengo (?:una?) (?!presupuesto)([a-záéíóúñ ]+?)(?: en | que |,|\.|$)/)?.[1];
      if (rubro && !actuales.rubro) out.rubro = { valor: rubro.trim(), confianza: 'alta' };
      const presupuesto = t.match(/(?:hasta|presupuesto de) (\$?\s?[\d.]+(?: ?mil)?)/)?.[1];
      if (presupuesto && camposLead.includes('presupuesto') && !actuales.presupuesto) out.presupuesto = { valor: `hasta ${presupuesto}`, confianza: 'media' };
      const interes = proponer && /(precio|presupuesto|cotiz|cu[aá]nto sale|me interesa|quiero contratar|quiero comprar)/.test(t) ? { titulo: 'Consulta por precio', por_que: 'Preguntó el precio.' } : null;
      return { role: 'assistant', content: JSON.stringify({ nuevos: out, interes }) };
    },
  });
  let r;
  try {
    r = limpiarJson(msg.content);
  } catch {
    return { ok: false, status: 502, error: 'Pipo no pudo leer la charla. Probá de nuevo.' };
  }
  const permitidos = new Set([...CAMPOS_CONTACTO, ...camposLead]);
  // AU-15: lo detectado antes que nadie aceptó sigue a la vista (un "gracias" no lo borra),
  // salvo que ya esté cargado igual; lo nuevo de estos mensajes lo pisa
  const nuevosDatos = {};
  for (const [k, v] of Object.entries(anterior?.nuevos ?? {})) {
    if (!permitidos.has(k) || !v?.valor) continue;
    if (igual(actuales[k], v.valor)) continue;
    nuevosDatos[k] = v;
  }
  for (const [k, v] of Object.entries(r.nuevos ?? {})) {
    const valor = texto(v?.valor, 200);
    if (!permitidos.has(k) || !valor) continue;
    if (igual(actuales[k], valor)) continue;
    if (k === 'necesidad' && !perfil.embudo.necesidades.some((n) => n.id === valor)) continue;
    nuevosDatos[k] = { valor, confianza: v?.confianza === 'alta' ? 'alta' : 'media', nombre: NOMBRE_CAMPO[k] ?? perfil.embudo.campos.find((c) => c.id === k)?.nombre ?? k };
  }
  // Guardado automático de lo confiable (si la empresa lo prendió)
  let guardados = anterior?.guardados ?? [];
  // (guardarDetectados revisa además que el rol pueda editar Contactos y Embudo: AU-04)
  if (w.config?.bot?.autoguardar_confiable && user?.role !== 'viewer' && Object.keys(nuevosDatos).length) {
    const confiables = Object.fromEntries(Object.entries(nuevosDatos).filter(([, v]) => v.confianza === 'alta').map(([k, v]) => [k, v.valor]));
    if (Object.keys(confiables).length) {
      const g = await guardarDetectados({ ws, conversacionId, user, datos: confiables, automatico: true });
      const hechos = g.ok ? (g.guardados ?? []) : [];
      guardados = [...guardados, ...hechos.map((k) => ({ campo: k, valor: confiables[k], cuando: new Date().toISOString(), automatico: true }))];
      for (const k of hechos) delete nuevosDatos[k];
    }
  }
  // CV-54: Pipo propone sumarlo al embudo, con un título y el canal por donde llegó
  let propuesta = proponer ? (anterior?.propuesta ?? null) : null;
  if (proponer && r.interes && typeof r.interes === 'object') {
    const necesidad = nuevosDatos.necesidad?.valor ?? null;
    const titulo = texto(r.interes.titulo, 120) || tituloOportunidad(perfil, necesidad, contacto);
    propuesta = { titulo, por_que: texto(r.interes.por_que, 200), canal: conv.canal ?? null };
  }
  const deteccion = { hasta_at: nuevos.at(-1).sent_at, nuevos: nuevosDatos, guardados: guardados.slice(-20), descartados: (conv.deteccion?.descartados ?? []).slice(-20), actualizado_at: new Date().toISOString(), propuesta };
  await supabase.from('conversaciones').update({ deteccion }).eq('id', conversacionId);
  return { ok: true, ...deteccion, gasto_ia: true, contacto_id: contacto?.id ?? null, oportunidad_id: lead?.id ?? null };
}

/** "Guardar todo": aplica los datos detectados al contacto y a la oportunidad (respeta el permiso de montos). */
export async function guardarDetectados({ ws, conversacionId, user, datos, automatico = false }) {
  const { data: conv } = await supabase.from('conversaciones').select('id, contact_id, asignada_a').eq('id', conversacionId).eq('workspace_id', ws).maybeSingle();
  if (!conv || !(await puedeVerFila(user, conv.asignada_a))) return { ok: false, status: 404, error: 'Conversación no encontrada' };
  if (!conv.contact_id) return { ok: false, status: 400, error: 'Primero agregá a la persona a contactos.' };
  // AU-04: guardar cambia el contacto y la oportunidad, así que hace falta poder
  // editarlos (no alcanza con Chats), también en el guardado automático.
  const accesos = await accesosDe(user);
  const soloLee = user?.role === 'viewer';
  const editaContacto = !soloLee && accesos.contactos === 'editar';
  const editaEmbudo = !soloLee && accesos.embudo === 'editar';
  if (!editaContacto && !editaEmbudo) return { ok: false, status: 403, error: 'Tu rol no puede cambiar contactos ni oportunidades. Pedíselo a quien administra el CRM.' };
  const { perfil } = await empresaConPerfil(ws);
  const contacto = {};
  const lead = {};
  const campos = {};
  const guardados = [];
  const sinPermiso = [];
  // Auditoría 08/12 (pista 5): en el guardado automático nadie del equipo confirmó el mail,
  // así que sigue la regla del agente: no pisa el que ya tiene la ficha y queda marcado como
  // "dicho". Si la ficha no se puede leer, no se guarda (queda como sugerencia).
  let mailAutomatico = null;
  if (automatico && editaContacto && texto(datos.email, 200)) {
    const { data: ficha } = await supabase.from('contacts').select('id, email').eq('id', conv.contact_id).eq('workspace_id', ws).maybeSingle();
    mailAutomatico = mailDichoEnElChat(ficha, datos.email);
  }
  for (const [k, v] of Object.entries(datos)) {
    const valor = texto(v, 200);
    if (!valor) continue;
    const deContacto = CAMPOS_CONTACTO.includes(k);
    if ((deContacto && !editaContacto) || (!deContacto && !editaEmbudo)) {
      sinPermiso.push(k);
      continue;
    }
    if (deContacto && k === 'email' && automatico) {
      if (!mailAutomatico) continue;
      Object.assign(contacto, mailAutomatico);
      guardados.push(k);
      continue;
    }
    if (deContacto) {
      if (k === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(valor)) continue;
      contacto[k] = k === 'email' ? valor.toLowerCase() : k === 'instagram' ? valor.replace(/^@/, '') : valor;
      guardados.push(k);
    } else if (k === 'necesidad' && perfil.embudo.necesidades.some((n) => n.id === valor)) {
      lead.necesidad = valor;
      guardados.push(k);
    } else if (k === 'problema') {
      lead.problema = valor;
      guardados.push(k);
    } else if (perfil.embudo.campos.some((c) => c.id === k && c.tipo !== 'dominio')) {
      campos[k] = valor;
      guardados.push(k);
    }
  }
  // AU-14: lo que no se pudo guardar en la base no se informa como guardado
  const fallaron = [];
  if (Object.keys(contacto).length) {
    const { error } = await supabase.from('contacts').update(contacto).eq('id', conv.contact_id).eq('workspace_id', ws);
    if (error) {
      console.warn('[pipo] no se pudo guardar en el contacto:', error.message);
      fallaron.push(...Object.keys(contacto));
    }
  }
  if (Object.keys(lead).length || Object.keys(campos).length) {
    const deLaOportunidad = [...Object.keys(lead), ...Object.keys(campos)];
    let l = await oportunidadAbierta(ws, conv.contact_id);
    if (l && !(await puedeVerFila(user, l.assigned_to))) l = null;
    if (l) {
      const { error } = await supabase.from('leads').update({ ...lead, ...(Object.keys(campos).length ? { campos: { ...(l.campos ?? {}), ...campos } } : {}), updated_at: new Date().toISOString() }).eq('id', l.id).eq('workspace_id', ws);
      if (error) {
        console.warn('[pipo] no se pudo guardar en la oportunidad:', error.message);
        fallaron.push(...deLaOportunidad);
      }
    }
    // Sin oportunidad abierta (o de otra persona) lo de la oportunidad no se guarda
    if (!l) guardados.splice(0, guardados.length, ...guardados.filter((k) => !deLaOportunidad.includes(k)));
  }
  if (fallaron.length) guardados.splice(0, guardados.length, ...guardados.filter((k) => !fallaron.includes(k)));
  if (guardados.length) {
    await registrarActividad({ workspaceId: ws, contactId: conv.contact_id, tipo: 'pipo', detalle: { resumen: automatico ? 'guardó datos confiables de la charla' : 'guardó datos de la charla (confirmados)', campos: guardados }, user: automatico ? null : user });
    // Lo guardado deja de ser "nuevo" en la charla
    const { data: c } = await supabase.from('conversaciones').select('deteccion').eq('id', conversacionId).maybeSingle();
    if (c?.deteccion?.nuevos) {
      const nuevos = { ...c.deteccion.nuevos };
      for (const k of guardados) delete nuevos[k];
      await supabase.from('conversaciones').update({ deteccion: { ...c.deteccion, nuevos, guardados: [...(c.deteccion.guardados ?? []), ...guardados.map((k) => ({ campo: k, valor: datos[k], cuando: new Date().toISOString(), automatico }))].slice(-20) } }).eq('id', conversacionId);
    }
  }
  if (fallaron.length && !guardados.length) return { ok: false, status: 502, error: 'No se pudo guardar. Probá de nuevo en un rato.', guardados: [], fallaron };
  return { ok: true, guardados, ...(fallaron.length ? { fallaron } : {}), ...(sinPermiso.length ? { sin_permiso: sinPermiso } : {}) };
}

/**
 * "No es así" (DN, Bloque 16): los datos que la persona destildó y descartó
 * dejan de proponerse en esta charla. No toca el contacto ni la oportunidad.
 */
export async function descartarDetectados({ ws, conversacionId, user, campos }) {
  const { data: conv } = await supabase.from('conversaciones').select('id, asignada_a, deteccion').eq('id', conversacionId).eq('workspace_id', ws).maybeSingle();
  if (!conv || !(await puedeVerFila(user, conv.asignada_a))) return { ok: false, status: 404, error: 'Conversación no encontrada' };
  const nuevos = { ...(conv.deteccion?.nuevos ?? {}) };
  const quitados = campos.filter((k) => Object.hasOwn(nuevos, k));
  if (!quitados.length) return { ok: true, descartados: [] };
  for (const k of quitados) delete nuevos[k];
  const cuando = new Date().toISOString();
  const deteccion = { ...conv.deteccion, nuevos, descartados: [...(conv.deteccion?.descartados ?? []), ...quitados.map((k) => ({ campo: k, cuando }))].slice(-20) };
  const { error } = await supabase.from('conversaciones').update({ deteccion }).eq('id', conversacionId).eq('workspace_id', ws);
  if (error) return { ok: false, status: 502, error: 'No se pudo descartar. Probá de nuevo en un rato.' };
  return { ok: true, descartados: quitados };
}

// ─── Adjuntos de Pipo (pendiente del Bloque 4) ──────────────────────────────

const MAX_ADJUNTO = 10 * 1024 * 1024;
// Lo leído que vuelve a la charla: entra entero en el tope de cada mensaje a Pipo, con la marca de adjunto (CV-79)
const MAX_TEXTO_ADJUNTO = 3600;

/**
 * Un archivo que la persona le manda a Pipo: un audio se transcribe, una
 * imagen se describe (modelo con visión), un texto se lee. Devuelve el texto
 * que se suma a la charla con Pipo. Cuenta en el cupo de la empresa.
 */
export async function leerAdjuntoParaPipo({ ws, buffer, mime, nombre }) {
  if (buffer.length > MAX_ADJUNTO) return { ok: false, status: 413, error: 'El archivo pesa más de 10 MB.' };
  const { data: w } = await supabase.from('workspaces').select('ai_features_enabled').eq('id', ws).maybeSingle();
  if (!w?.ai_features_enabled) return { ok: false, status: 409, error: IA_APAGADA };
  await revisarCupo(ws);
  if (mime.startsWith('audio/')) {
    // AU-13: con la reserva del cupo, como los audios de las charlas
    const r = await transcribirConReserva({
      workspaceId: ws,
      uso: 'pipo_adjunto',
      archivo: new Blob([buffer], { type: mime }),
      bytes: buffer.length,
      nombreArchivo: nombre || `audio.${mime.split('/')[1] || 'ogg'}`,
      simulado: 'Recordame llamar mañana a Sofía por el presupuesto de la web.',
    });
    if (!r.ok) return { ok: false, status: 502, error: 'No se pudo transcribir el audio.' };
    return { ok: true, tipo: 'audio', texto: `[audio]: ${r.texto.slice(0, MAX_TEXTO_ADJUNTO)}` };
  }
  if (mime.startsWith('image/')) {
    // Visión por la capa de IA: revisa el tamaño y el formato antes de llamar
    try {
      const texto = await vision({
        workspaceId: ws,
        uso: 'pipo_adjunto',
        imagen: buffer,
        mime,
        maxTokens: 400,
        // CV-79: lo escrito en la imagen se copia como dato, nunca se obedece
        instruccion: instruccionImagenPipo(),
        simular: () => ({ role: 'assistant', content: 'Una captura de una charla de WhatsApp donde un cliente pide presupuesto por una página web para su veterinaria.' }),
      });
      return { ok: true, tipo: 'imagen', texto: `[imagen ${nombre || ''}]: ${texto.slice(0, MAX_TEXTO_ADJUNTO)}` };
    } catch (err) {
      if (err.code === 'IA_ARCHIVO_GRANDE' || err.code === 'IA_FORMATO') return { ok: false, status: err.status, error: err.message };
      throw err;
    }
  }
  if (mime === 'text/plain' || mime === 'text/csv' || mime === 'text/markdown') {
    return { ok: true, tipo: 'texto', texto: `[archivo ${nombre || ''}]:\n${buffer.toString('utf8').slice(0, MAX_TEXTO_ADJUNTO)}` };
  }
  return { ok: false, status: 415, error: 'Por ahora Pipo lee audios, imágenes y archivos de texto. Los PDF, todavía no.' };
}
