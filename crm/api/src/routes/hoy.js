// "Hoy": lo que hay que hacer en el día, en una sola consulta.
// Charlas que esperan respuesta, reuniones de hoy, tareas, oportunidades que
// se enfrían (si la empresa vende) y los turnos del día (si da turnos).
import { diaLocal, inicioDelMesLocal, instanteLocal, limitesDelDia, sumarDias } from '../lib/hora.js';
import { sugerenciasNuevas } from '../services/aprender-charlas.js';
import { accesosDe } from '../services/accesos.js';
import { wsId } from '../auth.js';
import { supabase } from '../db.js';
import { json, readBody, supaErr } from '../lib/http.js';
import { diasFrio } from '../services/embudo.js';
import { perfilDe } from '../services/plantillas.js';
import { primerosPasos } from '../services/primeros-pasos.js';
import { ajenosPara, esAjena, fichaQueRestringe, filtroDeTareas, puede, quitarMontos, soloLoSuyo, tareasQueVe, veElEquipo } from '../services/permisos.js';
import { linkDeLaPagina } from '../lib/link-pagina.js';
import { validar, z } from '../lib/validar.js';
import { calcularTuDia } from '../services/tu-dia.js';
import { datosDeCharlas } from '../services/nombres-charla.js';
import { cuandoVence } from '../services/asignaciones.js';

/** Direcciones que mandan avisos automáticos y no leen respuestas (no-reply@, mailer-daemon@…). */
const AUTOMATICO = /^(no-?reply|do-?not-?reply|mailer-daemon|postmaster|notifications?|notificaciones|alertas?|bounces?)([+._-][^@]*)?@/i;
export const remitenteAutomatico = (direccion) => AUTOMATICO.test(String(direccion ?? '').trim());

/**
 * 14/10 (Maxi): el mail trae spam y avisos y tapa lo importante (WhatsApp y redes).
 * Por defecto no cuenta en Hoy; se prende en Configuración → Conexiones → Mail.
 */
export const mailsEnHoy = (empresa) => empresa?.config?.correo?.en_hoy === true;
const sinMailsSi = (apagado) => (q) => (apagado ? q.neq('canal', 'email') : q);
/** Los automáticos se sacan en la consulta (si no, muchos no-reply ocupaban todo el lugar de la lista). */
const PATRONES_AUTOMATICOS = ['no-reply%', 'noreply%', 'do-not-reply%', 'donotreply%', 'mailer-daemon@%', 'postmaster@%', 'notification%@%', 'notificaciones@%', 'bounce%@%'];
const sinAutomaticos = (q) => PATRONES_AUTOMATICOS.reduce((c, p) => c.not('contacto_ref', 'ilike', p), q);

const TURNO_PENDIENTE = ['requested', 'pending_confirmation', 'reschedule_requested', 'human_required'];

// 14/10: el día y el mes en la zona de la empresa del pedido (lib/hora.js; antes, Argentina fija)

/** Inicio y fin del día de hoy en la zona de la empresa. */
function diaDeHoy(ahora = new Date()) {
  const { inicio, fin } = limitesDelDia(ahora);
  return { inicio, fin };
}

/** Día (AAAA-MM-DD) de una fecha en la zona de la empresa. */
const diaAR = (fecha) => diaLocal(fecha);

/** Los 7 días que empiezan en `desde` (inicio de un día local), con sus límites (con cambio de horario, un día puede tener 23 o 25 horas). */
function sieteDias(desde) {
  const primero = diaLocal(desde);
  return Array.from({ length: 7 }, (_, i) => {
    const dia = sumarDias(primero, i);
    return { dia, ini: instanteLocal(dia, 0), fin: instanteLocal(sumarDias(dia, 1), 0) };
  });
}

/**
 * Lo del día (lo usan la pantalla Hoy y el asistente de IA). Con
 * { conTuDia: true } (solo la pantalla) suma "Tu día", la plata y la semana
 * anterior para comparar (CV-72).
 */
export async function calcularHoy(ws, user, todo = false, { conTuDia = false, oportunidadesCompletas = false } = {}) {
  const yo = user.memberId ?? '00000000-0000-0000-0000-000000000000';
  const ahora = new Date();
  const { inicio, fin } = diaDeHoy(ahora);
  const semana = new Date(ahora.getTime() - 7 * 86_400_000).toISOString();
  const mes = inicioDelMesLocal(ahora).toISOString();
  const mioONadie = (q, col) => (todo ? q : q.or(`${col}.eq.${yo},${col}.is.null`));
  // Las tareas de todo el equipo, por jerarquía: nunca las de arriba
  const filtroTareas = todo ? filtroDeTareas(await tareasQueVe(user)) : null;
  const tareasQueToca = (q) => (filtroTareas ? q.or(filtroTareas) : mioONadie(q, 'assigned_to'));
  const { data: empresa } = await supabase.from('workspaces').select('slug, config, plantillas').eq('id', ws).maybeSingle();
  const perfil = perfilDe(empresa);
  const filtroMails = mailsEnHoy(empresa) ? sinAutomaticos : sinMailsSi(true);
  const idsGanada = [...new Set(['ganado', 'cliente', ...perfil.embudo.etapas.filter((e) => e.tipo === 'ganada').map((e) => e.id)])];
  const nada = Promise.resolve({ data: [], count: 0 });

  const ajenos = await ajenosPara(user);
  // Auditoría 14/10: con "solo lo suyo", las reuniones de las que es responsable y las de nadie
  const reunionesDe = (await soloLoSuyo(user)) ? (q) => q.or(`responsable_id.eq.${yo},responsable_id.is.null`) : (q) => q;
  const [charlas, reuniones, tareas, leads, nuevas, reunionesSemana, ganadas] = await Promise.all([
    mioONadie(
      filtroMails(supabase
        .from('conversaciones')
        .select('id, canal, contacto_ref, no_leidos, ultimo_mensaje_at, ultimo_mensaje_texto, ultimo_mensaje_tipo, ultimo_entrante_at, derivada, derivada_motivo, asignada_a, contact:contacts(id, name, company)')
        .eq('workspace_id', ws))
        .eq('estado', 'abierta')
        .or('ultimo_mensaje_direccion.eq.inbound,derivada.eq.true')
        .order('ultimo_entrante_at', { ascending: true, nullsFirst: false })
        .limit(200),
      'asignada_a',
    ),
    reunionesDe(
      supabase
        .from('reuniones')
        .select('id, titulo, inicio, fin, meet_url, estado, contact:contacts(id, name, company), lead_id')
        .eq('workspace_id', ws)
        .is('deleted_at', null)
        .neq('estado', 'cancelada')
        .gte('fin', ahora.toISOString())
        .lt('inicio', fin.toISOString()),
    ).order('inicio'),
    tareasQueToca(
      supabase
        .from('tasks')
        .select('id, title, due_date, priority, status, contact_id, lead_id, assigned_to, contact:contacts(id, name)')
        .eq('workspace_id', ws)
        .is('deleted_at', null)
        .neq('status', 'hecho')
        .not('due_date', 'is', null)
        .lt('due_date', fin.toISOString())
        .order('due_date')
        // 14/10: con 50, muchas vencidas viejas dejaban afuera las de hoy
        .limit(500),
    ),
    perfil.ventas
      ? mioONadie(
          supabase
            .from('leads')
            .select('id, title, stage, semaforo, monto, moneda, proxima_accion, proxima_accion_at, etapa_cambiada_at, updated_at, created_at, assigned_to, necesidad, campos, channel, contact_id, contact:contacts(id, name, company, phone, source)')
            .eq('workspace_id', ws)
            .is('deleted_at', null)
            .is('cerrada_at', null)
            .limit(500),
          'assigned_to',
        )
      : nada,
    sinMailsSi(!mailsEnHoy(empresa))(supabase.from('conversaciones').select('id', { count: 'exact', head: true }).eq('workspace_id', ws).gte('created_at', semana)),
    supabase.from('reuniones').select('id', { count: 'exact', head: true }).eq('workspace_id', ws).is('deleted_at', null).gte('created_at', semana),
    perfil.ventas
      ? supabase.from('leads').select('monto, moneda').eq('workspace_id', ws).is('deleted_at', null).in('stage', idsGanada).gte('cerrada_at', mes)
      : nada,
  ]);
  for (const r of [charlas, reuniones, tareas, leads]) if (r.error) throw r.error;

  // Oportunidades que se enfrían
  const atrasadas = [];
  const sinPaso = [];
  const quietas = [];
  const deHoy = [];
  for (const l of leads.data ?? []) {
    const quieta = Math.floor((ahora - new Date(l.etapa_cambiada_at || l.created_at)) / 86_400_000);
    const tocada = Math.floor((ahora - new Date(l.updated_at || l.created_at)) / 86_400_000);
    const limite = diasFrio(empresa, l.stage);
    const item = { ...l, dias_en_etapa: quieta, dias_frio: limite };
    if (l.proxima_accion_at && new Date(l.proxima_accion_at) < ahora) atrasadas.push(item);
    // 04/10: el próximo paso vence hoy, más tarde (Hoy de inmobiliaria: "Hoy 11:00")
    else if (l.proxima_accion_at && new Date(l.proxima_accion_at) < fin) deHoy.push(item);
    else if (!l.proxima_accion) sinPaso.push(item);
    else if (quieta > limite && tocada > limite) quietas.push(item);
  }
  atrasadas.sort((a, b) => new Date(a.proxima_accion_at) - new Date(b.proxima_accion_at));
  sinPaso.sort((a, b) => b.dias_en_etapa - a.dias_en_etapa);
  quietas.sort((a, b) => b.dias_en_etapa - b.dias_frio - (a.dias_en_etapa - a.dias_frio));

  const t = tareas.data ?? [];
  const tope = (lista) => (oportunidadesCompletas ? lista : lista.slice(0, 20));
  const ganadasData = ganadas.data ?? [];
  const [turnos, pasos, graficos, extra, equipo, { nombres }, asignadas] = await Promise.all([
    perfil.turnos
      ? perfil.tipoNegocio === 'gastronomia'
        ? reservasDeHoy({ ws, inicio, fin, ahora, semana, slug: empresa?.slug })
        : turnosDeHoy({ ws, user, todo, inicio, fin, ahora, semana, slug: empresa?.slug })
      : null,
    ['owner', 'admin'].includes(user.role) ? primerosPasos(ws) : null,
    datosParaGraficos({ ws, mioONadie, inicio, perfil, leads: leads.data ?? [], tareas: t, ahora }),
    conTuDia ? paraTuDia({ ws, user, todo, empresa, perfil, ahora, semana, idsGanada, mioONadie }) : null,
    // A15: "Lo mío / Todo el equipo" solo tiene sentido si hay más de una persona
    Promise.all([
      supabase.from('team_members').select('id', { count: 'exact', head: true }).eq('workspace_id', ws).is('deleted_at', null),
      perfil.turnos ? supabase.from('staff_members').select('id', { count: 'exact', head: true }).eq('workspace_id', ws).eq('active', true).is('deleted_at', null) : { count: 0 },
    ]).then(([a, b]) => ({ count: Math.max(a.count ?? 1, b.count ?? 0) })),
    // A5: el nombre de quien escribe sin ser contacto (como en Chats), nunca "fb:…" ni "ig:…"
    datosDeCharlas(ws, charlas.data ?? []),
    // Tanda 16: lo que otra persona le pasó y sigue pendiente (siempre lo de quien mira)
    teAsignaron({ ws, user, perfil, ahora }),
  ]);
  // CV-170: los pedidos de hoy (quien tiene Pedidos)
  const pedidos = perfil.pedidos ? await pedidosDeHoy(ws, inicio, ahora) : null;
  return {
    ok: true,
    ...(pedidos ? { pedidos } : {}),
    primeros_pasos: pasos,
    // 05/10: lo que Pipo aprendió de las charlas y espera que el dueño lo revise
    aprendizaje_nuevas: ['owner', 'admin'].includes(user.role) ? sugerenciasNuevas(empresa?.config) : 0,
    alcance: todo ? 'equipo' : 'mio',
    equipo: equipo.count ?? 1,
    perfil: { ventas: perfil.ventas, turnos: perfil.turnos, tipo: perfil.turnos ? perfil.tipoNegocio : null },
    turnos: turnos && { hoy: turnos.hoy, solo_mios: !!turnos.soloMios, por_confirmar: turnos.porConfirmar, por_confirmar_proximos: turnos.porConfirmarLista, link: turnos.link },
    // 04/10: cada charla que espera, con el próximo paso de su oportunidad abierta (si tiene)
    // 14/10 (Maxi): un mail automático (no-reply, avisos de Google…) no es un cliente esperando
    esperan: (charlas.data ?? []).filter((c) => !(c.canal === 'email' && remitenteAutomatico(c.contacto_ref))).map((c) => {
      const op = c.contact?.id ? (leads.data ?? []).find((l) => l.contact_id === c.contact.id) : null;
      return { ...c, esperando_desde: c.ultimo_entrante_at, proximo_paso: op?.proxima_accion ?? null, oportunidad_id: op?.id ?? null, ...(nombres.has(c.id) ? { nombre_sugerido: nombres.get(c.id) } : {}) };
    }),
    // Auditoría 05/10 (alto 4): con "solo lo suyo", sin las reuniones de oportunidades de otros
    reuniones: (reuniones.data ?? []).filter((r) => !esAjena(ajenos, r)),
    tareas: {
      vencidas: t.filter((x) => new Date(x.due_date) < ahora),
      hoy: t.filter((x) => new Date(x.due_date) >= ahora),
    },
    te_asignaron: asignadas,
    // 14/10: las listas van cortadas en 20 (o completas, para "Para recuperar"); las cantidades, siempre completas
    // (los cuatro grupos no se pisan: cada oportunidad cae en uno solo)
    oportunidades: {
      atrasadas: tope(atrasadas),
      hoy: tope(deHoy.sort((a, b) => new Date(a.proxima_accion_at) - new Date(b.proxima_accion_at))),
      sin_paso: tope(sinPaso),
      quietas: tope(quietas),
      cuantos: { atrasadas: atrasadas.length, hoy: deHoy.length, sin_paso: sinPaso.length, quietas: quietas.length },
    },
    numeros: {
      charlas_semana: nuevas.count ?? 0,
      reuniones_semana: reunionesSemana.count ?? 0,
      ganadas_mes: ganadasData.length,
      monto_ganado_mes: ganadasData.filter((l) => (l.moneda ?? 'ARS') === 'ARS').reduce((s, l) => s + Number(l.monto || 0), 0),
      abiertas: (leads.data ?? []).length,
      ...(turnos ? turnos.numeros : {}),
      ...(extra ? extra.numeros : {}),
    },
    graficos,
    ...(extra ? { tu_dia: extra.tu_dia, plata: extra.plata } : {}),
  };
}

/** CV-170: los pedidos en curso, los para confirmar, los atrasados y lo que entró hoy. */
async function pedidosDeHoy(ws, inicio, ahora) {
  const [{ data: abiertos }, { data: deHoy }] = await Promise.all([
    supabase.from('pedidos').select('id, numero, estado, entrega, total, moneda, para_cuando, created_at, revisar_motivo, cliente_nombre, contact:contacts(name)').eq('workspace_id', ws).is('deleted_at', null).not('estado', 'in', '(entregado,cancelado)').order('created_at').limit(300),
    supabase.from('pedidos').select('total, moneda').eq('workspace_id', ws).is('deleted_at', null).neq('estado', 'cancelado').gte('created_at', inicio.toISOString()).limit(1000),
  ]);
  const lista = abiertos ?? [];
  const nombre = (p) => p.contact?.name || p.cliente_nombre || null;
  return {
    en_curso: lista.length,
    para_confirmar: lista.filter((p) => p.estado === 'nuevo').slice(0, 5).map((p) => ({ id: p.id, numero: p.numero, cliente: nombre(p), total: Number(p.total), moneda: p.moneda, motivo: p.revisar_motivo })),
    cuantos_para_confirmar: lista.filter((p) => p.estado === 'nuevo').length,
    atrasados: lista.filter((p) => p.para_cuando && new Date(p.para_cuando) < ahora).length,
    // Hoy (Maxi, 12/10): los que siguen en curso, primero los que tienen hora (el más cercano arriba)
    proximos: [...lista]
      .sort((a, b) => (a.para_cuando ? new Date(a.para_cuando).getTime() : Infinity) - (b.para_cuando ? new Date(b.para_cuando).getTime() : Infinity) || new Date(a.created_at) - new Date(b.created_at))
      .slice(0, 6)
      .map((p) => ({ id: p.id, numero: p.numero, estado: p.estado, entrega: p.entrega, cliente: nombre(p), total: Number(p.total), moneda: p.moneda, para_cuando: p.para_cuando, atrasado: !!p.para_cuando && new Date(p.para_cuando) < ahora })),
    de_hoy: (deHoy ?? []).length,
    vendido_hoy: (deHoy ?? []).reduce((s, p) => s + Number(p.total || 0), 0),
    moneda: (deHoy ?? [])[0]?.moneda ?? lista[0]?.moneda ?? 'ARS',
  };
}

/** Cuántos días se muestra en Hoy algo que le pasaron a la persona (si sigue pendiente). */
export const DIAS_TE_ASIGNARON = 7;

/**
 * Tanda 16 · "Te asignaron": las tareas, oportunidades y proyectos que otra
 * persona le pasó a quien mira en los últimos días y siguen pendientes (la
 * tarea sin hacer, la oportunidad abierta, el proyecto sin terminar). Es
 * siempre lo suyo, aunque esté mirando "Todo el equipo".
 */
async function teAsignaron({ ws, user, perfil, ahora }) {
  if (!user.memberId) return [];
  const desde = new Date(ahora.getTime() - DIAS_TE_ASIGNARON * 86_400_000).toISOString();
  const nada = Promise.resolve({ data: [] });
  const base = (tabla, campos) =>
    supabase
      .from(tabla)
      .select(campos)
      .eq('workspace_id', ws)
      .eq('assigned_to', user.memberId)
      .not('assigned_by', 'is', null)
      .neq('assigned_by', user.memberId)
      .gte('assigned_at', desde)
      .is('deleted_at', null)
      .order('assigned_at', { ascending: false })
      .limit(10);
  const [t, l, p] = await Promise.all([
    base('tasks', 'id, title, due_date, assigned_by, assigned_at').neq('status', 'hecho'),
    perfil.ventas ? base('leads', 'id, title, proxima_accion, assigned_by, assigned_at, contact:contacts(name)').is('cerrada_at', null) : nada,
    perfil.ventas ? base('projects', 'id, name, client_name, assigned_by, assigned_at').is('terminado_at', null) : nada,
  ]);
  for (const r of [t, l, p]) if (r.error) throw r.error;
  const items = [
    ...(t.data ?? []).map((x) => ({ tipo: 'tarea', id: x.id, titulo: x.title, detalle: cuandoVence(x.due_date, ahora), vencida: !!x.due_date && new Date(x.due_date) < ahora, por_id: x.assigned_by, at: x.assigned_at, link: `/crm/tareas?tarea=${x.id}` })),
    ...(l.data ?? []).map((x) => ({ tipo: 'oportunidad', id: x.id, titulo: x.title || x.contact?.name || 'Sin título', detalle: x.proxima_accion || (x.contact?.name && x.contact.name !== x.title ? x.contact.name : null), vencida: false, por_id: x.assigned_by, at: x.assigned_at, link: `/crm/embudo?oportunidad=${x.id}` })),
    ...(p.data ?? []).map((x) => ({ tipo: 'proyecto', id: x.id, titulo: x.name, detalle: x.client_name || null, vencida: false, por_id: x.assigned_by, at: x.assigned_at, link: `/crm/proyectos?proyecto=${x.id}` })),
  ]
    .sort((a, b) => (a.at < b.at ? 1 : -1))
    .slice(0, 8);
  const ids = [...new Set(items.map((x) => x.por_id))];
  const { data: gente } = ids.length ? await supabase.from('team_members').select('id, name, email').eq('workspace_id', ws).in('id', ids) : { data: [] };
  const nombre = new Map((gente ?? []).map((g) => [g.id, g.name || g.email?.split('@')[0] || 'Alguien del equipo']));
  return items.map(({ por_id, ...x }) => ({ ...x, por: nombre.get(por_id) ?? 'Alguien del equipo' }));
}

/**
 * CV-72: "Tu día" (la franja del día), la plata y la semana anterior (para
 * que los números se comparen con algo). Lo de "lo mío" es como en los
 * turnos de hoy: quien atiende ve su fila.
 */
async function paraTuDia({ ws, user, todo, empresa, perfil, ahora, semana, idsGanada, mioONadie }) {
  let mio = null;
  if (!todo && user.memberId && perfil.turnos) {
    const { data } = await supabase.from('staff_members').select('id').eq('workspace_id', ws).eq('team_member_id', user.memberId).is('deleted_at', null).limit(1).maybeSingle();
    mio = data?.id ?? null;
  }
  const antes = new Date(new Date(semana).getTime() - 7 * 86_400_000).toISOString();
  const tablaTurnos = perfil.tipoNegocio === 'gastronomia' ? 'reservations' : 'appointments';
  const [dia, charlasAntes, turnosAntes] = await Promise.all([
    calcularTuDia({ ws, empresa, perfil, ahora, mio, idsGanada, mioONadie }),
    sinMailsSi(!mailsEnHoy(empresa))(supabase.from('conversaciones').select('id', { count: 'exact', head: true }).eq('workspace_id', ws).gte('created_at', antes).lt('created_at', semana)),
    perfil.turnos
      ? supabase.from(tablaTurnos).select('id', { count: 'exact', head: true }).eq('workspace_id', ws).is('deleted_at', null).neq('status', 'cancelled').gte('start_at', antes).lt('start_at', semana)
      : Promise.resolve({ count: null }),
  ]);
  return {
    tu_dia: dia.tu_dia,
    plata: dia.plata,
    numeros: {
      charlas_semana_anterior: charlasAntes.count ?? 0,
      ...(perfil.turnos ? { turnos_semana_anterior: turnosAntes.count ?? 0 } : {}),
    },
  };
}

/**
 * Lo que dibujan los gráficos chicos de Hoy: mensajes recibidos por día (la
 * última semana), oportunidades abiertas por etapa, cómo van las tareas y la
 * agenda de los próximos 7 días.
 */
async function datosParaGraficos({ ws, mioONadie, inicio, perfil, leads, tareas, ahora }) {
  const pasados = sieteDias(instanteLocal(sumarDias(diaLocal(inicio), -6), 0));
  const proximos = sieteDias(inicio);
  const hasta = proximos[6].fin.toISOString();
  const [recibidos, hechas, reuniones, turnos] = await Promise.all([
    Promise.all(
      pasados.map((d) =>
        supabase
          .from('mensajes')
          .select('id', { count: 'exact', head: true })
          .eq('workspace_id', ws)
          .eq('direction', 'inbound')
          .gte('sent_at', d.ini.toISOString())
          .lt('sent_at', d.fin.toISOString()),
      ),
    ),
    mioONadie(
      supabase.from('tasks').select('id', { count: 'exact', head: true }).eq('workspace_id', ws).is('deleted_at', null).eq('status', 'hecho').gte('completed_at', inicio.toISOString()),
      'assigned_to',
    ),
    supabase.from('reuniones').select('inicio').eq('workspace_id', ws).is('deleted_at', null).neq('estado', 'cancelada').gte('inicio', inicio.toISOString()).lt('inicio', hasta).limit(1000),
    perfil.turnos
      ? supabase.from(perfil.tipoNegocio === 'gastronomia' ? 'reservations' : 'appointments').select('start_at').eq('workspace_id', ws).is('deleted_at', null).neq('status', 'cancelled').gte('start_at', inicio.toISOString()).lt('start_at', hasta).limit(3000)
      : Promise.resolve({ data: [] }),
  ]);

  // Oportunidades abiertas por etapa, en el orden del embudo
  const porEtapa = new Map();
  for (const e of perfil.embudo.etapas) if (e.tipo !== 'ganada' && e.tipo !== 'perdida') porEtapa.set(e.id, { id: e.id, nombre: e.nombre, cantidad: 0, monto: 0 });
  for (const l of leads) {
    if (!porEtapa.has(l.stage)) porEtapa.set(l.stage, { id: l.stage, nombre: l.stage, cantidad: 0, monto: 0 });
    const e = porEtapa.get(l.stage);
    e.cantidad += 1;
    if ((l.moneda ?? 'ARS') === 'ARS') e.monto += Number(l.monto || 0);
  }

  const contarPorDia = (filas, col) => {
    const cuenta = new Map();
    for (const f of filas ?? []) cuenta.set(diaAR(f[col]), (cuenta.get(diaAR(f[col])) ?? 0) + 1);
    return cuenta;
  };
  const reunionesDia = contarPorDia(reuniones.data, 'inicio');
  const turnosDia = contarPorDia(turnos.data, 'start_at');

  return {
    mensajes_dia: pasados.map((d, i) => ({ dia: d.dia, cantidad: recibidos[i].count ?? 0 })),
    etapas: perfil.ventas ? [...porEtapa.values()] : [],
    tareas: {
      vencidas: tareas.filter((x) => new Date(x.due_date) < ahora).length,
      hoy: tareas.filter((x) => new Date(x.due_date) >= ahora).length,
      hechas_hoy: hechas.count ?? 0,
    },
    agenda: proximos.map((d) => ({ dia: d.dia, reuniones: reunionesDia.get(d.dia) ?? 0, turnos: turnosDia.get(d.dia) ?? 0 })),
  };
}

/**
 * CV-67 y AU-53: en un restaurante, lo de Hoy sale de las reservas de mesa (no
 * de los turnos), con la misma forma que los turnos para que la pantalla las
 * muestre igual: "Mesa 4 · 2 personas" en lugar del servicio.
 */
const RESERVA_PENDIENTE = ['requested'];

/**
 * T2: los últimos 7 días de turnos (o reservas). Lo que se pidió y nunca se
 * confirmó no suma; lo confirmado que nadie marcó va aparte (sin_marcar), así
 * Hoy no dice "Vinieron todos" con 65 sin marcar.
 */
export function numerosDeLaSemana(pasados, pendientes) {
  const contados = pasados.filter((x) => x.status !== 'cancelled' && !pendientes.includes(x.status));
  const atendidos = contados.filter((x) => x.status === 'completed').length;
  const noVinieron = contados.filter((x) => x.status === 'no_show').length;
  return { turnos_semana: contados.length, atendidos_semana: atendidos, no_vinieron_semana: noVinieron, sin_marcar_semana: contados.length - atendidos - noVinieron };
}
const comoTurno = (r) => ({
  id: r.id,
  reserva: true,
  start_at: r.start_at,
  end_at: r.end_at,
  status: r.status === 'in_progress' ? 'confirmed' : r.status,
  source: r.source,
  contact_name_snapshot: r.contact_name,
  a_nombre_de: r.a_nombre_de ?? null,
  service: { name: `${r.mesa?.name ? `${r.mesa.name} · ` : ''}${r.guests ?? 2} ${Number(r.guests) === 1 ? 'persona' : 'personas'}`, price: null, currency: 'ARS' },
  staff: null,
  contact: r.contact ? { id: r.contact.id, name: r.contact.name, phone: r.contact.phone } : null,
});

async function reservasDeHoy({ ws, inicio, fin, ahora, semana, slug }) {
  const campos = 'id, start_at, end_at, status, source, contact_name, a_nombre_de, guests, mesa:resources(name), contact:contacts(id, name, phone)';
  const [delDia, pendientes, deLaSemana] = await Promise.all([
    supabase.from('reservations').select(campos).eq('workspace_id', ws).is('deleted_at', null).neq('status', 'cancelled').gte('start_at', inicio.toISOString()).lt('start_at', fin.toISOString()).order('start_at'),
    supabase.from('reservations').select(campos, { count: 'exact' }).eq('workspace_id', ws).is('deleted_at', null).in('status', RESERVA_PENDIENTE).gte('start_at', ahora.toISOString()).order('start_at').limit(10),
    supabase.from('reservations').select('status').eq('workspace_id', ws).is('deleted_at', null).gte('start_at', semana).lt('start_at', ahora.toISOString()),
  ]);
  if (delDia.error) throw delDia.error;
  const pasados = deLaSemana.data ?? [];
  return {
    hoy: (delDia.data ?? []).map(comoTurno),
    porConfirmar: pendientes.count ?? 0,
    porConfirmarLista: (pendientes.data ?? []).map(comoTurno),
    link: linkDeLaPagina(slug),
    numeros: numerosDeLaSemana(pasados, RESERVA_PENDIENTE),
  };
}

/** Turnos del día (los propios si la persona atiende y pidió "lo mío"). */
async function turnosDeHoy({ ws, user, todo, inicio, fin, ahora, semana, slug }) {
  let mio = null;
  if (!todo && user.memberId) {
    const { data } = await supabase.from('staff_members').select('id').eq('workspace_id', ws).eq('team_member_id', user.memberId).is('deleted_at', null).limit(1).maybeSingle();
    mio = data?.id ?? null;
  }
  let q = supabase
    .from('appointments')
    .select('id, start_at, end_at, status, source, contact_name_snapshot, a_nombre_de, service:services(name, price, currency), staff:staff_members(id, name, color), contact:contacts(id, name, phone)')
    .eq('workspace_id', ws)
    .is('deleted_at', null)
    .neq('status', 'cancelled')
    .gte('start_at', inicio.toISOString())
    .lt('start_at', fin.toISOString())
    .order('start_at');
  if (mio) q = q.or(`staff_member_id.eq.${mio},staff_member_id.is.null`);
  // Los que esperan que alguien los confirme: la cantidad y los próximos (Pipo los lista, F1).
  // Auditoría 14/10: con "solo lo suyo", los de otro profesional no (como en la agenda)
  let pend = supabase
    .from('appointments')
    .select('id, start_at, status, contact_name_snapshot, service:services(name), staff:staff_members(name), contact:contacts(id, name)', { count: 'exact' })
    .eq('workspace_id', ws)
    .is('deleted_at', null)
    .in('status', TURNO_PENDIENTE)
    .gte('start_at', ahora.toISOString());
  const restringida = await fichaQueRestringe(user);
  if (restringida) pend = pend.or(`staff_member_id.eq.${restringida},staff_member_id.is.null`);
  const [delDia, pendientes, deLaSemana, fijas] = await Promise.all([
    q,
    pend.order('start_at').limit(10),
    supabase.from('appointments').select('status').eq('workspace_id', ws).is('deleted_at', null).gte('start_at', semana).lt('start_at', ahora.toISOString()),
    // 14/10: las clases fijas que esperan el OK también (Clases las cuenta en "para confirmar en total")
    supabase.from('inscripciones_fijas').select('id', { count: 'exact', head: true }).eq('workspace_id', ws).eq('estado', 'pendiente'),
  ]);
  if (delDia.error) throw delDia.error;
  const pasados = deLaSemana.data ?? [];
  return {
    hoy: delDia.data ?? [],
    // 14/10: si cuenta solo los de su ficha (Lo mío y además atiende), Hoy lo dice ("Tus turnos de hoy")
    soloMios: !!mio,
    porConfirmar: (pendientes.count ?? 0) + (fijas.count ?? 0),
    porConfirmarLista: pendientes.data ?? [],
    link: linkDeLaPagina(slug),
    numeros: numerosDeLaSemana(pasados, TURNO_PENDIENTE),
  };
}

/**
 * Lo de Hoy sin las secciones que el rol no ve (FB-G4): un rol sin Embudo no
 * ve oportunidades, sin Chats no ve charlas, y así.
 */
export function recortarHoy(h, accesos) {
  const no = (s) => accesos?.[s] === 'no';
  const r = { ...h, numeros: { ...h.numeros }, graficos: h.graficos ? { ...h.graficos } : h.graficos };
  if (no('charlas')) {
    r.esperan = [];
    r.numeros.charlas_semana = 0;
    if (r.graficos) r.graficos.mensajes_dia = [];
  }
  if (no('agenda')) {
    r.reuniones = [];
    r.numeros.reuniones_semana = 0;
    if (r.graficos && 'agenda' in r.graficos) r.graficos.agenda = [];
  }
  // Tanda 16: "Te asignaron" sin lo de las secciones que no ve
  const SECCION_ASIGNADA = { tarea: 'tareas', oportunidad: 'embudo', proyecto: 'proyectos' };
  if (r.te_asignaron) r.te_asignaron = r.te_asignaron.filter((x) => !no(SECCION_ASIGNADA[x.tipo]));
  if (no('tareas')) {
    r.tareas = { vencidas: [], hoy: [] };
    if (r.graficos) r.graficos.tareas = { vencidas: 0, hoy: 0, hechas_hoy: 0 };
  }
  if (no('embudo')) {
    r.oportunidades = { atrasadas: [], hoy: [], sin_paso: [], quietas: [], cuantos: { atrasadas: 0, hoy: 0, sin_paso: 0, quietas: 0 } };
    Object.assign(r.numeros, { ganadas_mes: 0, monto_ganado_mes: 0, abiertas: 0 });
    if (r.graficos) r.graficos.etapas = [];
  }
  if (no('turnos')) {
    r.turnos = null;
    for (const k of Object.keys(r.numeros)) if (/turnos|atendidos|no_vinieron|sin_marcar/.test(k)) r.numeros[k] = 0;
    // CV-72: sin la sección, tampoco su día ni su plata
    if (r.tu_dia && r.tu_dia.tipo !== 'agenda') r.tu_dia = null;
    if (r.plata?.tipo === 'turnos') r.plata = null;
  }
  if (no('agenda') && r.tu_dia?.tipo === 'agenda') r.tu_dia = null;
  if (no('embudo') && r.plata?.tipo === 'ventas') r.plata = null;
  // Auditoría 14/10: los pedidos son de la sección Proyectos (accesos.js); sin ella, nada de pedidos
  if (no('proyectos')) delete r.pedidos;
  return r;
}

/**
 * CV-72 (decisión de Maxi del 04/10): la plata de Hoy solo le llega a quien
 * tiene el permiso de montos (P49) y además eligió verla en Hoy. Si no, la
 * respuesta sale sin ningún monto: ni la plata del día, ni los montos de las
 * oportunidades, ni el precio de los turnos. No alcanza con esconderla en
 * pantalla.
 */
export function sinPlata(h) {
  const r = quitarMontos(h);
  delete r.plata;
  if (r.turnos?.hoy) r.turnos = { ...r.turnos, hoy: r.turnos.hoy.map((t) => (t.service ? { ...t, service: { ...t.service, price: null } } : t)) };
  return r;
}

/** ¿Esta persona eligió ver la plata en Hoy? (por defecto, sí). Se guarda en su fila del equipo. */
async function eligioVerPlata(user) {
  if (!user.memberId) return true;
  const { data } = await supabase.from('team_members').select('avisos').eq('id', user.memberId).maybeSingle();
  return data?.avisos?.plata_en_hoy !== false;
}

/** Lo que decide si la plata se ve en Hoy: el permiso del rol y lo que eligió la persona. */
async function verPlata(user) {
  const [permiso, mostrar] = await Promise.all([puede(user, 'montos'), eligioVerPlata(user)]);
  return { permiso, mostrar, ve: permiso && mostrar };
}

export const handleHoy = async (_req, res, _params, url, user) => {
  // A1: "Todo el equipo" con la misma regla que Tareas y la Agenda
  const todo = url.searchParams.get('todo') === '1' && (await veElEquipo(user));
  try {
    const [h, accesos, plata] = await Promise.all([calcularHoy(wsId(user), user, todo, { conTuDia: true }), accesosDe(user), verPlata(user)]);
    const recortado = recortarHoy(h, accesos);
    json(res, 200, { ...(plata.ve ? recortado : sinPlata(recortado)), ver_plata: { permiso: plata.permiso, mostrar: plata.mostrar } });
  } catch (err) {
    supaErr(res, err);
  }
};

/** GET /api/hoy/preferencias — si la persona puede ver la plata y si la quiere ver en Hoy. */
export const handleVerPreferencias = async (_req, res, _params, _url, user) => {
  const { permiso, mostrar } = await verPlata(user);
  json(res, 200, { ok: true, plata: { permiso, mostrar } });
};

/** PUT /api/hoy/preferencias { plata: boolean } — "Mostrar la plata en Hoy" (Mi cuenta). Cada persona cambia solo lo suyo. */
export const handleCambiarPreferencias = async (req, res, _params, _url, user) => {
  const d = validar(res, z.object({ plata: z.boolean() }), await readBody(req));
  if (!d) return;
  if (!user.memberId) return json(res, 403, { ok: false, error: 'Sin equipo' });
  const { data: yo, error: e1 } = await supabase.from('team_members').select('avisos').eq('id', user.memberId).eq('workspace_id', wsId(user)).maybeSingle();
  if (e1) return supaErr(res, e1);
  const { error } = await supabase
    .from('team_members')
    .update({ avisos: { ...(yo?.avisos ?? {}), plata_en_hoy: d.plata } })
    .eq('id', user.memberId)
    .eq('workspace_id', wsId(user));
  if (error) return supaErr(res, error);
  const { permiso, mostrar } = await verPlata(user);
  json(res, 200, { ok: true, plata: { permiso, mostrar } });
};

export const rutas = [
  ['GET', '/api/hoy', handleHoy],
  ['GET', '/api/hoy/preferencias', handleVerPreferencias],
  ['PUT', '/api/hoy/preferencias', handleCambiarPreferencias],
];
