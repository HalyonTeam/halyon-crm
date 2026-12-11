// Reportes del embudo (docs/estrategia-comercial.md, "Métricas del embudo"):
// hasta qué etapa llegan las oportunidades, por qué se pierden, qué rubros y
// canales responden, cuánto tardan en cada etapa y cómo responde el equipo.
// Todo sale del historial (tabla actividad), no de estimaciones.
import { inicioDelAnioLocal, inicioDelMesLocal } from '../lib/hora.js';
import { wsId } from '../auth.js';
import { puede, sinMontosSi } from '../services/permisos.js';
import { supabase } from '../db.js';
import { json, supaErr } from '../lib/http.js';
import { etapa as etapaDe, etapasDe, workspaceConEmbudo } from '../services/embudo.js';
import { perfilDe } from '../services/plantillas.js';
import { reporteTurnos } from '../services/reporte-turnos.js';

const DIA = 86_400_000;

function periodo(url) {
  const ahora = new Date();
  const p = url.searchParams.get('periodo') || '30d';
  let desde;
  // 10/10: el mes calendario anterior (para que Pipo compare "este mes contra el pasado")
  if (p === 'mes_anterior') {
    return { p, desde: inicioDelMesLocal(ahora, 1), hasta: new Date(inicioDelMesLocal(ahora).getTime() - 1) };
  }
  if (p === 'mes') desde = inicioDelMesLocal(ahora);
  else if (p === '90d') desde = new Date(ahora.getTime() - 90 * DIA);
  else if (p === 'anio') desde = inicioDelAnioLocal(ahora);
  else if (p === '7d') desde = new Date(ahora.getTime() - 7 * DIA);
  else desde = new Date(ahora.getTime() - 30 * DIA);
  return { p, desde, hasta: ahora };
}

/** Todas las filas de una consulta (de a 1000). */
async function todas(consulta) {
  const out = [];
  for (let desde = 0; ; desde += 1000) {
    const { data, error } = await consulta().range(desde, desde + 999);
    if (error) throw error;
    out.push(...(data ?? []));
    if (!data || data.length < 1000) return out;
  }
}

function agrupar(lista, clave) {
  const m = new Map();
  for (const x of lista) {
    const k = clave(x) ?? 'Sin dato';
    m.set(k, (m.get(k) ?? 0) + 1);
  }
  return [...m.entries()].map(([nombre, cantidad]) => ({ nombre, cantidad })).sort((a, b) => b.cantidad - a.cantidad);
}

const mediana = (xs) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

// V2: Facebook tiene su fila (antes caía en "Otro")
const ORIGEN = { whatsapp: 'WhatsApp', instagram: 'Instagram', facebook: 'Facebook', messenger: 'Facebook', landing: 'La web', email: 'Mail', referido: 'Recomendación', directo: 'Contacto directo', otro: 'Otro' };

const sinAcentos = (t) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
/** Clave para juntar zonas escritas distinto ("centro ", "Centro", "CENTRO"). */
const claveZona = (z) => (typeof z === 'string' ? sinAcentos(z.trim().replace(/\s+/g, ' ')).toLowerCase() : '');
const SIN_ZONA = 'Sin zona definida';
const NO_ES_ZONA = new Set(['', 'cualquiera', 'cualquier zona', 'indistinto', 'no sabe', '-']);

/**
 * V2: cómo se nombra cada zona: como se escribió más veces (no todo en
 * minúscula: "Villa del Lago", no "Villa del lago"). Devuelve una función
 * zona cruda → nombre, o "Sin zona definida".
 */
export function nombresDeZona(zonas) {
  const veces = new Map();
  for (const z of zonas) {
    const k = claveZona(z);
    if (NO_ES_ZONA.has(k)) continue;
    const escrita = z.trim().replace(/\s+/g, ' ');
    const m = veces.get(k) ?? new Map();
    m.set(escrita, (m.get(escrita) ?? 0) + 1);
    veces.set(k, m);
  }
  const nombre = new Map([...veces].map(([k, m]) => [k, [...m.entries()].sort((a, b) => b[1] - a[1])[0][0]]));
  return (z) => nombre.get(claveZona(z)) ?? SIN_ZONA;
}

export const handleReportes = async (_req, res, _params, url, user) => {
  // Dueños y administradores; el resto, si el dueño les dio el permiso (P49)
  if (!(await puede(user, 'reportes'))) return json(res, 403, { ok: false, error: 'Los reportes los ve el dueño o un administrador.' });
  const ws = wsId(user);
  const { p, desde, hasta } = periodo(url);
  const iso = desde.toISOString();
  const isoHasta = hasta.toISOString();
  const enPeriodo = (f) => f && new Date(f) >= desde && new Date(f) <= hasta;

  try {
    const workspace = await workspaceConEmbudo(ws);
    const perfil = perfilDe(workspace);
    const turnos = perfil.turnos ? await reporteTurnos(ws, workspace, desde, hasta) : null;
    const etapas = etapasDe(workspace);
    const abiertas = etapas.filter((e) => e.tipo === 'abierta');
    const ganada = etapas.find((e) => e.tipo === 'ganada');

    // "Todo el equipo" o una persona (rediseño 04/10): ?persona=<id de team_members>
    const pedida = url.searchParams.get('persona');
    const { data: delEquipo } = pedida ? await supabase.from('team_members').select('id').eq('workspace_id', ws).eq('id', pedida).maybeSingle() : { data: null };
    const persona = delEquipo?.id ?? null;
    const charlasDe = persona ? new Set((await todas(() => supabase.from('conversaciones').select('id').eq('workspace_id', ws).eq('asignada_a', persona))).map((c) => c.id)) : null;

    const [leadsTodos, actividad, charlasTodas, mensajesTodos, reunionesTodas, tareasTodas, equipo] = await Promise.all([
      todas(() =>
        supabase
          .from('leads')
          .select('id, stage, channel, monto, moneda, motivo_descarte, cerrada_at, created_at, assigned_to, necesidad, campos, contact:contacts(rubro, ciudad)')
          .eq('workspace_id', ws)
          .is('deleted_at', null)
          .order('created_at'),
      ),
      todas(() => supabase.from('actividad').select('lead_id, tipo, detalle, created_at, autor_nombre').eq('workspace_id', ws).in('tipo', ['etapa', 'oportunidad_creada']).order('created_at')),
      todas(() => supabase.from('conversaciones').select('id, canal, created_at, asignada_a').eq('workspace_id', ws).gte('created_at', iso).lte('created_at', isoHasta)),
      todas(() =>
        supabase.from('mensajes').select('conversacion_id, direction, sent_by, sent_at').eq('workspace_id', ws).gte('sent_at', iso).lte('sent_at', isoHasta).is('deleted_at', null).order('sent_at'),
      ),
      todas(() => supabase.from('reuniones').select('id, origen, estado, created_at, lead_id, creada_por').eq('workspace_id', ws).is('deleted_at', null).gte('created_at', iso).lte('created_at', isoHasta)),
      todas(() => supabase.from('tasks').select('id, status, completed_at, assigned_to').eq('workspace_id', ws).is('deleted_at', null).gte('completed_at', iso).lte('completed_at', isoHasta)),
      supabase.from('team_members').select('id, name, email').eq('workspace_id', ws).then((r) => r.data ?? []),
    ]);

    // Con una persona elegida: lo suyo (sus oportunidades, sus charlas, sus reuniones y sus tareas)
    const leads = persona ? leadsTodos.filter((l) => l.assigned_to === persona) : leadsTodos;
    const suyas = new Set(leads.map((l) => l.id));
    const charlas = persona ? charlasTodas.filter((c) => c.asignada_a === persona) : charlasTodas;
    const mensajes = persona ? mensajesTodos.filter((m) => charlasDe.has(m.conversacion_id)) : mensajesTodos;
    const reuniones = persona ? reunionesTodas.filter((r) => r.creada_por === persona || (r.lead_id && suyas.has(r.lead_id))) : reunionesTodas;
    const tareas = persona ? tareasTodas.filter((t) => t.assigned_to === persona) : tareasTodas;

    // ── Embudo: hasta qué etapa llegó cada oportunidad creada en el período ──
    const orden = new Map(abiertas.map((e, i) => [e.id, i]));
    const eventos = new Map();
    for (const a of actividad) {
      if (!a.lead_id) continue;
      if (!eventos.has(a.lead_id)) eventos.set(a.lead_id, []);
      eventos.get(a.lead_id).push(a);
    }
    const nuevas = leads.filter((l) => enPeriodo(l.created_at));
    const alcanzo = new Array(abiertas.length).fill(0);
    let ganadasCohorte = 0;
    for (const l of nuevas) {
      const pasos = [l.stage, ...(eventos.get(l.id) ?? []).flatMap((a) => [a.detalle?.de, a.detalle?.a, a.detalle?.etapa]).filter(Boolean)];
      let max = -1;
      let gano = false;
      for (const s of pasos) {
        const t = etapaDe(workspace, s)?.tipo;
        if (t === 'ganada') gano = true;
        if (orden.has(s)) max = Math.max(max, orden.get(s));
      }
      if (gano) {
        max = abiertas.length - 1;
        ganadasCohorte++;
      }
      for (let i = 0; i <= max; i++) alcanzo[i]++;
    }
    const embudo = abiertas.map((e, i) => ({
      id: e.id,
      nombre: e.nombre,
      cantidad: alcanzo[i],
      paso: i === 0 ? null : alcanzo[i - 1] ? Math.round((alcanzo[i] / alcanzo[i - 1]) * 100) : 0,
    }));
    if (ganada) embudo.push({ id: ganada.id, nombre: ganada.nombre, cantidad: ganadasCohorte, paso: alcanzo.at(-1) ? Math.round((ganadasCohorte / alcanzo.at(-1)) * 100) : 0 });

    // ── Cierres del período (por fecha de cierre) ──
    const cerradas = leads.filter((l) => enPeriodo(l.cerrada_at));
    const ganadas = cerradas.filter((l) => etapaDe(workspace, l.stage)?.tipo === 'ganada');
    const perdidas = cerradas.filter((l) => etapaDe(workspace, l.stage)?.tipo === 'perdida');
    const montoGanado = { ARS: 0, USD: 0 };
    // CV-162: cada moneda por su lado (ARS y USD siempre están, aunque en cero)
    for (const l of ganadas) montoGanado[l.moneda || 'ARS'] = (montoGanado[l.moneda || 'ARS'] ?? 0) + Number(l.monto || 0);
    const cicloDias = mediana(ganadas.map((l) => (new Date(l.cerrada_at) - new Date(l.created_at)) / DIA));

    // ── Tiempo en cada etapa (de los cambios de etapa del período) ──
    const tiempos = new Map();
    for (const [leadId, evs] of eventos) {
      const lead = leads.find((l) => l.id === leadId);
      if (!lead) continue;
      let entrada = new Date(lead.created_at);
      let actual = (evs.find((e) => e.tipo === 'oportunidad_creada')?.detalle?.etapa) ?? null;
      for (const e of evs.filter((x) => x.tipo === 'etapa')) {
        const de = e.detalle?.de ?? actual;
        const cuando = new Date(e.created_at);
        if (de && cuando >= desde && cuando <= hasta && orden.has(de)) {
          if (!tiempos.has(de)) tiempos.set(de, []);
          tiempos.get(de).push((cuando - entrada) / DIA);
        }
        entrada = cuando;
        actual = e.detalle?.a;
      }
    }
    const tiempoPorEtapa = abiertas.map((e) => ({ id: e.id, nombre: e.nombre, dias: mediana(tiempos.get(e.id) ?? []), casos: (tiempos.get(e.id) ?? []).length }));

    // ── Por rubro y por origen (oportunidades nuevas del período) ──
    const avanzaron = (l) => {
      const pasos = [l.stage, ...(eventos.get(l.id) ?? []).flatMap((a) => [a.detalle?.de, a.detalle?.a])];
      return pasos.some((s) => (orden.get(s) ?? -1) >= 2 || etapaDe(workspace, s)?.tipo === 'ganada');
    };
    const porGrupo = (clave) => {
      const m = new Map();
      for (const l of nuevas) {
        const k = clave(l) || 'Sin dato';
        const g = m.get(k) ?? { nombre: k, total: 0, avanzaron: 0, ganadas: 0 };
        g.total++;
        if (avanzaron(l)) g.avanzaron++;
        if (etapaDe(workspace, l.stage)?.tipo === 'ganada') g.ganadas++;
        m.set(k, g);
      }
      return [...m.values()].sort((a, b) => b.total - a.total).slice(0, 12);
    };
    const nombreIntermedia = abiertas[2]?.nombre ?? 'Interesado';

    // ── Qué genera plata (V4, Bloque 11): por origen, charlas → oportunidades → ganadas → plata ──
    const plata = new Map();
    // Cada fila lleva su canal (rediseño 04/10: el logo en "Qué genera ventas")
    const filaDe = (nombre, canal) => {
      if (!plata.has(nombre)) plata.set(nombre, { nombre, canal: ORIGEN[canal] ? canal : null, charlas: 0, oportunidades: 0, ganadas: 0, monto: 0 });
      return plata.get(nombre);
    };
    for (const c of charlas) filaDe(ORIGEN[c.canal] ?? 'Otro', c.canal).charlas++;
    for (const l of nuevas) filaDe(ORIGEN[l.channel] ?? 'Sin dato', l.channel).oportunidades++;
    for (const l of ganadas) {
      const f = filaDe(ORIGEN[l.channel] ?? 'Sin dato', l.channel);
      f.ganadas++;
      // V2: los dólares van aparte (antes quedaban afuera)
      const m = l.moneda ?? 'ARS';
      if (m === 'ARS') f.monto += Number(l.monto || 0);
      else if (m === 'USD') f.monto_usd = (f.monto_usd ?? 0) + Number(l.monto || 0);
      // CV-162: las demás monedas, cada una por su lado (no se suman con pesos ni dólares)
      else f.monto_otras = { ...(f.monto_otras ?? {}), [m]: (f.monto_otras?.[m] ?? 0) + Number(l.monto || 0) };
    }
    const plataPorOrigen = [...plata.values()].sort((a, b) => b.monto - a.monto || (b.monto_usd ?? 0) - (a.monto_usd ?? 0) || b.ganadas - a.ganadas || b.oportunidades - a.oportunidades);

    // ── Charlas: primera respuesta y quién responde ──
    const porCharla = new Map();
    for (const m of mensajes) {
      if (!porCharla.has(m.conversacion_id)) porCharla.set(m.conversacion_id, []);
      porCharla.get(m.conversacion_id).push(m);
    }
    const primeras = [];
    const primerasHumanas = [];
    for (const msgs of porCharla.values()) {
      const entrante = msgs.find((m) => m.direction === 'inbound');
      if (!entrante) continue;
      const respuesta = msgs.find((m) => m.direction === 'outbound' && m.sent_at >= entrante.sent_at);
      if (respuesta) primeras.push((new Date(respuesta.sent_at) - new Date(entrante.sent_at)) / 60000);
      const humana = msgs.find((m) => m.direction === 'outbound' && m.sent_by?.startsWith('miembro:') && m.sent_at >= entrante.sent_at);
      if (humana) primerasHumanas.push((new Date(humana.sent_at) - new Date(entrante.sent_at)) / 60000);
    }
    const nombres = new Map(equipo.map((m) => [m.id, m.name || m.email]));
    const salientes = mensajes.filter((m) => m.direction === 'outbound');
    const quien = agrupar(salientes, (m) => (m.sent_by === 'bot' ? 'Agente' : m.sent_by?.startsWith('miembro:') ? nombres.get(m.sent_by.slice(8)) ?? 'Equipo' : 'Desde el teléfono'));

    json(res, 200, await sinMontosSi(user, {
      ok: true,
      periodo: { id: p, desde: iso, hasta: hasta.toISOString() },
      persona,
      perfil: { principal: perfil.principal, ventas: perfil.ventas, turnos: perfil.turnos },
      turnos,
      resumen: {
        oportunidades_nuevas: nuevas.length,
        ganadas: ganadas.length,
        perdidas: perdidas.length,
        tasa_cierre: ganadas.length + perdidas.length ? Math.round((ganadas.length / (ganadas.length + perdidas.length)) * 100) : null,
        monto_ganado: montoGanado,
        ciclo_dias: cicloDias,
        charlas_nuevas: charlas.length,
        mensajes_recibidos: mensajes.filter((m) => m.direction === 'inbound').length,
        primera_respuesta_min: mediana(primeras),
        primera_respuesta_persona_min: mediana(primerasHumanas),
        reuniones: reuniones.length,
        reuniones_bot: reuniones.filter((r) => r.origen === 'bot').length,
        tareas_hechas: tareas.filter((t) => t.status === 'hecho').length,
      },
      embudo,
      motivos: agrupar(perdidas, (l) => l.motivo_descarte).slice(0, 8),
      tiempo_por_etapa: tiempoPorEtapa,
      por_rubro: porGrupo((l) => l.contact?.rubro),
      por_necesidad: perfil.embudo.necesidades.length ? porGrupo((l) => perfil.embudo.necesidades.find((n) => n.id === l.necesidad)?.nombre ?? null) : [],
      por_zona: perfil.embudo.campos.some((c) => c.id === 'zona') ? (() => {
        const nombre = nombresDeZona(nuevas.map((l) => l.campos?.zona).filter((z) => typeof z === 'string'));
        const filas = porGrupo((l) => nombre(l.campos?.zona));
        // "Sin zona definida", al final
        return [...filas.filter((f) => f.nombre !== SIN_ZONA), ...filas.filter((f) => f.nombre === SIN_ZONA)];
      })() : [],
      por_origen: porGrupo((l) => ORIGEN[l.channel] ?? null),
      plata_por_origen: plataPorOrigen,
      etapa_intermedia: nombreIntermedia,
      quien_responde: quien,
    }));
  } catch (err) {
    return supaErr(res, err);
  }
};

export const rutas = [['GET', '/api/reportes', handleReportes]];
