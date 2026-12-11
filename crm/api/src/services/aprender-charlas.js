// Laboratorio de Pipo (05/10, pedido de Maxi): dos formas nuevas de armar las
// instrucciones del agente, y sugerencias que nunca se aplican solas.
//  - Entrevista: Pipo le pregunta al dueño de a una cosa y arma las instrucciones.
//  - Aprender de charlas reales: lee lo que respondió el equipo (no el agente)
//    y propone cosas para sumar. Quedan en config.bot.aprendizaje hasta que el
//    dueño las agrega o las descarta.
//  - Una vez por semana, si hubo charlas nuevas, las busca solo y Hoy avisa.
import { MARCA } from '../config.js';
import { idioma } from '../lib/pais.js';
import { diaLocal } from '../lib/hora.js';
import { randomUUID } from 'node:crypto';
import { supabase } from '../db.js';
import { guardarConfig } from './config-empresa.js';
import { chat } from './ia.js';
import { encolar, registrarManejador } from './trabajos.js';

const NOMBRE_RUBRO = { ventas: 'ventas y servicios', inmobiliaria: 'inmobiliaria', turnos: 'turnos (servicios con reserva)', soporte: 'atención al cliente' };
const MAX_PREGUNTAS = 10;
const MAX_SUGERENCIAS = 12;

/** Lee un JSON que el modelo puede devolver con texto alrededor. */
export function leerJson(texto) {
  const t = String(texto ?? '');
  try {
    return JSON.parse(t);
  } catch {
    const m = t.match(/\{[\s\S]*\}/);
    if (!m) return null;
    try {
      return JSON.parse(m[0]);
    } catch {
      return null;
    }
  }
}

// ─── Entrevista con Pipo ───────────────────────────────────────────────────

function sistemaEntrevista({ nombre, rubro, ciudad, preguntas }) {
  return `Sos Pipo, el asistente de ${MARCA.nombre}. Estás entrevistando al dueño de "${nombre}" (rubro: ${rubro}${ciudad ? `, ${ciudad}` : ''}) para escribir las instrucciones de su agente de WhatsApp, el que responde solo a sus clientes.

Cómo entrevistás:
- Una sola pregunta por mensaje, corta y en ${idioma()}. Si ayuda, sumá un ejemplo de su rubro entre paréntesis.
- Temas, en este orden, salteando lo que ya respondió: 1) qué vende o hace, para quién, en qué zona y en qué horarios atiende; 2) qué le preguntan siempre y qué responde; 3) precios: si el agente los puede dar y cuáles, o si los ve una persona; 4) cómo le habla a sus clientes: de vos, de tú o de usted, y si cercano o formal, con o sin emojis; 5) cuándo pasar la charla a una persona y a quién; 6) cómo sigue la venta (reunión, turno, visita, pasar un link); 7) algo que el agente nunca tiene que hacer o decir.
- Si una respuesta es vaga, repreguntá una vez con un ejemplo concreto. No repitas preguntas.
- Ya hiciste ${preguntas} ${preguntas === 1 ? 'pregunta' : 'preguntas'}. Con ${MAX_PREGUNTAS} como máximo, o antes si ya tenés lo necesario o el dueño dice "listo", escribí las instrucciones.

Las instrucciones (cuando termines):
- Le hablan al agente en segunda persona ("Sos quien atiende el WhatsApp de …"). Sin markdown: renglones con guiones simples.
- Partes: un párrafo de quién es y qué hace el negocio; "Qué hacemos:" (lo que vende); "Cómo conversás:" (tono, una pregunta por mensaje, natural y breve); "Para entender qué necesita:" (las preguntas que hace); "Casos:" (las preguntas frecuentes con su respuesta, precios, qué no hacer); "Cómo sigue:" (reunión, turno, visita o link, y cuándo pasar a una persona).
- Usá solo lo que dijo el dueño: no inventes precios, horarios, direcciones ni servicios.

Respondé siempre un JSON y nada más: {"listo": false, "pregunta": "…"} o {"listo": true, "instrucciones": "…", "resumen": "una línea con lo que armaste", "opciones": {"da_precios": true o false (null si no lo dijo), "responsable": "a quién pasar la charla" o null, "trato": "vos", "tu" o "usted" (null si no lo dijo)}}.`;
}

/**
 * Un paso de la entrevista. `charla`: [{ rol: 'pipo' | 'dueno', texto }].
 * Devuelve { ok, listo, pregunta } o { ok, listo: true, instrucciones, resumen }.
 */
/** CV-120 (10/10): lo que antes salía de "Preguntas" (si da precios, a quién deriva y el trato), sacado de la entrevista. */
export function opcionesDeEntrevista(o) {
  const x = o && typeof o === 'object' ? o : {};
  const responsable = typeof x.responsable === 'string' && x.responsable.trim() ? x.responsable.trim().slice(0, 80) : null;
  return {
    da_precios: typeof x.da_precios === 'boolean' ? x.da_precios : null,
    responsable,
    trato: ['vos', 'tu', 'usted'].includes(x.trato) ? x.trato : null,
  };
}

export async function pasoEntrevista({ w, perfil, charla }) {
  const preguntas = charla.filter((m) => m.rol === 'pipo').length;
  const respuestas = charla.filter((m) => m.rol === 'dueno').length;
  const terminar = respuestas >= MAX_PREGUNTAS || /^\s*(listo|ya está|eso es todo|nada más)\W*$/i.test(charla[charla.length - 1]?.texto ?? '');
  const sistema = sistemaEntrevista({ nombre: w.commercial_name || w.name, rubro: NOMBRE_RUBRO[perfil.principal] ?? perfil.principal, ciudad: w.config?.negocio?.ciudad ?? null, preguntas });
  const mensajes = [
    { role: 'system', content: sistema },
    ...charla.map((m) => ({ role: m.rol === 'pipo' ? 'assistant' : 'user', content: m.texto.slice(0, 1500) })),
    ...(terminar ? [{ role: 'user', content: 'Con esto alcanza: escribí las instrucciones ahora.' }] : []),
  ];
  const msg = await chat({
    workspaceId: w.id,
    uso: 'pipo_entrevista_bot',
    canal: null,
    json: true,
    maxTokens: terminar ? 1600 : 1200,
    mensajes,
    simular: () => ({
      role: 'assistant',
      content: JSON.stringify(
        respuestas >= 2 || terminar
          ? { listo: true, opciones: { da_precios: null, responsable: null, trato: null }, instrucciones: `Sos quien atiende el WhatsApp de ${w.commercial_name || w.name}.\n\nQué hacemos:\n- ${charla.find((m) => m.rol === 'dueno')?.texto ?? 'Lo que vende el negocio'}\n\nCómo conversás:\n- Natural y breve, una pregunta por mensaje.`, resumen: 'Instrucciones armadas con tus respuestas.' }
          : { listo: false, pregunta: respuestas ? '¿Qué es lo que más te preguntan tus clientes y qué les respondés?' : '¿A qué se dedica tu negocio y a quién le vendés?' },
      ),
    }),
  });
  const r = leerJson(msg.content);
  if (r?.listo && typeof r.instrucciones === 'string' && r.instrucciones.trim()) {
    return { ok: true, listo: true, instrucciones: r.instrucciones.trim().slice(0, 8000), resumen: typeof r.resumen === 'string' ? r.resumen.slice(0, 300) : null, opciones: opcionesDeEntrevista(r.opciones) };
  }
  if (typeof r?.pregunta === 'string' && r.pregunta.trim()) return { ok: true, listo: false, pregunta: r.pregunta.trim().slice(0, 600) };
  return { ok: false, status: 502, error: 'Pipo no pudo seguir la entrevista. Probá de nuevo.' };
}

// ─── Aprender de charlas reales ────────────────────────────────────────────

/** Las respuestas del equipo (personas, no el agente ni avisos automáticos) con lo que dijo el cliente antes. */
export async function charlasDelEquipo(ws, { desde, maxCharlas = 25, maxCaracteres = 14_000 } = {}) {
  const { data: delEquipo } = await supabase
    .from('mensajes')
    .select('conversacion_id')
    .eq('workspace_id', ws)
    .eq('direction', 'outbound')
    .or('sent_by.like.miembro:%,sent_by.eq.app')
    .neq('type', 'template')
    .is('deleted_at', null)
    .gte('created_at', desde.toISOString())
    .order('created_at', { ascending: false })
    .limit(400);
  const charlas = [...new Set((delEquipo ?? []).map((m) => m.conversacion_id).filter(Boolean))].slice(0, maxCharlas);
  if (!charlas.length) return { texto: '', respuestas: 0 };
  const { data: mensajes } = await supabase
    .from('mensajes')
    .select('conversacion_id, direction, sent_by, type, body, transcripcion, created_at')
    .eq('workspace_id', ws)
    .in('conversacion_id', charlas)
    .is('deleted_at', null)
    .gte('created_at', desde.toISOString())
    .order('created_at', { ascending: true })
    .limit(1500);
  const porCharla = new Map();
  let respuestas = 0;
  for (const m of mensajes ?? []) {
    const texto = String(m.body || m.transcripcion || '').replace(/\s+/g, ' ').trim().slice(0, 400);
    if (!texto) continue;
    const quien = m.direction === 'inbound' ? 'Cliente' : m.sent_by === 'bot' ? 'Agente' : /^miembro:|^app$/.test(m.sent_by ?? '') && m.type !== 'template' ? 'Equipo' : null;
    if (!quien) continue;
    if (quien === 'Equipo') respuestas++;
    const l = porCharla.get(m.conversacion_id) ?? [];
    l.push(`${quien}: ${texto}`);
    porCharla.set(m.conversacion_id, l);
  }
  let texto = '';
  let n = 0;
  for (const lineas of porCharla.values()) {
    if (!lineas.some((x) => x.startsWith('Equipo:'))) continue;
    const bloque = `--- Charla ${++n}\n${lineas.slice(-24).join('\n')}\n`;
    if (texto.length + bloque.length > maxCaracteres) break;
    texto += bloque;
  }
  return { texto, respuestas };
}

function sistemaAprender({ nombre, instrucciones, sinPrecios }) {
  return `Sos Pipo, el asistente de ${MARCA.nombre}. Leés charlas reales de WhatsApp entre "${nombre}" y sus clientes. "Equipo" es una persona del negocio; "Agente" es el agente automático.

Proponé hasta 6 cosas concretas para sumar a las instrucciones del agente, sacadas de cómo responde el EQUIPO: datos del negocio que dijo (horarios, formas de pago, envíos, zonas, plazos, condiciones), respuestas a preguntas que se repiten, y su forma de hablar.
- No repitas lo que ya dicen las instrucciones actuales.${sinPrecios ? '\n- El agente no da precios: no propongas precios ni montos.' : ''}
- Nunca incluyas datos personales de clientes (nombres, teléfonos, direcciones, mails).
- Cada sugerencia es una línea lista para pegar en las instrucciones, dirigida al agente (por ejemplo: "Si preguntan por envíos, decí que enviamos a todo Tandil en el día").
- Si no hay nada nuevo que valga la pena, devolvé la lista vacía.

Instrucciones actuales del agente:
"""
${String(instrucciones || '(sin instrucciones propias)').slice(0, 6000)}
"""

Respondé solo un JSON: {"sugerencias": [{"texto": "…", "ejemplo": "frase corta de la charla que lo muestra (sin datos personales)"}]}.`;
}

/**
 * Busca qué aprender de las últimas charlas y lo guarda en config.bot.aprendizaje
 * (las nuevas se suman a las que esperan revisión). Devuelve las pendientes.
 */
export async function aprenderDeCharlas(ws, { dias = 30 } = {}) {
  const [{ data: w }, { data: ia }] = await Promise.all([
    supabase.from('workspaces').select('id, name, commercial_name, config, ai_features_enabled').eq('id', ws).maybeSingle(),
    supabase.from('ai_settings').select('whatsapp_system_prompt').eq('workspace_id', ws).maybeSingle(),
  ]);
  if (!w) return { ok: false, status: 404, error: 'No encontramos la empresa.' };
  if (w.ai_features_enabled === false) return { ok: false, status: 409, error: 'La IA está apagada en esta empresa.' };
  const anterior = w.config?.bot?.aprendizaje ?? {};
  const desde = new Date(Date.now() - dias * 86_400_000);
  const { texto, respuestas } = await charlasDelEquipo(ws, { desde });
  const ahora = new Date().toISOString();
  let nuevas = [];
  if (texto) {
    const msg = await chat({
      workspaceId: ws,
      uso: 'pipo_aprender_charlas',
      canal: null,
      json: true,
      maxTokens: 900,
      mensajes: [
        { role: 'system', content: sistemaAprender({ nombre: w.commercial_name || w.name, instrucciones: ia?.whatsapp_system_prompt, sinPrecios: !!w.config?.bot?.sin_precios }) },
        { role: 'user', content: texto },
      ],
      simular: () => ({ role: 'assistant', content: JSON.stringify({ sugerencias: [{ texto: 'Si preguntan por los horarios, decí que atendemos de lunes a viernes de 9 a 18.', ejemplo: 'Atendemos de lunes a viernes de 9 a 18' }] }) }),
    });
    const r = leerJson(msg.content);
    const ya = new Set((anterior.sugerencias ?? []).map((s) => s.texto.toLowerCase()));
    nuevas = (Array.isArray(r?.sugerencias) ? r.sugerencias : [])
      .filter((s) => typeof s?.texto === 'string' && s.texto.trim() && !ya.has(s.texto.trim().toLowerCase()))
      .slice(0, 6)
      .map((s) => ({ id: randomUUID(), texto: s.texto.trim().slice(0, 400), ejemplo: typeof s.ejemplo === 'string' ? s.ejemplo.trim().slice(0, 200) : null, estado: 'nueva', cuando: ahora }));
  }
  // Las revisadas viejas se van; las pendientes quedan (hasta 12)
  const sugerencias = [...(anterior.sugerencias ?? []).filter((s) => s.estado === 'nueva'), ...nuevas].slice(-MAX_SUGERENCIAS);
  const aprendizaje = { cuando: ahora, respuestas_leidas: respuestas, sugerencias };
  await guardarAprendizaje(ws, w.config, aprendizaje);
  return { ok: true, nuevas: nuevas.length, respuestas_leidas: respuestas, aprendizaje };
}

async function guardarAprendizaje(ws, configAntes, aprendizaje) {
  const config = { ...(configAntes ?? {}), bot: { ...(configAntes?.bot ?? {}), aprendizaje } };
  const { error } = await guardarConfig(ws, configAntes, config);
  if (error) throw new Error(error.message);
}

/** El dueño agregó o descartó una sugerencia. */
export async function marcarSugerencia(ws, id, estado) {
  const { data: w } = await supabase.from('workspaces').select('config').eq('id', ws).maybeSingle();
  const a = w?.config?.bot?.aprendizaje;
  if (!a?.sugerencias?.some((s) => s.id === id)) return null;
  const aprendizaje = { ...a, sugerencias: a.sugerencias.map((s) => (s.id === id ? { ...s, estado } : s)) };
  await guardarAprendizaje(ws, w.config, aprendizaje);
  return aprendizaje;
}

/** Cuántas sugerencias esperan revisión (para Hoy). */
export const sugerenciasNuevas = (config) => (config?.bot?.aprendizaje?.sugerencias ?? []).filter((s) => s.estado === 'nueva').length;

// ─── Una vez por semana, solo ──────────────────────────────────────────────

const SEMANA = 7 * 86_400_000;
const hoyTexto = () => diaLocal();

registrarManejador('aprender_charlas', async (t) => {
  await aprenderDeCharlas(t.workspace_id);
});

/**
 * Encola el aprendizaje de las empresas con IA que hace una semana no aprenden y tienen respuestas nuevas del equipo.
 * Menos consultas (0070): las respuestas de todas las empresas se cuentan juntas
 * (antes, una consulta por empresa cada 6 horas, aunque no hubiera nada).
 */
export async function revisarAprendizajes() {
  const { data: empresas } = await supabase.from('workspaces').select('id, config, ai_features_enabled, suspendida_at').neq('ai_features_enabled', false).is('suspendida_at', null).limit(2000);
  const candidatas = [];
  for (const w of empresas ?? []) {
    const cuando = Date.parse(w.config?.bot?.aprendizaje?.cuando ?? '') || 0;
    if (Date.now() - cuando < SEMANA) continue;
    candidatas.push({ id: w.id, desde: new Date(Math.max(cuando, Date.now() - 30 * 86_400_000)).toISOString() });
  }
  if (!candidatas.length) return;
  const { data: cuentas, error } = await supabase.rpc('respuestas_del_equipo', { p_ids: candidatas.map((c) => c.id), p_desdes: candidatas.map((c) => c.desde) });
  if (error) throw new Error(`No se pudieron contar las respuestas: ${error.message}`);
  for (const { workspace_id: ws, cantidad } of cuentas ?? []) {
    if (Number(cantidad) < 5) continue;
    await encolar({ tipo: 'aprender_charlas', clave: `aprender:${ws}:${hoyTexto()}`, workspaceId: ws, maxIntentos: 2 });
  }
}

/** Al arrancar la API: revisa cada 6 horas. */
export function empezarAprendizaje(cadaMs = 6 * 3_600_000) {
  const pasada = () => revisarAprendizajes().catch((e) => console.error('[aprender]', e.message));
  setTimeout(pasada, 60_000).unref?.();
  return setInterval(pasada, cadaMs);
}
