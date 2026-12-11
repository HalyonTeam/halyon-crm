// Avisos en el celular y la compu (A5.2 a A5.5). Cada evento (mensaje nuevo,
// charla asignada o derivada, comentario, turno, tarea, cuenta caída) pasa
// por acá: se elige a quién le llega según
//  1. los permisos: nadie recibe avisos de lo que no puede ver (la sección de
//     su rol, "lo suyo" para ventas, solo dueños y administradores lo de las
//     cuentas y la empresa);
//  2. lo que eligió la persona: tipos, "solo lo mío" y horario de silencio;
//  3. una sola vez por evento y persona (avisos_enviados), aunque el evento se
//     procese dos veces. En cada dispositivo el aviso lleva una etiqueta: si
//     llega otro de la misma charla, reemplaza al anterior.
// Nunca corta lo que lo llamó: si algo falla, se anota y sigue.
import { zonaActual } from '../lib/pais.js';
import { horaLocal } from '../lib/hora.js';
import { supabase } from '../db.js';
import { mandarPush, paraLaPantallaBloqueada, pushDisponible } from '../lib/push.js';
import { accesosDeRol } from './accesos.js';


/** Los tipos de aviso que la persona puede prender o apagar. */
export const TIPOS_AVISO = {
  mensaje: { nombre: 'Mensajes nuevos', ayuda: 'Cuando te escriben por WhatsApp, Instagram o Facebook.', seccion: 'charlas', asignable: true },
  charla: { nombre: 'Charlas para vos', ayuda: 'Cuando te asignan una charla o alguien pide hablar con una persona.', seccion: 'charlas', asignable: true },
  comentario: { nombre: 'Comentarios', ayuda: 'Comentarios nuevos en Instagram y Facebook.', seccion: 'charlas', asignable: false },
  turno: { nombre: 'Turnos y reuniones', ayuda: 'Turnos nuevos o cancelados y reuniones agendadas.', seccion: 'turnos', asignable: true },
  tarea: { nombre: 'Tareas', ayuda: 'Cuando una tarea tuya está por vencer.', seccion: 'tareas', asignable: true },
  // Tanda 16: cuando alguien le pasa a la persona una tarea, una oportunidad o un proyecto
  asignacion: { nombre: 'Lo que te asignan', ayuda: 'Cuando alguien te pasa una tarea, una oportunidad o un proyecto.', asignable: true },
  canal: { nombre: 'Cuentas conectadas', ayuda: 'Si un WhatsApp, Instagram o Facebook se desconecta.', soloAdmin: true },
  sistema: { nombre: 'Avisos de la empresa', ayuda: 'La IA del mes y otros avisos para quien administra.', soloAdmin: true },
};

/** De los tipos de la campana (notificaciones.tipo) a los de los avisos. */
export function tipoDeAviso(tipoCampana) {
  if (TIPOS_AVISO[tipoCampana]) return { tipo: tipoCampana };
  if (tipoCampana === 'derivada' || tipoCampana === 'asignada') return { tipo: 'charla' };
  // CV-13: el cliente canceló o movió su turno o su reserva (también va en Hoy, en Novedades de turnos)
  if (tipoCampana === 'turno_cambio') return { tipo: 'turno' };
  if (tipoCampana === 'whatsapp') return { tipo: 'canal' };
  // Propiedades: una consulta que entró por el formulario de la página (como un mensaje nuevo)
  if (tipoCampana === 'consulta') return { tipo: 'mensaje' };
  if (tipoCampana === 'reunion') return { tipo: 'turno', seccion: 'agenda' };
  // Tanda 16: lo que le asignan a la persona, con la sección de cada cosa (quien no la ve, no recibe el aviso)
  if (tipoCampana === 'tarea_asignada') return { tipo: 'asignacion', seccion: 'tareas' };
  if (tipoCampana === 'oportunidad_asignada') return { tipo: 'asignacion', seccion: 'embudo' };
  if (tipoCampana === 'proyecto_asignado') return { tipo: 'asignacion', seccion: 'proyectos' };
  // El agente dejó un comentario para una persona o un borrador para publicar
  if (tipoCampana === 'comentario_agente') return { tipo: 'comentario' };
  // CV-170: un pedido que entró por el agente o la web (como un mensaje nuevo, para quien ve Pedidos)
  if (tipoCampana === 'pedido') return { tipo: 'mensaje', seccion: 'proyectos' };
  return { tipo: 'sistema' };
}

const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;

/** ¿Está en su horario de silencio? silencio: { desde: '22:00', hasta: '08:00' } (puede cruzar la medianoche). */
export function enSilencio(silencio, ahora = new Date(), tz = zonaActual()) {
  if (!silencio || !HORA.test(silencio.desde ?? '') || !HORA.test(silencio.hasta ?? '') || silencio.desde === silencio.hasta) return false;
  const hhmm = horaLocal(ahora, tz);
  const { desde, hasta } = silencio;
  return desde < hasta ? hhmm >= desde && hhmm < hasta : hhmm >= desde || hhmm < hasta;
}

/**
 * ¿Esta persona puede ver este aviso? Solo los permisos (no lo que eligió en
 * sus preferencias): la sección de su rol, lo que es solo para dueños y
 * administradores, y "lo suyo" para ventas. Vale para el aviso al celular, la
 * campana y el mail. miembro: { id, role, rol_personalizado }.
 */
export function puedeVerAviso(miembro, config, evento) {
  const def = TIPOS_AVISO[evento.tipo] ?? TIPOS_AVISO.sistema;
  const seccion = evento.seccion ?? def.seccion ?? null;
  const admin = ['owner', 'admin'].includes(miembro.role);
  if (admin) return true;
  if (def.soloAdmin) return false;
  if (seccion) {
    const nivel = accesosDeRol(config ?? {}, miembro.rol_personalizado || miembro.role, miembro.role)[seccion];
    if (!nivel || nivel === 'no') return false;
  }
  // Ventas que ve "lo suyo": nada de lo que es de otra persona
  const loSuyo = config?.equipo?.vendedor_ve === 'lo_suyo';
  if (loSuyo && ['vendedor', 'operador'].includes(miembro.role) && evento.responsable && evento.responsable !== miembro.id) return false;
  // Auditoría 14/10: un turno de otro profesional, tampoco (quien no atiende, sin ficha, los ve todos)
  if (loSuyo && ['vendedor', 'operador'].includes(miembro.role) && evento.ficha && miembro.ficha && miembro.ficha !== evento.ficha) return false;
  return true;
}

/**
 * Cuántas de esas charlas cuenta el número de esta persona: ninguna si su rol
 * no tiene Chats; dueños y administradores, todas; los demás, las suyas y las
 * de nadie. 14/10: la misma regla que el globito de Chats (A4, no-leidas): antes
 * el ícono del celular mostraba un número con el aviso y otro al abrir la app.
 * charlas: [{ asignada_a }].
 */
export function charlasQueVe(miembro, config, charlas) {
  if (['owner', 'admin'].includes(miembro.role)) return charlas.length;
  if (accesosDeRol(config ?? {}, miembro.rol_personalizado || miembro.role, miembro.role).charlas === 'no') return 0;
  return charlas.filter((c) => !c.asignada_a || c.asignada_a === miembro.id).length;
}

/**
 * A quién le llega (sin tocar la base). miembros: [{ id, role,
 * rol_personalizado, avisos }], config: workspaces.config. evento: { tipo,
 * seccion?, para?, responsable? }. Devuelve [{ miembro, silencio }].
 */
export function quienRecibe(miembros, config, evento, ahora = new Date()) {
  const def = TIPOS_AVISO[evento.tipo] ?? TIPOS_AVISO.sistema;
  const out = [];
  for (const m of miembros) {
    if (evento.para && m.id !== evento.para) continue;
    if (!puedeVerAviso(m, config, evento)) continue;
    const prefs = m.avisos ?? {};
    if (prefs.tipos?.[evento.tipo] === false) continue;
    if (prefs.solo_mio && def.asignable && evento.para !== m.id && evento.responsable !== m.id) continue;
    out.push({ miembro: m, silencio: enSilencio(prefs.silencio, ahora) });
  }
  return out;
}

const pendientes = new Set();
/** Para las pruebas: espera a que salgan los avisos en curso. */
export async function esperarAvisos() {
  while (pendientes.size) await Promise.allSettled([...pendientes]);
}

/**
 * Manda un aviso (en segundo plano: no demora a quien lo llama).
 * a: { workspaceId, tipo, seccion?, clave, titulo, cuerpo?, link?, para?, responsable?, etiqueta?, urgente?, forzar? }
 */
export function enviarAviso(a) {
  const p = enviar(a)
    .catch((e) => console.warn('[avisos push]', e.message))
    .finally(() => pendientes.delete(p));
  pendientes.add(p);
  return p;
}

async function enviar(a) {
  if (!pushDisponible() || !a?.workspaceId || !a.clave) return { personas: 0, dispositivos: 0 };
  const [{ data: w }, { data: equipo, error }] = await Promise.all([
    supabase.from('workspaces').select('config').eq('id', a.workspaceId).maybeSingle(),
    supabase.from('team_members').select('id, role, rol_personalizado, avisos').eq('workspace_id', a.workspaceId).eq('status', 'activo').is('deleted_at', null),
  ]);
  if (error) throw new Error(error.message);
  // Auditoría 14/10: en un aviso de turno, la ficha de cada persona (para "solo lo suyo")
  let miembros = equipo ?? [];
  if (a.ficha) {
    const { data: fichas } = await supabase.from('staff_members').select('id, team_member_id').eq('workspace_id', a.workspaceId).is('deleted_at', null).not('team_member_id', 'is', null);
    const fichaDe = new Map((fichas ?? []).map((f) => [f.team_member_id, f.id]));
    miembros = miembros.map((m) => ({ ...m, ficha: fichaDe.get(m.id) ?? null }));
  }
  // forzar: la prueba de "Probar avisos", que llega igual a la persona que la pidió
  const elegidos = a.forzar
    ? miembros.filter((m) => m.id === a.para).map((m) => ({ miembro: m, silencio: false }))
    : quienRecibe(miembros, w?.config ?? {}, a).filter((x) => !x.silencio);
  if (!elegidos.length) return { personas: 0, dispositivos: 0 };

  // Una sola vez por evento y persona: quien ya lo tiene anotado, no lo recibe de nuevo
  const { data: nuevos, error: e2 } = await supabase
    .from('avisos_enviados')
    .upsert(elegidos.map((x) => ({ clave: a.clave, member_id: x.miembro.id, workspace_id: a.workspaceId, tipo: a.tipo })), { onConflict: 'clave,member_id', ignoreDuplicates: true })
    .select('member_id');
  if (e2) throw new Error(e2.message);
  const ids = (nuevos ?? []).map((n) => n.member_id);
  if (!ids.length) return { personas: 0, dispositivos: 0 };

  const [{ data: dispositivos }, { data: charlasSinLeer }, { count: comentarios }] = await Promise.all([
    supabase.from('dispositivos_push').select('id, member_id, endpoint, p256dh, auth, apagados, fallos').in('member_id', ids),
    // 14/10: sin los mails (el número de la app es chats + comentarios, como con la app abierta)
    supabase.from('conversaciones').select('asignada_a').eq('workspace_id', a.workspaceId).eq('estado', 'abierta').neq('canal', 'email').or('no_leidos.gt.0,marcada_no_leida.eq.true').limit(1000),
    supabase.from('comentarios').select('id', { count: 'exact', head: true }).eq('workspace_id', a.workspaceId).eq('propio', false).eq('estado', 'nuevo'),
  ]);
  // El número del ícono es el de las charlas sin leer que ESA persona ve (no el de toda la empresa), más los comentarios nuevos
  const numeroPara = new Map(
    elegidos.map((x) => {
      const n = charlasQueVe(x.miembro, w?.config ?? {}, charlasSinLeer ?? []);
      const sinChats = !['owner', 'admin'].includes(x.miembro.role) && accesosDeRol(w?.config ?? {}, x.miembro.rol_personalizado || x.miembro.role, x.miembro.role).charlas === 'no';
      return [x.miembro.id, n + (sinChats ? 0 : comentarios ?? 0)];
    }),
  );
  const sonido = new Map(elegidos.map((x) => [x.miembro.id, x.miembro.avisos?.sonido !== false]));
  const porPersona = new Map();
  for (const d of dispositivos ?? []) {
    if ((d.apagados ?? []).includes(a.tipo)) continue;
    const r = await mandarPush(
      d,
      { titulo: paraLaPantallaBloqueada(a.titulo, { telefonos: true }), cuerpo: paraLaPantallaBloqueada(a.cuerpo), link: a.link ?? '/crm/hoy', tipo: a.tipo, clave: a.clave, etiqueta: a.etiqueta ?? a.clave, sonido: sonido.get(d.member_id), numero: numeroPara.get(d.member_id) ?? 0, cuando: new Date().toISOString() },
      { urgente: a.urgente },
    );
    if (r.ok) {
      porPersona.set(d.member_id, (porPersona.get(d.member_id) ?? 0) + 1);
      await supabase.from('dispositivos_push').update({ ultimo_aviso_at: new Date().toISOString(), fallos: 0 }).eq('id', d.id);
    } else if (r.vencido || (d.fallos ?? 0) >= 9) {
      // El navegador sacó el permiso o ya no existe: se deja de mandarle
      await supabase.from('dispositivos_push').delete().eq('id', d.id);
    } else if (r.motivo !== 'apagado') {
      await supabase.from('dispositivos_push').update({ fallos: (d.fallos ?? 0) + 1 }).eq('id', d.id);
    }
  }
  for (const [member, n] of porPersona) {
    await supabase.from('avisos_enviados').update({ dispositivos: n }).eq('clave', a.clave).eq('member_id', member);
  }
  return { personas: ids.length, dispositivos: [...porPersona.values()].reduce((s, n) => s + n, 0) };
}

const TIPO_TEXTO = { image: '📷 Foto', video: '🎥 Video', audio: '🎤 Audio', document: '📄 Archivo', sticker: 'Sticker', location: '📍 Ubicación' };

/** Mensaje nuevo en una charla (lo llama el procesamiento de mensajes entrantes). */
export async function avisarMensajeNuevo(mensajeId, perfil = null) {
  const { data: m } = await supabase
    .from('mensajes')
    .select('id, workspace_id, conversacion_id, type, body, conversacion:conversaciones(id, canal, asignada_a, contacto_ref, contact:contacts(name))')
    .eq('id', mensajeId)
    .maybeSingle();
  if (!m?.conversacion) return;
  const c = m.conversacion;
  const telefono = /^\+?\d{6,}$/.test(c.contacto_ref ?? '') ? c.contacto_ref : null;
  const nombre = c.contact?.name || perfil || telefono || 'Alguien nuevo';
  const red = { whatsapp: 'WhatsApp', instagram: 'Instagram', facebook: 'Facebook' }[c.canal] ?? '';
  await enviarAviso({
    workspaceId: m.workspace_id,
    tipo: 'mensaje',
    clave: `mensaje:${m.id}`,
    titulo: red ? `${nombre} · ${red}` : nombre,
    cuerpo: (m.body || TIPO_TEXTO[m.type] || 'Mensaje nuevo').slice(0, 140),
    link: `/crm/chats?charla=${c.id}`,
    // Si la charla es de alguien, el aviso es solo para esa persona
    para: c.asignada_a ?? null,
    responsable: c.asignada_a ?? null,
    etiqueta: `charla:${c.id}`,
    urgente: true,
  });
}

/** Comentario nuevo en Instagram o Facebook. */
export function avisarComentarioNuevo({ id, workspaceId, plataforma, autor, texto }) {
  return enviarAviso({
    workspaceId,
    tipo: 'comentario',
    clave: `comentario:${id}`,
    titulo: `${autor || 'Alguien'} comentó en ${plataforma === 'facebook' ? 'Facebook' : 'Instagram'}`,
    cuerpo: (texto || '').slice(0, 140),
    link: `/crm/chats?vista=comentarios&comentario=${id}`,
    etiqueta: 'comentarios',
  });
}
