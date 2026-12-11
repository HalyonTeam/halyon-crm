// Reporte de la plantilla Turnos: cuántos turnos se dieron, cuántos no
// vinieron, cuánto se facturó a precio de lista, qué servicios se piden, qué
// tan lleno está cada uno del equipo y qué días y horarios se mueven más.
// Mira los turnos que empezaban en el período (hasta ahora) y la semana que viene.
import { supabase } from '../db.js';
import { aMinutos, configTurnos, diaDeLaSemana, diaLocal, franjas, horaLocal } from './turnos.js';

const DIA = 86_400_000;
const DIAS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
const ORIGEN = { web: 'Tu página', manual: 'Cargados por el equipo', whatsapp: 'WhatsApp', instagram: 'Instagram', email: 'Mail', imported: 'Importados' };

const pct = (a, b) => (b ? Math.round((a / b) * 100) : null);
const mediana = (xs) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

async function todos(consulta) {
  const out = [];
  for (let desde = 0; ; desde += 1000) {
    const { data, error } = await consulta().range(desde, desde + 999);
    if (error) throw error;
    out.push(...(data ?? []));
    if (!data || data.length < 1000) return out;
  }
}

/** Minutos de atención de una persona entre dos días (inclusive), según sus horarios. */
function minutosDisponibles(cfg, persona, desdeDia, hastaDia) {
  let total = 0;
  for (let t = new Date(`${desdeDia}T12:00:00Z`).getTime(); t <= new Date(`${hastaDia}T12:00:00Z`).getTime(); t += DIA) {
    const dia = new Date(t).toISOString().slice(0, 10);
    for (const [a, b] of franjas(cfg, persona, diaDeLaSemana(dia))) total += aMinutos(b) - aMinutos(a);
  }
  return total;
}

const duracion = (t) => (new Date(t.end_at) - new Date(t.start_at)) / 60_000;

/**
 * AU-49: minutos de agenda ocupada. En una clase, varios anotados ocupan el
 * mismo horario una sola vez (no se suma cada alumno como si fuera un turno).
 */
function minutosOcupados(turnos, esClase) {
  const vistas = new Set();
  let total = 0;
  for (const t of turnos) {
    if (esClase(t)) {
      const clave = `${t.service_id}|${t.start_at}`;
      if (vistas.has(clave)) continue;
      vistas.add(clave);
    }
    total += duracion(t);
  }
  return total;
}

export async function reporteTurnos(ws, workspace, desde, hasta) {
  const cfg = configTurnos(workspace);
  const semana = new Date(hasta.getTime() + 7 * DIA);
  // CV-67: en un restaurante el reporte sale de las reservas, con cada mesa en lugar del servicio
  const mesas = cfg.tipo === 'gastronomia';
  const [turnos, servicios, equipo] = mesas
    ? await Promise.all([
        todos(() =>
          supabase
            .from('reservations')
            .select('id, contact_id, resource_id, start_at, end_at, status, source, created_at, guests, contact:contacts(name, phone)')
            .eq('workspace_id', ws)
            .is('deleted_at', null)
            .lt('start_at', semana.toISOString())
            .order('start_at'),
        ).then((rs) => rs.map((r) => ({ ...r, service_id: r.resource_id, staff_member_id: null, status: r.status === 'in_progress' ? 'confirmed' : r.status }))),
        supabase.from('resources').select('id, name').eq('workspace_id', ws).eq('type', 'mesa').then((r) => (r.data ?? []).map((m) => ({ ...m, price: 0 }))),
        Promise.resolve([]),
      ])
    : await Promise.all([
        todos(() =>
          supabase
            .from('appointments')
            .select('id, contact_id, service_id, staff_member_id, start_at, end_at, status, source, cancellation_reason, created_at, precio, moneda, contact:contacts(name, phone)')
            .eq('workspace_id', ws)
            .is('deleted_at', null)
            .lt('start_at', semana.toISOString())
            .order('start_at'),
        ),
        supabase.from('services').select('id, name, price, currency, cupo').eq('workspace_id', ws).then((r) => r.data ?? []),
        supabase.from('staff_members').select('id, name, color, working_hours, active').eq('workspace_id', ws).is('deleted_at', null).then((r) => r.data ?? []),
      ]);
  const servicio = new Map(servicios.map((s) => [s.id, s]));
  const esClase = (t) => Number(servicio.get(t.service_id)?.cupo) > 1;
  // AU-48: los pesos y los dólares no se suman; los montos son en pesos y los dólares van aparte
  // AU-48 y punto 7 de la auditoría: el precio que tenía el turno (0058); el de hoy, solo si no quedó anotado
  const deLista = (t) => (t.precio != null ? { valor: Number(t.precio), moneda: t.moneda ?? 'ARS' } : { valor: Number(servicio.get(t.service_id)?.price ?? 0), moneda: servicio.get(t.service_id)?.currency ?? 'ARS' });
  const enDolares = (t) => deLista(t).moneda === 'USD';
  const precio = (t) => (enDolares(t) ? 0 : deLista(t).valor);
  const precioUsd = (t) => (enDolares(t) ? deLista(t).valor : 0);

  const enPeriodo = turnos.filter((t) => new Date(t.start_at) >= desde && new Date(t.start_at) <= hasta);
  const validos = enPeriodo.filter((t) => t.status !== 'cancelled');
  const atendidos = enPeriodo.filter((t) => t.status === 'completed');
  const noVinieron = enPeriodo.filter((t) => t.status === 'no_show');
  const cancelados = enPeriodo.filter((t) => t.status === 'cancelled');
  const facturado = atendidos.reduce((s, t) => s + precio(t), 0);
  const facturadoUsd = atendidos.reduce((s, t) => s + precioUsd(t), 0);
  const perdido = noVinieron.reduce((s, t) => s + precio(t), 0);

  // Clientes: nuevos (su primer turno fue en el período) y los que vuelven
  const primero = new Map();
  for (const t of turnos) if (t.contact_id && t.status !== 'cancelled' && !primero.has(t.contact_id)) primero.set(t.contact_id, new Date(t.start_at));
  const clientesPeriodo = new Set(validos.map((t) => t.contact_id).filter(Boolean));
  const nuevos = [...clientesPeriodo].filter((c) => primero.get(c) >= desde).length;
  const porCliente = new Map();
  for (const t of validos) if (t.contact_id) porCliente.set(t.contact_id, (porCliente.get(t.contact_id) ?? 0) + 1);

  // Servicios
  const porServicio = new Map();
  for (const t of validos) {
    const s = servicio.get(t.service_id);
    const g = porServicio.get(t.service_id) ?? { nombre: s?.name ?? 'Sin servicio', turnos: 0, facturado: 0, ...(mesas ? { personas: 0 } : {}) };
    g.turnos++;
    if (t.status === 'completed') g.facturado += precio(t);
    // M3: en mesas se cuentan las personas (cubiertos), no la plata
    if (mesas) g.personas += Number(t.guests) || 1;
    porServicio.set(t.service_id, g);
  }

  // Equipo: turnos, facturado y ocupación (minutos con turno / minutos de atención)
  const desdeDia = diaLocal(desde);
  const hastaDia = diaLocal(hasta);
  const personas = equipo.filter((p) => p.active || validos.some((t) => t.staff_member_id === p.id));
  const porPersonaTodos = personas.map((p) => {
    const suyos = validos.filter((t) => t.staff_member_id === p.id);
    const disponibles = minutosDisponibles(cfg, p, desdeDia, hastaDia);
    const ocupados = minutosOcupados(suyos, esClase);
    return {
      id: p.id,
      nombre: p.name,
      color: p.color,
      turnos: suyos.length,
      atendidos: suyos.filter((t) => t.status === 'completed').length,
      no_vinieron: suyos.filter((t) => t.status === 'no_show').length,
      facturado: suyos.filter((t) => t.status === 'completed').reduce((s, t) => s + precio(t), 0),
      ocupacion: disponibles ? Math.min(100, Math.round((ocupados / disponibles) * 100)) : null,
    };
  });
  // C2: en clases, "Equipo" cuenta por profe de la clase; si ninguna tiene profe, no se muestra (antes, todo en cero)
  const porPersona = cfg.tipo === 'clases' ? porPersonaTodos.filter((p) => p.turnos > 0) : porPersonaTodos;
  const dispTotal = personas.length
    ? personas.reduce((s, p) => s + minutosDisponibles(cfg, p, desdeDia, hastaDia), 0)
    : minutosDisponibles(cfg, null, desdeDia, hastaDia);
  const ocupTotal = minutosOcupados(validos, esClase);
  // AU-49: qué tan llenas estuvieron las clases (anotados / lugares), en promedio
  const sesiones = new Map();
  for (const t of validos.filter(esClase)) {
    const clave = `${t.service_id}|${t.start_at}`;
    sesiones.set(clave, { cupo: Number(servicio.get(t.service_id)?.cupo), anotados: (sesiones.get(clave)?.anotados ?? 0) + 1 });
  }
  const llenado = sesiones.size ? Math.round(([...sesiones.values()].reduce((s, x) => s + Math.min(1, x.anotados / x.cupo), 0) / sesiones.size) * 100) : null;

  // Días y horarios
  const porDia = DIAS.map((nombre, i) => ({ nombre, turnos: validos.filter((t) => diaDeLaSemana(diaLocal(t.start_at)) === i).length }));
  const horas = new Map();
  for (const t of validos) {
    const h = Number(horaLocal(t.start_at).slice(0, 2));
    horas.set(h, (horas.get(h) ?? 0) + 1);
  }
  const porHora = [...horas.entries()].sort((a, b) => a[0] - b[0]).map(([h, turnos]) => ({ hora: `${String(h).padStart(2, '0')}:00`, turnos }));

  // Origen y anticipación
  const origen = new Map();
  for (const t of validos) {
    const k = ORIGEN[t.source] ?? 'Otro';
    origen.set(k, (origen.get(k) ?? 0) + 1);
  }
  const anticipacion = mediana(validos.map((t) => (new Date(t.start_at) - new Date(t.created_at)) / DIA).filter((d) => d >= 0));

  // Motivos de cancelación
  const motivos = new Map();
  for (const t of cancelados) {
    const k = t.cancellation_reason?.trim() || 'Sin motivo';
    motivos.set(k, (motivos.get(k) ?? 0) + 1);
  }

  // La semana que viene
  const proximos = turnos.filter((t) => new Date(t.start_at) > hasta && t.status !== 'cancelled' && t.status !== 'no_show');
  const mananaDia = diaLocal(new Date(hasta.getTime() + DIA));
  const semanaDia = diaLocal(semana);
  const dispSemana = personas.length
    ? personas.filter((p) => p.active).reduce((s, p) => s + minutosDisponibles(cfg, p, mananaDia, semanaDia), 0)
    : minutosDisponibles(cfg, null, mananaDia, semanaDia);

  // Para recuperar: venían seguido (2 turnos o más) y hace bastante que no
  // vienen (más de 30 días, o 1,5 veces lo que tardaban en volver), sin turno
  // sacado para adelante.
  const porContacto = new Map();
  for (const t of turnos) {
    if (!t.contact_id) continue;
    const c = porContacto.get(t.contact_id) ?? { atendidos: [], futuro: false, contacto: t.contact, servicio: null };
    if (t.status === 'completed' && new Date(t.start_at) <= hasta) {
      c.atendidos.push(new Date(t.start_at).getTime());
      c.servicio = servicio.get(t.service_id)?.name ?? c.servicio;
    }
    if (new Date(t.start_at) > hasta && !['cancelled', 'no_show'].includes(t.status)) c.futuro = true;
    porContacto.set(t.contact_id, c);
  }
  const recuperar = [];
  for (const [id, c] of porContacto) {
    if (c.futuro || c.atendidos.length < 2) continue;
    const orden = c.atendidos.sort((a, b) => a - b);
    const ultima = orden.at(-1);
    const cada = (ultima - orden[0]) / (orden.length - 1) / DIA;
    const hace = (hasta.getTime() - ultima) / DIA;
    if (hace < Math.max(30, cada * 1.5)) continue;
    recuperar.push({ id, nombre: c.contacto?.name ?? 'Cliente', telefono: c.contacto?.phone ?? null, visitas: orden.length, ultima: new Date(ultima).toISOString(), dias: Math.round(hace), servicio: c.servicio });
  }
  recuperar.sort((a, b) => b.visitas - a.visitas || b.dias - a.dias);

  // M3: en un restaurante no hay precio por reserva: sin facturado ni ticket; cuentan las personas
  const personasDe = (lista) => lista.reduce((s, t) => s + (Number(t.guests) || 1), 0);
  const sinPlata = mesas ? { facturado: null, facturado_usd: null, perdido_por_ausencias: null, ticket_promedio: null } : {};
  return {
    recuperar: recuperar.slice(0, 12),
    resumen: {
      turnos: validos.length,
      ...(mesas ? { personas: personasDe(validos), personas_vinieron: personasDe(atendidos) } : {}),
      atendidos: atendidos.length,
      no_vinieron: noVinieron.length,
      ausentismo: pct(noVinieron.length, atendidos.length + noVinieron.length),
      cancelados: cancelados.length,
      facturado,
      facturado_usd: facturadoUsd,
      perdido_por_ausencias: perdido,
      // El ticket promedio en pesos, sobre los turnos en pesos
      ticket_promedio: atendidos.filter((t) => !enDolares(t)).length ? Math.round(facturado / atendidos.filter((t) => !enDolares(t)).length) : null,
      clientes: clientesPeriodo.size,
      clientes_nuevos: nuevos,
      vuelven: pct([...porCliente.values()].filter((n) => n > 1).length, porCliente.size),
      ocupacion: dispTotal ? Math.min(100, Math.round((ocupTotal / dispTotal) * 100)) : null,
      llenado_clases: llenado,
      reservados_online: pct(validos.filter((t) => t.source === 'web').length, validos.length),
      anticipacion_dias: anticipacion === null ? null : Math.round(anticipacion * 10) / 10,
      ...sinPlata,
    },
    proximos: {
      turnos: proximos.length,
      ocupacion: dispSemana ? Math.min(100, Math.round((minutosOcupados(proximos, esClase) / dispSemana) * 100)) : null,
      para_confirmar: proximos.filter((t) => t.status === 'pending_confirmation' || t.status === 'requested').length,
    },
    por_servicio: [...porServicio.values()].map((x) => (mesas ? { ...x, facturado: null } : x)).sort((a, b) => b.turnos - a.turnos),
    por_persona: porPersona.sort((a, b) => b.turnos - a.turnos),
    por_dia: porDia.filter((d) => d.turnos > 0 || d.nombre !== 'Domingo'),
    por_hora: porHora,
    por_origen: [...origen.entries()].map(([nombre, cantidad]) => ({ nombre, cantidad })).sort((a, b) => b.cantidad - a.cantidad),
    motivos_cancelacion: [...motivos.entries()].map(([nombre, cantidad]) => ({ nombre, cantidad })).sort((a, b) => b.cantidad - a.cantidad).slice(0, 6),
  };
}
