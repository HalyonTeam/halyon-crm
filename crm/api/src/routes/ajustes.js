// Configuración del agente de WhatsApp y de la IA de la empresa (solo dueños y
// administradores): prompt editable, prender o apagar, límite antes de pasar
// a una persona, consumo del mes y una prueba sin mandar nada.
import { cuentasDe } from '../canales/index.js';
import { admite, nombreCanal } from '../canales/catalogo.js';
import { requireRole, wsId } from '../auth.js';
import { supabase } from '../db.js';
import { json, readBody, supaErr } from '../lib/http.js';
import { dentroDelLimite } from '../lib/limite.js';
import { limitePersonaIA } from '../ia/proteccion.js';
import { validar, z } from '../lib/validar.js';
import { randomUUID } from 'node:crypto';
import { empresaConPerfil, ensayarBot, promptDesdeAsistente, promptPorDefecto, saludoYCierre } from '../services/bot.js';
import { casosPara, correrLaboratorio, ETIQUETAS, resumenDePipo, ultimoLaboratorio } from '../services/laboratorio.js';
import { cuentaWhatsapp } from '../services/canales.js';
import { consumoIA, inicioDelMes } from '../services/ia.js';
import { guardarConfig } from '../services/config-empresa.js';
import { aprenderDeCharlas, marcarSugerencia, pasoEntrevista } from '../services/aprender-charlas.js';
import { configComentarios, MAX_GATILLOS, MAX_INSTRUCCIONES, MAX_PRIVADO, MAX_RESPUESTA, MODOS_COMENTARIOS, probarComentario } from '../services/comentarios-agente.js';
import { botEfectivo, herramientasDisponibles, HERRAMIENTAS, horarioDelNegocio, nombreTarea, normalizarBotNumero, TAREAS, tareasDisponibles } from '../services/bot-numero.js';
import { TRATOS } from '../services/plantillas.js';

async function configuracion(ws) {
  let { data: cfg } = await supabase.from('ai_settings').select('*').eq('workspace_id', ws).eq('module_key', 'sales').maybeSingle();
  if (!cfg) {
    const { data } = await supabase.from('ai_settings').insert({ workspace_id: ws, module_key: 'sales', whatsapp_system_prompt: '', internal_system_prompt: '' }).select().single();
    cfg = data;
  }
  return cfg;
}

export const handleVerBot = async (_req, res, _params, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const ws = wsId(user);
  const [cfg, cuenta, { w, perfil }, whatsapps, { data: equipo }] = await Promise.all([
    configuracion(ws),
    cuentaWhatsapp(ws),
    empresaConPerfil(ws),
    // El agente atiende WhatsApp, Instagram y Facebook (mensajes directos, 05/10)
    cuentasDe(ws).then((cs) => cs.filter((c) => admite(c.canal, 'bot'))),
    supabase.from('team_members').select('id, name, email').eq('workspace_id', ws).eq('status', 'activo').order('name'),
  ]);
  // El mismo mes que el cupo (hora de Argentina): antes, las últimas 3 horas del mes daban vacío
  // Maxi (06/10): sin el cupo en dólares (la empresa ve solo el medidor); el consumo da los pedidos del mes
  const usos = await consumoIA(ws, inicioDelMes()).catch(() => null);
  json(res, 200, {
    ok: true,
    ia_prendida: !!w?.ai_features_enabled,
    whatsapp: { conectado: !!cuenta, cuenta },
    bot_prendido: !!(cuenta && cfg?.auto_reply_per_waba?.[cuenta] === true),
    // Bot por cuenta (1.6): cada WhatsApp con su interruptor
    bot_por_cuenta: whatsapps.map((c) => {
      // Bloque 16 bis: lo propio del número (vacío = igual que la general) y lo que usa de verdad
      const efectivo = botEfectivo(perfil, c.bot);
      return {
        id: c.id,
        nombre: c.nombre,
        canal: c.canal,
        detalle: c.canal === 'whatsapp' ? (c.datos?.numero ?? null) : nombreCanal(c.canal),
        conectada: c.estado === 'conectada',
        prendido: cfg?.auto_reply_per_waba?.[c.clave] === true,
        bot: normalizarBotNumero(c.bot),
        tareas: efectivo.tareas,
        tareas_texto: efectivo.tareas.map((t) => nombreTarea(perfil, t)).join(' y '),
      };
    }),
    // Tanda 16: "Respuestas a comentarios" de cada Instagram y Facebook (apagado, propone o solo)
    comentarios_por_cuenta: whatsapps
      .filter((c) => admite(c.canal, 'comentarios'))
      .map((c) => ({ id: c.id, nombre: c.nombre, canal: c.canal, conectada: c.estado === 'conectada', modo: MODOS_COMENTARIOS.includes(c.comentarios_agente) ? c.comentarios_agente : 'apagado' })),
    // Lo que se puede elegir para cada número (Bloque 16 bis)
    tareas_disponibles: tareasDisponibles(perfil).map((id) => ({ id, nombre: nombreTarea(perfil, id) })),
    herramientas_disponibles: herramientasDisponibles(perfil),
    equipo: (equipo ?? []).map((m) => ({ id: m.id, nombre: m.name || m.email })),
    hay_horario_negocio: !!horarioDelNegocio(w),
    prompt: cfg?.whatsapp_system_prompt?.trim() || '',
    prompt_por_defecto: promptPorDefecto(perfil, w),
    // CV-121 (10/10, Maxi): las reglas fijas no se le muestran al cliente (siguen valiendo igual)
    // Lo que se elige en el asistente (P25): van a las reglas fijas
    opciones: {
      rubro: perfil.principal,
      sin_precios: !!perfil.bot.sinPrecios,
      responsable: perfil.bot.responsable ?? null,
      trato: perfil.bot.trato,
      // Si lo eligió o es el de su país
      trato_elegido: TRATOS.includes(w?.config?.bot?.trato),
      asistente: w?.config?.bot?.asistente ?? null,
      // Saludo y cierre propios (D2); vacío = los cálidos por defecto
      saludo: perfil.bot.saludo ?? null,
      cierre: perfil.bot.cierre ?? null,
      // PR-4: guardar solo lo confiable de las charlas sin preguntar
      autoguardar_confiable: !!w?.config?.bot?.autoguardar_confiable,
      // Bloque 17: cuándo responde y a quién deriva, para toda la empresa (los números lo heredan)
      horario: normalizarBotNumero({ horario: w?.config?.bot?.horario }).horario ?? { modo: 'siempre' },
      derivar_a: normalizarBotNumero({ derivar_a: w?.config?.bot?.derivar_a }).derivar_a ?? {},
    },
    saludo_y_cierre: saludoYCierre(perfil, w),
    // Correcciones del dueño (D3), las que el agente respeta de ahí en más
    correcciones: w?.config?.bot?.correcciones ?? [],
    // Laboratorio del agente (PR-8): cuántos casos hay y el último resultado, en resumen
    laboratorio: resumenLab(w?.config?.bot?.laboratorio, casosPara(perfil.principal, perfil.tipoNegocio).length),
    limite: { mensajes: cfg?.whatsapp_cooldown_messages ?? 12, ventana_min: cfg?.whatsapp_cooldown_window_min ?? 60 },
    consumo_mes: {
      pedidos: usos?.pedidos ?? null,
      pedidos_bot: usos?.porUso.bot_whatsapp?.pedidos ?? 0,
      // Maxi (06/10): sin dólares para la empresa (solo el medidor de uso)
      usd: null,
      tope_usd: null,
    },
  });
};

function resumenLab(lab, casos) {
  return { casos, ultimo: lab ? { cuando: lab.cuando, resumen: lab.resumen, con_prompt_sin_guardar: !!lab.con_prompt_sin_guardar, numero: lab.numero ?? null } : null };
}

const esquemaBot = z
  .object({
    prompt: z.string().max(12000).optional(),
    saludo: z.string().trim().max(300).nullish(),
    cierre: z.string().trim().max(300).nullish(),
    autoguardar_confiable: z.boolean().optional(),
    // Bloque 17: cuándo responde y a quién deriva, para toda la empresa
    horario: z.object({ modo: z.enum(['siempre', 'dentro', 'fuera', 'propio']), dias: z.array(z.number().int().min(0).max(6)).max(7).optional(), desde: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(), hasta: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional() }).nullish(),
    derivar_a: z.partialRecord(z.enum(TAREAS), z.string().uuid().nullable()).nullish(),
    ia_prendida: z.boolean().optional(),
    bot_prendido: z.boolean().optional(),
    // { <id de la cuenta>: true | false } — el agente de cada WhatsApp
    bot_cuentas: z.record(z.string().uuid(), z.boolean()).optional(),
    // Tanda 16: { <id de la cuenta>: 'apagado' | 'propone' | 'solo' } — respuestas a comentarios de cada Instagram y Facebook
    comentarios_cuentas: z.record(z.string().uuid(), z.enum(MODOS_COMENTARIOS)).optional(),
    limite_mensajes: z.number().int().min(1).max(100).optional(),
    limite_ventana_min: z.number().int().min(5).max(24 * 60).optional(),
    sin_precios: z.boolean().optional(),
    responsable: z.string().trim().max(80).nullish(),
    trato: z.enum(TRATOS).nullish(),
    // Respuestas del asistente, para volver a abrirlo con lo que ya se contestó
    asistente: z
      .record(z.string().max(40), z.union([z.string().max(1500), z.boolean()]))
      .refine((d) => Object.keys(d).length <= 20, { message: 'Demasiadas respuestas' })
      .nullish(),
  })
  .refine((d) => Object.keys(d).length > 0, { message: 'Nada para cambiar', path: ['prompt'] })
  .refine((d) => !d.horario || d.horario.modo !== 'propio' || ((d.horario.dias?.length ?? 0) > 0 && (d.horario.desde ?? '') < (d.horario.hasta ?? '')), { message: 'Elegí al menos un día y un horario que termine después de empezar', path: ['horario'] });

export const handleGuardarBot = async (req, res, _params, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const datos = validar(res, esquemaBot, await readBody(req));
  if (!datos) return;
  const ws = wsId(user);
  const cfg = await configuracion(ws);
  const cambio = {};
  if (datos.prompt !== undefined) cambio.whatsapp_system_prompt = datos.prompt.trim();
  if (datos.limite_mensajes !== undefined) cambio.whatsapp_cooldown_messages = datos.limite_mensajes;
  if (datos.limite_ventana_min !== undefined) cambio.whatsapp_cooldown_window_min = datos.limite_ventana_min;
  if (datos.bot_prendido !== undefined) {
    const cuenta = await cuentaWhatsapp(ws);
    if (!cuenta && datos.bot_prendido) return json(res, 409, { ok: false, error: 'Primero conectá el WhatsApp de la empresa.' });
    if (cuenta) cambio.auto_reply_per_waba = { ...(cfg.auto_reply_per_waba ?? {}), [cuenta]: datos.bot_prendido };
  }
  if (datos.bot_cuentas) {
    const suyas = new Map((await cuentasDe(ws)).filter((c) => admite(c.canal, 'bot')).map((c) => [c.id, c]));
    const porClave = { ...(cambio.auto_reply_per_waba ?? cfg.auto_reply_per_waba ?? {}) };
    for (const [id, prendido] of Object.entries(datos.bot_cuentas)) {
      const c = suyas.get(id);
      if (!c) return json(res, 404, { ok: false, error: 'Esa cuenta no es de la empresa' });
      if (prendido && c.estado !== 'conectada') return json(res, 409, { ok: false, error: `${c.nombre} no está conectado: conectalo antes de prender el agente.` });
      porClave[c.clave] = prendido;
    }
    cambio.auto_reply_per_waba = porClave;
  }
  if (datos.comentarios_cuentas) {
    const suyas = new Map((await cuentasDe(ws)).filter((c) => admite(c.canal, 'comentarios')).map((c) => [c.id, c]));
    for (const [id, modo] of Object.entries(datos.comentarios_cuentas)) {
      const c = suyas.get(id);
      if (!c) return json(res, 404, { ok: false, error: 'Esa cuenta no es de la empresa o no tiene comentarios' });
      if (modo !== 'apagado' && c.estado !== 'conectada') return json(res, 409, { ok: false, error: `${c.nombre} no está conectada: conectala antes de prender las respuestas a comentarios.` });
    }
    for (const [id, modo] of Object.entries(datos.comentarios_cuentas)) {
      const { error } = await supabase.from('cuentas_canal').update({ comentarios_agente: modo }).eq('id', id).eq('workspace_id', ws);
      if (error) return supaErr(res, error);
    }
  }
  if (Object.keys(cambio).length) {
    const { error } = await supabase.from('ai_settings').update(cambio).eq('workspace_id', ws).eq('module_key', 'sales');
    if (error) return supaErr(res, error);
  }
  if (datos.ia_prendida !== undefined) {
    const { error } = await supabase.from('workspaces').update({ ai_features_enabled: datos.ia_prendida }).eq('id', ws);
    if (error) return supaErr(res, error);
  }
  // "Derivar a…" general: solo gente activa de la empresa
  if (datos.derivar_a) {
    const ids = Object.values(datos.derivar_a).filter(Boolean);
    if (ids.length) {
      const { data: gente } = await supabase.from('team_members').select('id').eq('workspace_id', ws).eq('status', 'activo').in('id', ids);
      if ((gente ?? []).length !== new Set(ids).size) return json(res, 400, { ok: false, error: 'Esa persona no es del equipo' });
    }
  }
  if (datos.sin_precios !== undefined || datos.responsable !== undefined || datos.trato !== undefined || datos.asistente !== undefined || datos.saludo !== undefined || datos.cierre !== undefined || datos.autoguardar_confiable !== undefined || datos.horario !== undefined || datos.derivar_a !== undefined) {
    const { data: w } = await supabase.from('workspaces').select('config').eq('id', ws).maybeSingle();
    const bot = { ...(w?.config?.bot ?? {}) };
    if (datos.sin_precios !== undefined) bot.sin_precios = datos.sin_precios;
    if (datos.responsable !== undefined) bot.responsable = datos.responsable || null;
    if (datos.trato !== undefined) bot.trato = datos.trato || null;
    if (datos.asistente !== undefined) bot.asistente = datos.asistente;
    if (datos.saludo !== undefined) bot.saludo = datos.saludo || null;
    if (datos.cierre !== undefined) bot.cierre = datos.cierre || null;
    if (datos.autoguardar_confiable !== undefined) bot.autoguardar_confiable = datos.autoguardar_confiable;
    if (datos.horario !== undefined) {
      const h = normalizarBotNumero({ horario: datos.horario }).horario;
      if (h && h.modo !== 'siempre') bot.horario = h;
      else delete bot.horario;
    }
    if (datos.derivar_a !== undefined) {
      const d = normalizarBotNumero({ derivar_a: datos.derivar_a }).derivar_a;
      if (d) bot.derivar_a = d;
      else delete bot.derivar_a;
    }
    const { error } = await guardarConfig(ws, w?.config, { ...(w?.config ?? {}), bot });
    if (error) return supaErr(res, error);
  }
  return handleVerBot(req, res, _params, _url, user);
};

// ─── Bot de cada número (Bloque 16 bis) ─────────────────────────────────────

const HHMM = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const esquemaNumero = z
  .object({
    // null = volver a lo general (heredar)
    tareas: z.array(z.enum([...TAREAS, 'todo'])).min(1).max(4).nullish(),
    prompt: z.string().max(12000).nullish(),
    saludo: z.string().trim().max(300).nullish(),
    cierre: z.string().trim().max(300).nullish(),
    horario: z.object({ modo: z.enum(['siempre', 'dentro', 'fuera', 'propio']), dias: z.array(z.number().int().min(0).max(6)).max(7).optional(), desde: HHMM.optional(), hasta: HHMM.optional() }).nullish(),
    herramientas: z.array(z.enum(HERRAMIENTAS)).max(HERRAMIENTAS.length).nullish(),
    derivar_a: z.partialRecord(z.enum(TAREAS), z.string().uuid().nullable()).nullish(),
  })
  .refine((d) => Object.keys(d).length > 0, { message: 'Nada para cambiar', path: ['tareas'] })
  .refine((d) => !d.horario || d.horario.modo !== 'propio' || ((d.horario.dias?.length ?? 0) > 0 && (d.horario.desde ?? '') < (d.horario.hasta ?? '')), { message: 'Elegí al menos un día y un horario que termine después de empezar', path: ['horario'] });

/** PUT /api/ajustes/bot/numero/:id — el agente propio de un WhatsApp (lo que viene en null vuelve a lo general). */
export const handleGuardarBotNumero = async (req, res, { id }, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const d = validar(res, esquemaNumero, await readBody(req));
  if (!d) return;
  const ws = wsId(user);
  const { data: c, error } = await supabase.from('cuentas_canal').select('id, canal, bot').eq('id', id).eq('workspace_id', ws).neq('estado', 'desconectada').maybeSingle();
  if (error) return supaErr(res, error);
  if (!c || !admite(c.canal, 'bot')) return json(res, 404, { ok: false, error: 'Esa cuenta no es de la empresa' });
  // "Derivar a…": solo gente activa de la empresa
  if (d.derivar_a) {
    const ids = Object.values(d.derivar_a).filter(Boolean);
    if (ids.length) {
      const { data: gente } = await supabase.from('team_members').select('id').eq('workspace_id', ws).eq('status', 'activo').in('id', ids);
      if ((gente ?? []).length !== new Set(ids).size) return json(res, 400, { ok: false, error: 'Esa persona no es del equipo' });
    }
  }
  const bot = { ...normalizarBotNumero(c.bot) };
  for (const [k, v] of Object.entries(d)) {
    if (v === null || v === undefined || (typeof v === 'string' && !v.trim())) delete bot[k];
    else bot[k] = v;
  }
  const limpio = normalizarBotNumero(bot);
  const { error: e2 } = await supabase.from('cuentas_canal').update({ bot: limpio }).eq('id', id).eq('workspace_id', ws);
  if (e2) return supaErr(res, e2);
  return handleVerBot(req, res, {}, _url, user);
};

const esquemaOpciones = z.object({ sin_precios: z.boolean().optional(), responsable: z.string().trim().max(80).nullish(), trato: z.enum(TRATOS).optional() }).optional();
const esquemaProbar = z.object({
  mensajes: z.array(z.object({ rol: z.enum(['cliente', 'bot']), texto: z.string().max(2000) })).min(1).max(30),
  prompt: z.string().max(12000).nullish(),
  // Para probar precios y a quién deriva antes de guardarlos
  opciones: esquemaOpciones,
  // Bloque 16 bis: probar el agente de un número (sin cuenta: el general)
  cuenta_id: z.string().uuid().nullish(),
  // Lo que el agente fue registrando en la prueba (contacto y oportunidad de mentira), para seguir igual que en vivo (D1)
  estado: z.object({ contacto: z.record(z.string(), z.unknown()).nullish(), lead: z.record(z.string(), z.unknown()).nullish(), turno: z.record(z.string(), z.unknown()).nullish(), reserva: z.record(z.string(), z.unknown()).nullish(), reunion: z.string().max(200).nullish(), derivada: z.boolean().optional(), tema: z.enum(TAREAS).nullish() }).nullish().refine((e) => !e || JSON.stringify(e).length <= 20_000, { message: 'La prueba se hizo muy larga: empezala de nuevo' }),
});

/** Arma las instrucciones con las respuestas del asistente (no guarda nada). */
export const handleArmarBot = async (req, res, _params, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const datos = validar(res, z.object({ respuestas: z.record(z.string().max(40), z.union([z.string().max(1500), z.boolean()])) }), await readBody(req));
  if (!datos) return;
  const { w, perfil } = await empresaConPerfil(wsId(user));
  json(res, 200, { ok: true, prompt: promptDesdeAsistente(perfil, w, datos.respuestas) });
};

export const handleProbarBot = async (req, res, _params, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const datos = validar(res, esquemaProbar, await readBody(req));
  if (!datos) return;
  const pasado = limitePersonaIA(user);
  if (pasado) return json(res, pasado.status, { ok: false, code: pasado.code, error: pasado.error });
  try {
    const r = await ensayarBot({ ws: wsId(user), mensajes: datos.mensajes, prompt: datos.prompt?.trim() || null, opciones: datos.opciones, estado: datos.estado ?? null, cuentaId: datos.cuenta_id ?? null });
    if (!r.ok) return json(res, r.status ?? 400, { ok: false, error: r.error });
    // CV-49: con la primera prueba, "Probá el agente" queda hecho en Primeros pasos
    marcarAgenteProbado(wsId(user)).catch(() => {});
    json(res, 200, r);
  } catch (err) {
    errorDeIA(res, err, 'ensayo bot');
  }
};

async function marcarAgenteProbado(ws) {
  const { data } = await supabase.from('workspaces').select('config').eq('id', ws).maybeSingle();
  if (!data || data.config?.agente_probado) return;
  await supabase.from('workspaces').update({ config: { ...(data.config ?? {}), agente_probado: new Date().toISOString() } }).eq('id', ws);
}

function errorDeIA(res, err, donde) {
  if (err.code === 'IA_SIN_CUPO') return json(res, 402, { ok: false, code: 'ia_sin_cupo', error: err.message });
  if (err.code === 'IA_CUPO_DESCONOCIDO') return json(res, 503, { ok: false, code: 'ia_cupo_desconocido', error: err.message });
  if (err.code?.startsWith('IA_') && err.status) return json(res, err.status, { ok: false, code: err.code.toLowerCase(), error: err.message });
  console.error(`[${donde}]`, err.message);
  json(res, 502, { ok: false, error: 'La IA no respondió. Probá de nuevo.' });
}

// ─── CV-218: qué se dice en los comentarios (Laboratorio de Pipo) ───────────

/** GET /api/ajustes/comentarios — lo que eligió el negocio para los comentarios. */
export const handleVerComentarios = async (_req, res, _params, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const { data: w, error } = await supabase.from('workspaces').select('config').eq('id', wsId(user)).maybeSingle();
  if (error) return supaErr(res, error);
  json(res, 200, { ok: true, comentarios: configComentarios(w) });
};

const esquemaComentarios = z
  .object({
    instrucciones: z.string().max(MAX_INSTRUCCIONES).optional(),
    privado: z.object({ activo: z.boolean(), texto: z.string().trim().max(MAX_PRIVADO) }).optional(),
    gatillos: z
      .array(
        z.object({
          id: z.string().max(40).optional(),
          palabras: z.array(z.string().trim().min(1).max(40)).min(1).max(10),
          publica: z.string().trim().max(MAX_RESPUESTA).default(''),
          privado: z.string().trim().min(3).max(MAX_PRIVADO),
          activo: z.boolean().default(true),
        }),
      )
      .max(MAX_GATILLOS)
      .optional(),
  })
  .strict();

/** PUT /api/ajustes/comentarios — dueños y administradores. */
export const handleGuardarComentarios = async (req, res, _params, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const d = validar(res, esquemaComentarios, await readBody(req));
  if (!d) return;
  const ws = wsId(user);
  const { data: w, error } = await supabase.from('workspaces').select('config').eq('id', ws).maybeSingle();
  if (error) return supaErr(res, error);
  const antes = w?.config?.comentarios ?? {};
  const nuevo = {
    ...antes,
    ...(d.instrucciones !== undefined ? { instrucciones: d.instrucciones.trim() } : {}),
    ...(d.privado ? { privado: d.privado } : {}),
    ...(d.gatillos ? { gatillos: d.gatillos.map((g) => ({ ...g, id: g.id || randomUUID().slice(0, 8), palabras: [...new Set(g.palabras.map((x) => x.replace(/^#/, '')))] })) } : {}),
  };
  const { data, error: e2 } = await guardarConfig(ws, w?.config ?? {}, { ...(w?.config ?? {}), comentarios: nuevo });
  if (e2) return supaErr(res, e2);
  json(res, 200, { ok: true, comentarios: configComentarios({ config: data }) });
};

/** POST /api/ajustes/comentarios/probar { texto } — qué haría con un comentario, sin publicar nada. */
export const handleProbarComentario = async (req, res, _params, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const d = validar(res, z.object({ texto: z.string().trim().min(1).max(1000) }).strict(), await readBody(req));
  if (!d) return;
  const pasado = limitePersonaIA(user);
  if (pasado) return json(res, pasado.status, { ok: false, code: pasado.code, error: pasado.error });
  try {
    const { w, perfil } = await empresaConPerfil(wsId(user));
    if (!w || !perfil) return json(res, 404, { ok: false, error: 'No encontramos tu empresa' });
    json(res, 200, { ok: true, ...(await probarComentario({ w, perfil, texto: d.texto })) });
  } catch (err) {
    errorDeIA(res, err, 'probar comentario');
  }
};

// ─── Correcciones (D3): el dueño corrige una respuesta y el agente la respeta ──

const MAX_CORRECCIONES = 20;

async function guardarCorrecciones(ws, fn) {
  const { data: w } = await supabase.from('workspaces').select('config').eq('id', ws).maybeSingle();
  const bot = { ...(w?.config?.bot ?? {}) };
  bot.correcciones = fn(bot.correcciones ?? []).slice(-MAX_CORRECCIONES);
  const { error } = await guardarConfig(ws, w?.config, { ...(w?.config ?? {}), bot });
  if (error) throw error;
  return bot.correcciones;
}

/** POST /api/ajustes/bot/correcciones { cliente, respondio?, deberia } */
export const handleCorregirBot = async (req, res, _params, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const d = validar(res, z.object({ cliente: z.string().trim().min(1).max(500), respondio: z.string().trim().max(700).nullish(), deberia: z.string().trim().min(1).max(700) }), await readBody(req));
  if (!d) return;
  const correcciones = await guardarCorrecciones(wsId(user), (lista) => [...lista, { id: randomUUID(), cliente: d.cliente, respondio: d.respondio || null, deberia: d.deberia, cuando: new Date().toISOString(), por: user.memberName ?? null }]);
  json(res, 201, { ok: true, correcciones });
};

/** DELETE /api/ajustes/bot/correcciones/:id — solo las de la propia empresa (404 si no es de acá). */
export const handleBorrarCorreccion = async (_req, res, { id }, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  let habia = false;
  const correcciones = await guardarCorrecciones(wsId(user), (lista) => {
    habia = lista.some((c) => c.id === id);
    return lista.filter((c) => c.id !== id);
  });
  if (!habia) return json(res, 404, { ok: false, error: 'Esa corrección no existe' });
  json(res, 200, { ok: true, correcciones });
};

// ─── Laboratorio del agente (PR-8) ─────────────────────────────────────────

/** GET /api/ajustes/bot/laboratorio — el último resultado completo, con lo que dice Pipo. */
export const handleVerLaboratorio = async (_req, res, _params, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const lab = await ultimoLaboratorio(wsId(user));
  json(res, 200, { ok: true, laboratorio: lab, pipo: resumenDePipo(lab, user.memberName?.split(' ')[0] ?? null), etiquetas: ETIQUETAS });
};

/** POST /api/ajustes/bot/laboratorio { prompt?, opciones? } — corre todos los casos (tope: 3 corridas por hora por empresa). */
export const handleCorrerLaboratorio = async (req, res, _params, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const d = validar(res, z.object({ prompt: z.string().max(12000).nullish(), opciones: esquemaOpciones, cuenta_id: z.string().uuid().nullish() }), await readBody(req));
  if (!d) return;
  const ws = wsId(user);
  if (!dentroDelLimite(`laboratorio:${ws}`, 3, 60 * 60_000)) return json(res, 429, { ok: false, error: 'Ya corriste el laboratorio 3 veces en la última hora. Corregí lo que haga falta y probá más tarde.' });
  try {
    const r = await correrLaboratorio({ ws, prompt: d.prompt?.trim() || null, opciones: d.opciones ?? {}, cuentaId: d.cuenta_id ?? null });
    if (!r.ok) return json(res, r.status ?? 400, { ok: false, error: r.error });
    json(res, 200, { ok: true, laboratorio: r, pipo: resumenDePipo(r, user.memberName?.split(' ')[0] ?? null), etiquetas: ETIQUETAS });
  } catch (err) {
    errorDeIA(res, err, 'laboratorio');
  }
};

// ─── Entrevista con Pipo y aprender de charlas (05/10) ─────────────────────

const esquemaEntrevista = z.object({
  charla: z
    .array(z.object({ rol: z.enum(['pipo', 'dueno']), texto: z.string().trim().min(1).max(2000) }))
    .min(1)
    .max(30),
});

/** POST /api/ajustes/bot/entrevista — un paso de la entrevista: la próxima pregunta o las instrucciones. */
export const handleEntrevista = async (req, res, _params, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const datos = validar(res, esquemaEntrevista, await readBody(req));
  if (!datos) return;
  const pasado = limitePersonaIA(user);
  if (pasado) return json(res, pasado.status, { ok: false, code: pasado.code, error: pasado.error });
  const { w, perfil } = await empresaConPerfil(wsId(user));
  if (w?.ai_features_enabled === false) return json(res, 409, { ok: false, error: 'La IA está apagada en tu empresa: prendela en Configuración → Automatizaciones.' });
  try {
    const r = await pasoEntrevista({ w, perfil, charla: datos.charla });
    if (!r.ok) return json(res, r.status ?? 400, { ok: false, error: r.error });
    json(res, 200, r);
  } catch (err) {
    errorDeIA(res, err, 'entrevista bot');
  }
};

/** GET /api/ajustes/bot/aprender — lo que Pipo aprendió y espera revisión. */
export const handleVerAprendizaje = async (_req, res, _params, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const { data: w } = await supabase.from('workspaces').select('config').eq('id', wsId(user)).maybeSingle();
  json(res, 200, { ok: true, aprendizaje: w?.config?.bot?.aprendizaje ?? null });
};

/** POST /api/ajustes/bot/aprender — busca ahora en las últimas charlas del equipo. */
export const handleAprender = async (_req, res, _params, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  if (!dentroDelLimite(`aprender:${wsId(user)}`, 6, 60 * 60_000)) return json(res, 429, { ok: false, error: 'Ya buscaste varias veces seguidas. Probá en un rato.' });
  const pasado = limitePersonaIA(user);
  if (pasado) return json(res, pasado.status, { ok: false, code: pasado.code, error: pasado.error });
  try {
    const r = await aprenderDeCharlas(wsId(user));
    if (!r.ok) return json(res, r.status ?? 400, { ok: false, error: r.error });
    json(res, 200, r);
  } catch (err) {
    errorDeIA(res, err, 'aprender charlas');
  }
};

/** PATCH /api/ajustes/bot/aprender/:id { estado: 'agregada' | 'descartada' } */
export const handleMarcarSugerencia = async (req, res, { id }, _url, user) => {
  if (!requireRole(user, res, ['owner', 'admin'])) return;
  const datos = validar(res, z.object({ estado: z.enum(['agregada', 'descartada']) }), await readBody(req));
  if (!datos) return;
  const aprendizaje = await marcarSugerencia(wsId(user), id, datos.estado);
  if (!aprendizaje) return json(res, 404, { ok: false, error: 'Esa sugerencia ya no está.' });
  json(res, 200, { ok: true, aprendizaje });
};

export const rutas = [
  ['POST', '/api/ajustes/bot/entrevista', handleEntrevista],
  ['GET', '/api/ajustes/bot/aprender', handleVerAprendizaje],
  ['POST', '/api/ajustes/bot/aprender', handleAprender],
  ['PATCH', '/api/ajustes/bot/aprender/:id', handleMarcarSugerencia],
  ['GET', '/api/ajustes/bot', handleVerBot],
  ['GET', '/api/ajustes/comentarios', handleVerComentarios],
  ['PUT', '/api/ajustes/comentarios', handleGuardarComentarios],
  ['POST', '/api/ajustes/comentarios/probar', handleProbarComentario],
  ['PUT', '/api/ajustes/bot', handleGuardarBot],
  ['PUT', '/api/ajustes/bot/numero/:id', handleGuardarBotNumero],
  ['POST', '/api/ajustes/bot/probar', handleProbarBot],
  ['POST', '/api/ajustes/bot/armar', handleArmarBot],
  ['POST', '/api/ajustes/bot/correcciones', handleCorregirBot],
  ['DELETE', '/api/ajustes/bot/correcciones/:id', handleBorrarCorreccion],
  ['GET', '/api/ajustes/bot/laboratorio', handleVerLaboratorio],
  ['POST', '/api/ajustes/bot/laboratorio', handleCorrerLaboratorio],
];
