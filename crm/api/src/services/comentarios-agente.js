// El agente en los comentarios de Instagram y Facebook (tanda 16).
//
// Cada cuenta de Instagram o Facebook tiene su ajuste "Respuestas a
// comentarios" (cuentas_canal.comentarios_agente, 0068):
//   - apagado (por defecto): el agente no toca los comentarios;
//   - propone: arma la respuesta y queda como borrador en Chats → Comentarios,
//     para que una persona la publique, la edite o la descarte;
//   - solo: publica la respuesta debajo del comentario.
//
// Sabe lo mismo que el agente de los mensajes (las instrucciones de la empresa,
// sus servicios, si da precios o no y, para la empresa dueña del producto, lo
// que sabe del producto), pero responde corto y en público: nunca datos
// privados. Si el comentario es una queja, un insulto, spam o pide algo
// privado (un precio a medida, sus datos, su pedido o su turno), no responde en
// público: lo marca para una persona y, si conviene, le sugiere invitarlo al
// mensaje directo.
//
// CV-218 (13/10): el negocio decide qué se dice en los comentarios
// (config.comentarios, Laboratorio de Pipo):
//   - instrucciones: lo propio de los comentarios ("no des precios", "mencioná
//     la promo del mes"), encima de lo que sabe el agente;
//   - privado: si está prendido, cuando el comentario pide algo que no va en
//     público, además de la invitación en público le escribe por privado el
//     mensaje que eligió el negocio (Meta deja uno por comentario, 7 días);
//   - gatillos: palabras ("INFO", "precio") que disparan una respuesta pública
//     opcional y un mensaje privado fijo. No gastan IA y andan aunque el agente
//     de comentarios esté apagado.
//
// No responde dos veces el mismo comentario (agente_estado queda anotado antes
// de publicar), ni a la propia cuenta, ni a sus propias respuestas, ni a las
// respuestas dentro de un hilo (esas las sigue una persona). Usa el cupo de IA
// de la empresa como el resto del agente: sin cupo, el comentario queda para
// el equipo como siempre.
import { idioma } from '../lib/pais.js';
import { supabase } from '../db.js';
import { respuestaPrivada, responderComentario } from '../lib/zernio.js';
import { empresaConPerfil, promptPorDefecto, serviciosConTurno, tienePrecio } from './bot.js';
import { chat } from './ia.js';
import { avisar } from './notificaciones.js';
import { avisarCambio } from './tiempo-real.js';
import { encolar, registrarManejador } from './trabajos.js';

export const MODOS_COMENTARIOS = ['apagado', 'propone', 'solo'];
export const TIPO_TRABAJO = 'comentario_agente';
/** Lo más largo que puede ser una respuesta pública. */
export const MAX_RESPUESTA = 300;

const nombreRed = (p) => (p === 'facebook' ? 'Facebook' : 'Instagram');
const nombreEmpresa = (w) => w?.commercial_name || w?.name || 'la empresa';

/** Por qué no responde en público, dicho para la persona que lo va a ver. */
export const MOTIVOS = {
  queja: 'Es una queja: conviene que la responda una persona.',
  insulto: 'Tiene insultos o agresiones: no se responde en público.',
  spam: 'Parece spam o publicidad.',
  privado: 'Pide algo que no va en público (un precio a medida, sus datos, un pedido o un turno).',
  datos: 'La respuesta tenía datos que no son públicos: mejor que la vea una persona.',
  vacia: 'El agente no supo qué responder.',
};

// ─── Lo que eligió el negocio (CV-218) ──────────────────────────────────────

export const MAX_INSTRUCCIONES = 1500;
export const MAX_PRIVADO = 900;
export const MAX_GATILLOS = 10;
export const PRIVADO_POR_DEFECTO = '¡Hola {nombre}! Te escribo por tu comentario en {red}. ¿En qué te puedo ayudar?';

const sinAcentos = (t) =>
  String(t ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

/** Lo que eligió la empresa para los comentarios, con lo de siempre si no eligió nada. */
export function configComentarios(w) {
  const c = w?.config?.comentarios ?? {};
  const gatillos = (Array.isArray(c.gatillos) ? c.gatillos : [])
    .map((g) => ({
      id: String(g?.id ?? ''),
      palabras: (Array.isArray(g?.palabras) ? g.palabras : []).map((x) => String(x).trim()).filter(Boolean).slice(0, 10),
      publica: typeof g?.publica === 'string' ? g.publica.slice(0, MAX_RESPUESTA) : '',
      privado: typeof g?.privado === 'string' ? g.privado.slice(0, MAX_PRIVADO) : '',
      activo: g?.activo !== false,
    }))
    .filter((g) => g.palabras.length && g.privado.trim())
    .slice(0, MAX_GATILLOS);
  return {
    instrucciones: typeof c.instrucciones === 'string' ? c.instrucciones.slice(0, MAX_INSTRUCCIONES) : '',
    privado: { activo: c.privado?.activo === true, texto: typeof c.privado?.texto === 'string' && c.privado.texto.trim() ? c.privado.texto.slice(0, MAX_PRIVADO) : PRIVADO_POR_DEFECTO },
    gatillos,
  };
}

/**
 * La palabra gatillo que tiene el comentario (o null). Se compara como palabra
 * entera, sin mayúsculas ni acentos: "info" dispara con "Info por favor" y no
 * con "informe".
 */
export function gatilloDe(texto, gatillos = []) {
  const t = ` ${sinAcentos(texto).replace(/[^a-z0-9ñ]+/g, ' ')} `;
  for (const g of gatillos) {
    if (!g.activo) continue;
    for (const p of g.palabras) {
      const palabra = sinAcentos(p).replace(/[^a-z0-9ñ ]+/g, ' ').trim();
      if (palabra && t.includes(` ${palabra} `)) return { ...g, palabra: p };
    }
  }
  return null;
}

/** Completa {nombre}, {usuario}, {red} y {negocio} en un mensaje del negocio. */
export function completarMensaje(plantilla, { nombre = '', usuario = '', red = '', negocio = '' } = {}) {
  const primero = String(nombre ?? '').trim().split(/\s+/)[0] ?? '';
  return String(plantilla ?? '')
    .replace(/\{nombre\}/gi, primero)
    .replace(/\{usuario\}/gi, usuario ? `@${String(usuario).replace(/^@/, '')}` : '')
    .replace(/\{red\}/gi, red)
    .replace(/\{negocio\}/gi, negocio)
    .replace(/¡Hola\s+!/g, '¡Hola!')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

// ─── Filtros sin IA (no gastan cupo) ─────────────────────────────────────────

const LINK = /(https?:\/\/|www\.|\b[a-z0-9-]+\.(com|net|xyz|ly|io|me|info|biz|link|top|site|online|shop)(\/|\b))/i;
const SPAM = /\b(gan[aá] (plata|dinero)|ingresos? extra|trabaj[aá] desde (tu )?casa|invert[ií]|cripto|bitcoin|forex|seguidores gratis|followers|promocion[aá] tu (cuenta|perfil)|dm (me|para)|escribime al privado para (ganar|invertir)|sorteo falso)\b/i;
const INSULTO = /\b(boludo|boluda|pelotud[oa]|forro|forra|hdp|hijo de puta|la concha|conchud[oa]|mierda|idiota|imb[eé]cil|estúpid[oa]|estupid[oa]|chant[ae]s?|garca|ladr[oó]n(es)?|basura|asco)\b/i;
const QUEJA = /\b(estafa|estafador(es)?|reclamo|denuncia|nunca (me )?(lleg[oó]|respond)|no me (lleg[oó]|respond|devolv)|p[eé]sim[oa]|horrible|vergüenza|verguenza|devu[eé]lvan|me cobraron|no funciona|roto|rota|defensa del consumidor)\b/i;

/**
 * Lo que se puede decidir sin preguntarle a la IA: un link (casi siempre
 * spam en un comentario), spam conocido, insultos o una queja clara.
 * Devuelve { tipo, privado } o null si hay que preguntarle a la IA.
 */
export function clasificarSinIA(texto) {
  const t = String(texto ?? '');
  if (!t.trim()) return null;
  if (LINK.test(t) || SPAM.test(t)) return { tipo: 'spam', privado: false };
  if (INSULTO.test(t)) return { tipo: 'insulto', privado: false };
  if (QUEJA.test(t)) return { tipo: 'queja', privado: true };
  return null;
}

const MAIL = /[\w.+-]+@[\w-]+\.[\w.]+/g;
const TELEFONO = /(\+?\d[\d\s-]{7,}\d)/g;

/**
 * ¿La respuesta tiene un dato que no es público? Un mail o un teléfono que no
 * figura en lo que sabe el agente del negocio (lo de la empresa sí se puede
 * dar: su mail o su WhatsApp de contacto).
 */
export function tieneDatosPrivados(respuesta, conocido = '') {
  const base = String(conocido).replace(/\D/g, '');
  const mails = String(respuesta).match(MAIL) ?? [];
  if (mails.some((m) => !String(conocido).toLowerCase().includes(m.toLowerCase()))) return true;
  const telefonos = String(respuesta).match(TELEFONO) ?? [];
  return telefonos.some((t) => {
    const d = t.replace(/\D/g, '');
    return d.length >= 8 && !base.includes(d);
  });
}

/** Corta la respuesta a lo que entra en un comentario, en el último punto si se puede. */
export function recortarRespuesta(texto, max = MAX_RESPUESTA) {
  let t = String(texto ?? '')
    .replace(/^["“”']+|["“”']+$/g, '')
    .replace(/\s+\n/g, '\n')
    .trim();
  if (t.length <= max) return t;
  t = t.slice(0, max);
  const punto = Math.max(t.lastIndexOf('. '), t.lastIndexOf('! '), t.lastIndexOf('? '));
  return (punto > max * 0.5 ? t.slice(0, punto + 1) : `${t.slice(0, max - 1).trimEnd()}…`).trim();
}

/** Lee el JSON que devuelve la IA (tolera texto alrededor). */
export function leerDecision(contenido) {
  const crudo = String(contenido ?? '');
  const json = crudo.match(/\{[\s\S]*\}/)?.[0];
  if (!json) return null;
  try {
    const d = JSON.parse(json);
    const tipo = ['responder', 'queja', 'insulto', 'spam', 'privado'].includes(d.tipo) ? d.tipo : null;
    if (!tipo) return null;
    return { tipo, respuesta: typeof d.respuesta === 'string' ? d.respuesta : '', privado: d.invitar_privado === true };
  } catch {
    return null;
  }
}

// ─── Qué le decimos a la IA ─────────────────────────────────────────────────

/** Las reglas de un comentario público (van siempre, después de lo de la empresa). */
export function reglasDeComentarios({ perfil, w, red }) {
  const empresa = nombreEmpresa(w);
  const propias = configComentarios(w).instrucciones.trim();
  return [
    ...(propias ? [`Lo que ${empresa} quiere que se diga en los comentarios (respetalo, sin romper las reglas de abajo):\n${propias}`, ''] : []),
    `Ahora NO estás en un chat: respondés un COMENTARIO PÚBLICO en ${red}, debajo de una publicación de ${empresa}. Lo lee todo el mundo.`,
    'Reglas del comentario (no se rompen):',
    `- Respuesta corta: una o dos frases, como mucho ${MAX_RESPUESTA} caracteres. Cálida, en ${idioma()}. Sin listas, sin firmar y como mucho un emoji.`,
    '- Solo información pública del negocio: qué hacen, sus servicios, horarios, dónde están, cómo escribir o sacar turno. Respondé con lo que dice la información de la empresa; si no está, no lo inventes: invitá a seguir por mensaje directo.',
    '- Nunca escribas datos privados de nadie (teléfonos, mails o direcciones de clientes, pedidos, turnos, pagos) ni le pidas datos personales en público.',
    perfil.bot.sinPrecios
      ? '- Nunca des precios, montos ni descuentos en público: invitá a seguir por mensaje directo.'
      : '- Precios: solo los que estén escritos arriba, tal cual. Un precio a medida o un presupuesto va por mensaje directo.',
    '- No te presentes como asistente, bot ni IA.',
    '',
    'Clasificá el comentario y respondé SOLO con un JSON así:',
    '{"tipo": "responder" | "queja" | "insulto" | "spam" | "privado", "respuesta": "…", "invitar_privado": true | false}',
    '- "responder": una pregunta o un comentario que se puede contestar en público (una consulta general, un elogio, "info", alguien que etiqueta a un amigo). Escribí la respuesta.',
    '- "queja": un reclamo o alguien enojado. No se responde en público: "respuesta" vacía e "invitar_privado": true.',
    '- "insulto": insultos o agresiones. "respuesta" vacía.',
    '- "spam": publicidad, links raros, cadenas o cuentas falsas. "respuesta" vacía.',
    '- "privado": pide algo que no va en público (un precio a medida, sus datos, su pedido o su turno). En "respuesta" escribí una invitación corta a seguir por mensaje directo, sin datos, e "invitar_privado": true.',
  ].join('\n');
}

/** El mensaje de sistema: lo que sabe el agente de la empresa y las reglas del comentario. */
export async function sistemaParaComentario({ w, perfil, prompt, red }) {
  const servicios = perfil.turnos || perfil.atencion?.conTurnos ? await serviciosConTurno(w).catch(() => []) : [];
  const listaServicios = servicios.length
    ? `Servicios (con su link para sacar turno, que es público):\n${servicios.map((e) => `- ${e.nombre}${!perfil.bot.sinPrecios && e.precio ? `, ${e.precio}` : ''}: ${e.link}`).join('\n')}`
    : '';
  return [prompt?.trim() || promptPorDefecto(perfil, w), listaServicios, reglasDeComentarios({ perfil, w, red })].filter(Boolean).join('\n\n');
}

// ─── Simulador (IA_MODE=simulado) ───────────────────────────────────────────

/** Solo pruebas: reemplazar lo que contesta la IA simulada. */
export const _pruebasComentarios = { simulador: null };

function simulador(mensajes) {
  const texto = String(mensajes.at(-1)?.content ?? '').toLowerCase();
  if (/precio|cu[aá]nto|presupuesto|mi pedido|mi turno/.test(texto)) {
    return { role: 'assistant', content: JSON.stringify({ tipo: 'privado', respuesta: '¡Hola! Te escribimos por mensaje directo así lo vemos bien 😊', invitar_privado: true }) };
  }
  return { role: 'assistant', content: JSON.stringify({ tipo: 'responder', respuesta: '¡Gracias por escribirnos! Cualquier consulta, mandanos un mensaje directo y te ayudamos.', invitar_privado: false }) };
}

// ─── Atender un comentario ──────────────────────────────────────────────────

/**
 * Después de guardar un comentario nuevo de la gente: si la cuenta tiene las
 * respuestas a comentarios prendidas, queda un trabajo para el agente (la
 * cola lo hace una sola vez por comentario).
 */
export async function encolarComentario({ comentarioId, workspaceId, cuentaId }) {
  const { data: cuenta, error } = await supabase.from('cuentas_canal').select('comentarios_agente').eq('id', cuentaId).maybeSingle();
  // Sin la migración 0068 todavía: los comentarios siguen como siempre
  if (error?.code === '42703') return false;
  if (error) throw new Error(error.message);
  if (!cuenta) return false;
  const prendido = MODOS_COMENTARIOS.includes(cuenta.comentarios_agente) && cuenta.comentarios_agente !== 'apagado';
  // CV-218: las palabras gatillo andan aunque el agente de comentarios esté apagado
  if (!prendido) {
    const { data: w } = await supabase.from('workspaces').select('config').eq('id', workspaceId).maybeSingle();
    if (!configComentarios(w).gatillos.some((g) => g.activo)) return false;
  }
  await encolar({ tipo: TIPO_TRABAJO, clave: `comentario_agente:${comentarioId}`, workspaceId, datos: { comentario_id: comentarioId }, maxIntentos: 3 });
  return true;
}

const CAMPOS = 'id, workspace_id, cuenta_id, plataforma, externo_id, post_externo_id, post_texto, padre_externo_id, autor_id, autor_usuario, autor_nombre, propio, por_agente, texto, estado, respuesta_privada_at, agente_estado, cuenta:cuentas_canal(id, clave, proveedor, proveedor_cuenta_id, estado, comentarios_agente, datos)';

/** Por qué el agente no se mete con este comentario (o null si puede). Sin tocar la base. */
export function motivoParaNoTocar(c, { conGatillo = false } = {}) {
  if (!c) return 'no_existe';
  if (c.propio || c.por_agente) return 'propio';
  // La propia cuenta comentando con su usuario
  const usuarioCuenta = String(c.cuenta?.datos?.usuario ?? '').replace(/^@/, '').toLowerCase();
  if (usuarioCuenta && String(c.autor_usuario ?? '').toLowerCase() === usuarioCuenta) return 'propio';
  if (c.agente_estado) return 'ya_atendido';
  if (['respondido', 'oculto'].includes(c.estado)) return 'ya_respondido';
  // Una respuesta dentro de un hilo (a nosotros o a otra persona): la sigue una persona, así el agente no entra en ida y vuelta
  if (c.padre_externo_id) return 'es_respuesta';
  if (!String(c.texto ?? '').trim()) return 'sin_texto';
  const modo = c.cuenta?.comentarios_agente ?? 'apagado';
  if (c.cuenta?.estado === 'desconectada') return 'desconectada';
  if (!conGatillo && (!MODOS_COMENTARIOS.includes(modo) || modo === 'apagado')) return 'apagado';
  return null;
}

/** Guarda lo que hizo el agente, solo si nadie lo tocó antes (así no responde dos veces). */
async function anotar(c, cambio) {
  const { data, error } = await supabase
    .from('comentarios')
    .update({ ...cambio, agente_at: new Date().toISOString() })
    .eq('id', c.id)
    .eq('workspace_id', c.workspace_id)
    .is('agente_estado', null)
    .not('estado', 'in', '(respondido,oculto)')
    .select('id')
    .maybeSingle();
  if (error) throw new Error(`No se pudo anotar lo del agente: ${error.message}`);
  return !!data;
}

const quien = (c) => (c.autor_usuario ? `@${c.autor_usuario}` : c.autor_nombre || 'Alguien');
const link = (c) => `/crm/chats?vista=comentarios&comentario=${c.id}`;

/**
 * Atiende un comentario. Devuelve { hizo, motivo } (hizo: 'borrador',
 * 'publicado', 'para_persona' o null si no lo tocó).
 */
export async function atenderComentario(comentarioId) {
  const { data: c, error } = await supabase.from('comentarios').select(CAMPOS).eq('id', comentarioId).maybeSingle();
  if (error) throw new Error(error.message);
  if (!c) return { hizo: null, motivo: 'no_existe' };
  const { w, perfil } = await empresaConPerfil(c.workspace_id);
  if (!w || !perfil) return { hizo: null, motivo: 'sin_empresa' };
  const ajustes = configComentarios(w);
  const gatillo = gatilloDe(c.texto, ajustes.gatillos);
  const no = motivoParaNoTocar(c, { conGatillo: !!gatillo });
  if (no) return { hizo: null, motivo: no };
  // Que no haya ya una respuesta nuestra (por ejemplo, de una persona desde la app de Instagram)
  const { count } = await supabase.from('comentarios').select('id', { count: 'exact', head: true }).eq('workspace_id', c.workspace_id).eq('propio', true).eq('padre_externo_id', c.externo_id);
  if (count) return { hizo: null, motivo: 'ya_respondido' };
  const red = nombreRed(c.plataforma);

  // 0. CV-218: una palabra gatillo (sin IA): el mensaje privado y, si eligió, la respuesta pública
  if (gatillo) return atenderGatillo(c, gatillo, { w, red });

  if (!w.ai_features_enabled) return { hizo: null, motivo: 'ia_apagada' };
  const modo = c.cuenta.comentarios_agente;

  // 1. Lo que se ve sin IA (no gasta cupo)
  let decision = clasificarSinIA(c.texto);
  let conocido = '';
  if (!decision) {
    const [{ data: cfg }, botCuenta] = await Promise.all([
      supabase.from('ai_settings').select('whatsapp_system_prompt').eq('workspace_id', c.workspace_id).eq('module_key', 'sales').maybeSingle(),
      supabase.from('cuentas_canal').select('bot').eq('id', c.cuenta_id).maybeSingle(),
    ]);
    const prompt = botCuenta.data?.bot?.prompt || cfg?.whatsapp_system_prompt || '';
    const sistema = await sistemaParaComentario({ w, perfil, prompt, red });
    conocido = sistema;
    const pregunta = [
      c.post_texto ? `Publicación: "${String(c.post_texto).slice(0, 600)}"` : 'Publicación: (sin texto)',
      `Comentario de ${quien(c)}: "${String(c.texto).slice(0, 1000)}"`,
    ].join('\n');
    try {
      const r = await chat({
        workspaceId: c.workspace_id,
        uso: 'bot_comentario',
        canal: c.plataforma,
        mensajes: [
          { role: 'system', content: sistema },
          { role: 'user', content: pregunta },
        ],
        json: true,
        maxTokens: 300,
        simular: _pruebasComentarios.simulador ?? simulador,
      });
      decision = leerDecision(r.content);
    } catch (err) {
      // El cupo de IA del plan (como el resto del agente): sin cupo, queda para el equipo como siempre
      if (err.code === 'IA_SIN_CUPO' || err.code === 'IA_CUPO_DESCONOCIDO' || err.code === 'IA_TOPE_GENERAL') return { hizo: null, motivo: 'sin_cupo' };
      throw err;
    }
  }

  // 2. Lo que no va en público, o una respuesta que no sirve
  let respuesta = recortarRespuesta(decision?.respuesta);
  let tipo = decision?.tipo ?? 'vacia';
  if (tipo === 'responder' && !respuesta) tipo = 'vacia';
  if (tipo === 'responder' && perfil.bot.sinPrecios && tienePrecio(respuesta)) {
    // Se le escapó un precio: no va en público
    tipo = 'privado';
    respuesta = '';
  }
  if (tipo === 'responder' && tieneDatosPrivados(respuesta, conocido)) {
    tipo = 'datos';
    respuesta = '';
  }

  if (tipo !== 'responder') {
    // Sugerir el mensaje directo: a una queja o a lo privado sí; a un insulto o al spam, nunca
    const privado = !['insulto', 'spam'].includes(tipo) && (tipo === 'privado' || tipo === 'queja' || !!decision?.privado);
    const invitacion = privado ? recortarRespuesta(tipo === 'privado' && respuesta && !tienePrecio(respuesta) && !tieneDatosPrivados(respuesta, conocido) ? respuesta : invitacionPorDefecto(perfil)) : null;
    // CV-218: si el negocio lo prendió, a lo privado (no a una queja) le escribe solo: la invitación en público y su mensaje por privado
    const puedePublicar = c.cuenta.proveedor === 'zernio' && !!c.cuenta.proveedor_cuenta_id && c.cuenta.estado !== 'desconectada';
    if (tipo === 'privado' && ajustes.privado.activo && modo === 'solo' && puedePublicar && !c.respuesta_privada_at) {
      const mensaje = completarMensaje(ajustes.privado.texto, { nombre: c.autor_nombre, usuario: c.autor_usuario, red, negocio: nombreEmpresa(w) });
      const tomado = await anotar(c, { agente_estado: 'publicado', agente_texto: invitacion, agente_motivo: 'Le escribió por privado.', agente_privado: true });
      if (!tomado) return { hizo: null, motivo: 'ya_atendido' };
      const enviado = await mandarPrivado(c, mensaje);
      if (enviado && invitacion) await publicarRespuesta(c, invitacion, { porAgente: true }).catch((err) => console.warn('[comentarios agente] invitación pública:', err.message));
      if (!enviado) await avisar({ workspaceId: c.workspace_id, tipo: 'comentario_agente', titulo: `No se pudo escribirle por privado a ${quien(c)}`, cuerpo: `${red} no lo aceptó. Respondelo vos desde Chats → Comentarios.`, link: link(c), etiqueta: 'comentarios' });
      avisarCambio(c.workspace_id, 'charlas');
      return { hizo: enviado ? 'privado' : 'para_persona', motivo: 'privado' };
    }
    const anotado = await anotar(c, { agente_estado: 'para_persona', agente_motivo: MOTIVOS[tipo] ?? MOTIVOS.vacia, agente_texto: invitacion, agente_privado: privado });
    if (!anotado) return { hizo: null, motivo: 'ya_atendido' };
    await avisar({
      workspaceId: c.workspace_id,
      tipo: 'comentario_agente',
      titulo: `Un comentario de ${quien(c)} necesita que lo veas vos`,
      cuerpo: `${MOTIVOS[tipo] ?? MOTIVOS.vacia} "${String(c.texto).slice(0, 100)}"`,
      link: link(c),
      etiqueta: 'comentarios',
    });
    avisarCambio(c.workspace_id, 'charlas');
    return { hizo: 'para_persona', motivo: tipo };
  }

  // 3. Pipo propone (o la cuenta no puede publicar: un ejemplo, o sin conexión con la red)
  const puedePublicar = c.cuenta.proveedor === 'zernio' && !!c.cuenta.proveedor_cuenta_id && c.cuenta.estado !== 'desconectada';
  if (modo === 'propone' || !puedePublicar) {
    const anotado = await anotar(c, { agente_estado: 'borrador', agente_texto: respuesta, agente_motivo: null, agente_privado: false });
    if (!anotado) return { hizo: null, motivo: 'ya_atendido' };
    await avisar({ workspaceId: c.workspace_id, tipo: 'comentario_agente', titulo: `Pipo propone una respuesta para ${quien(c)}`, cuerpo: respuesta.slice(0, 140), link: link(c), etiqueta: 'comentarios' });
    avisarCambio(c.workspace_id, 'charlas');
    return { hizo: 'borrador', motivo: modo === 'propone' ? 'propone' : 'no_puede_publicar' };
  }

  // 4. Responde solo: primero queda anotado (así nunca sale dos veces), después se publica
  const tomado = await anotar(c, { agente_estado: 'publicado', agente_texto: respuesta, agente_motivo: null, agente_privado: false });
  if (!tomado) return { hizo: null, motivo: 'ya_atendido' };
  try {
    await publicarRespuesta(c, respuesta, { porAgente: true });
  } catch (err) {
    // No salió: queda como borrador para que lo publique una persona
    console.warn('[comentarios agente] no se pudo publicar:', err.message);
    await supabase.from('comentarios').update({ agente_estado: 'borrador' }).eq('id', c.id).eq('agente_estado', 'publicado');
    await avisar({ workspaceId: c.workspace_id, tipo: 'comentario_agente', titulo: `No se pudo publicar la respuesta para ${quien(c)}`, cuerpo: `${red} no la aceptó. Quedó como borrador para que la publiques vos.`, link: link(c), etiqueta: 'comentarios' });
    avisarCambio(c.workspace_id, 'charlas');
    return { hizo: 'borrador', motivo: 'fallo_al_publicar' };
  }
  avisarCambio(c.workspace_id, 'charlas');
  return { hizo: 'publicado', motivo: 'solo' };
}

/**
 * CV-218: manda el mensaje privado del comentario y lo deja anotado (Meta deja
 * uno solo). Devuelve si salió.
 */
async function mandarPrivado(c, mensaje) {
  try {
    await respuestaPrivada({ postId: c.post_externo_id, commentId: c.externo_id, accountId: c.cuenta.proveedor_cuenta_id, texto: mensaje });
    await supabase.from('comentarios').update({ estado: 'respondido', respuesta_privada_at: new Date().toISOString() }).eq('id', c.id);
    return true;
  } catch (err) {
    console.warn('[comentarios agente] no salió el privado:', err.message);
    return false;
  }
}

/**
 * CV-218: un comentario con una palabra gatillo. Sale el mensaje privado del
 * gatillo y, si el negocio escribió una, la respuesta pública (después del
 * privado, como hace Meta). En una cuenta de ejemplo queda como borrador.
 */
async function atenderGatillo(c, g, { w, red }) {
  const datos = { nombre: c.autor_nombre, usuario: c.autor_usuario, red, negocio: nombreEmpresa(w) };
  const privado = completarMensaje(g.privado, datos);
  const publica = recortarRespuesta(completarMensaje(g.publica, datos));
  const motivo = `Palabra gatillo: "${g.palabra}".`;
  const puedePublicar = c.cuenta.proveedor === 'zernio' && !!c.cuenta.proveedor_cuenta_id && c.cuenta.estado !== 'desconectada';
  if (!puedePublicar || c.respuesta_privada_at) {
    const anotado = await anotar(c, { agente_estado: 'para_persona', agente_motivo: c.respuesta_privada_at ? `${motivo} Ya se le había escrito por privado.` : `${motivo} Esta cuenta no puede mandar el privado.`, agente_texto: privado, agente_privado: true });
    if (!anotado) return { hizo: null, motivo: 'ya_atendido' };
    avisarCambio(c.workspace_id, 'charlas');
    return { hizo: 'para_persona', motivo: 'gatillo' };
  }
  const tomado = await anotar(c, { agente_estado: 'publicado', agente_texto: publica || privado, agente_motivo: motivo, agente_privado: true });
  if (!tomado) return { hizo: null, motivo: 'ya_atendido' };
  const enviado = await mandarPrivado(c, privado);
  if (enviado && publica) await publicarRespuesta(c, publica, { porAgente: true }).catch((err) => console.warn('[comentarios agente] respuesta del gatillo:', err.message));
  if (!enviado) {
    await supabase.from('comentarios').update({ agente_estado: 'para_persona' }).eq('id', c.id).eq('agente_estado', 'publicado');
    await avisar({ workspaceId: c.workspace_id, tipo: 'comentario_agente', titulo: `No se pudo escribirle por privado a ${quien(c)}`, cuerpo: `Comentó "${g.palabra}" y ${red} no aceptó el mensaje. Respondelo vos desde Chats → Comentarios.`, link: link(c), etiqueta: 'comentarios' });
  }
  avisarCambio(c.workspace_id, 'charlas');
  return { hizo: enviado ? 'gatillo' : 'para_persona', motivo: 'gatillo' };
}

/**
 * CV-218: "Probar un comentario" del Laboratorio: qué haría con este
 * comentario (la palabra gatillo, o lo que contesta el agente), sin publicar
 * ni mandar nada. Gasta IA solo si no hay gatillo.
 */
export async function probarComentario({ w, perfil, texto, red = 'Instagram' }) {
  const ajustes = configComentarios(w);
  const datos = { nombre: 'Sofía', usuario: 'sofi', red, negocio: nombreEmpresa(w) };
  const g = gatilloDe(texto, ajustes.gatillos);
  if (g) return { tipo: 'gatillo', palabra: g.palabra, publica: recortarRespuesta(completarMensaje(g.publica, datos)) || null, privado: completarMensaje(g.privado, datos) };
  let decision = clasificarSinIA(texto);
  if (!decision) {
    const { data: cfg } = await supabase.from('ai_settings').select('whatsapp_system_prompt').eq('workspace_id', w.id).eq('module_key', 'sales').maybeSingle();
    const sistema = await sistemaParaComentario({ w, perfil, prompt: cfg?.whatsapp_system_prompt || '', red });
    const r = await chat({
      workspaceId: w.id,
      uso: 'bot_comentario',
      canal: 'instagram',
      mensajes: [
        { role: 'system', content: sistema },
        { role: 'user', content: `Publicación: (sin texto)\nComentario de @sofi: "${String(texto).slice(0, 1000)}"` },
      ],
      json: true,
      maxTokens: 300,
      simular: _pruebasComentarios.simulador ?? simulador,
    });
    decision = leerDecision(r.content);
  }
  const tipo = decision?.tipo ?? 'vacia';
  let publica = recortarRespuesta(decision?.respuesta);
  if (tipo === 'responder' && perfil.bot.sinPrecios && tienePrecio(publica)) return { tipo: 'privado', publica: invitacionPorDefecto(perfil), privado: ajustes.privado.activo ? completarMensaje(ajustes.privado.texto, datos) : null };
  if (tipo === 'responder') return { tipo, publica, privado: null };
  if (tipo === 'privado') {
    if (!publica || tienePrecio(publica)) publica = invitacionPorDefecto(perfil);
    return { tipo, publica, privado: ajustes.privado.activo ? completarMensaje(ajustes.privado.texto, datos) : null };
  }
  return { tipo, publica: null, privado: null, motivo: MOTIVOS[tipo] ?? MOTIVOS.vacia };
}

/** La invitación al mensaje directo cuando el agente no escribió una. */
export function invitacionPorDefecto(perfil) {
  return perfil?.bot?.sinPrecios ? '¡Hola! Te escribimos por mensaje directo así lo vemos bien.' : '¡Hola! Te escribimos por mensaje directo así te ayudamos mejor.';
}

/**
 * Publica una respuesta en el comentario (la usan el agente y el botón
 * "Publicar" del borrador) y la deja anotada: nuestra respuesta debajo y el
 * comentario respondido. memberId: quién la publicó (null si fue el agente).
 */
export async function publicarRespuesta(c, texto, { porAgente = false, memberId = null } = {}) {
  const r = await responderComentario({ postId: c.post_externo_id, commentId: c.externo_id, accountId: c.cuenta.proveedor_cuenta_id, texto });
  const ahora = new Date().toISOString();
  // Queda anotada ya (el aviso de Zernio con nuestra respuesta llega después y no se duplica)
  await supabase.from('comentarios').upsert(
    {
      workspace_id: c.workspace_id,
      cuenta_id: c.cuenta_id,
      plataforma: c.plataforma,
      externo_id: r?.commentId || `propio:${c.id}:${Date.now()}`,
      post_externo_id: c.post_externo_id,
      padre_externo_id: c.externo_id,
      propio: true,
      por_agente: porAgente,
      texto,
      estado: 'respondido',
      respondido_por: memberId,
      escrito_at: ahora,
    },
    { onConflict: 'workspace_id,plataforma,externo_id', ignoreDuplicates: true },
  );
  await supabase.from('comentarios').update({ estado: 'respondido', respondido_por: memberId }).eq('id', c.id);
  return r;
}

// La cola de trabajos (una vez por comentario; si la IA falla, se reintenta)
registrarManejador(TIPO_TRABAJO, async (t) => {
  await atenderComentario(t.datos?.comentario_id);
});
