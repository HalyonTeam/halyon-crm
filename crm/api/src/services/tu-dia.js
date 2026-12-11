// CV-72 · "Tu día": la franja del día entero que encabeza Hoy, con lo que
// corresponde a cada rubro:
//   - turnos de a uno: una fila por profesional, cada turno un bloque y los
//     huecos libres para ofrecer;
//   - clases: cada clase con sus lugares ("Yoga 6/10");
//   - restaurante: la ocupación de mesas por media hora, como una curva;
//   - ventas e inmobiliaria: las reuniones (o visitas) del día.
// Y la plata (solo para quien la puede ver: lo decide routes/hoy.js, que la
// saca entera de la respuesta si no corresponde).
import { supabase } from '../db.js';
import { aMinutos, cerradoEl, clasesDelDia, configTurnos, diaCerrado, diaDeLaSemana, diaLocal, equipoActivo, franjas, horaLocal, instante, normalizarHorarios, OCUPAN } from './turnos.js';
import { OCUPAN_MESA, zonaDe } from './salon.js';
import { todas } from '../lib/consultas.js';

const MIN = 60_000;
const DIAS = ['domingos', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábados'];
const DIA_MS = 86_400_000;

/** Estados de un turno que se dibujan en el día (los cancelados no). */
const SE_VEN = [...OCUPAN, 'completed', 'no_show'];

/** Minutos del día (hora del negocio) de una fecha. */
const minutoDelDia = (fecha) => aMinutos(horaLocal(fecha));

/** Junta intervalos [ini, fin] (en minutos) que se pisan. */
function juntar(intervalos) {
  const s = intervalos.filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0]);
  const out = [];
  for (const [a, b] of s) {
    const u = out.at(-1);
    if (u && a <= u[1]) u[1] = Math.max(u[1], b);
    else out.push([a, b]);
  }
  return out;
}

/** Lo que queda de las franjas después de sacar lo ocupado. */
function restar(franjasMin, ocupados) {
  const libres = [];
  const occ = juntar(ocupados);
  for (const [a, b] of franjasMin) {
    let desde = a;
    for (const [x, y] of occ) {
      if (y <= desde || x >= b) continue;
      if (x > desde) libres.push([desde, x]);
      desde = Math.max(desde, y);
    }
    if (desde < b) libres.push([desde, b]);
  }
  return libres;
}

/** Minutos que se pisan entre dos listas de intervalos. */
function solapado(a, b) {
  let total = 0;
  for (const [x1, y1] of juntar(a)) for (const [x2, y2] of juntar(b)) total += Math.max(0, Math.min(y1, y2) - Math.max(x1, x2));
  return total;
}

/** Desde y hasta (horas enteras, en minutos) que se dibujan: lo que abre y lo que hay agendado. */
function rango(minutos, porDefecto = [9 * 60, 18 * 60]) {
  const ok = minutos.filter((m) => Number.isFinite(m));
  const desde = ok.length ? Math.min(...ok) : porDefecto[0];
  const hasta = ok.length ? Math.max(...ok) : porDefecto[1];
  const d = Math.max(0, Math.floor(desde / 60) * 60);
  let h = Math.min(24 * 60, Math.ceil(hasta / 60) * 60);
  if (h - d < 4 * 60) h = Math.min(24 * 60, d + 4 * 60);
  return { desde: d, hasta: h };
}

/** El precio de lista de un turno en pesos (los dólares no se suman: AU-48). */
function pesosDe(t) {
  const valor = t.precio != null ? Number(t.precio) : Number(t.service?.price ?? 0);
  const moneda = t.precio != null ? (t.moneda ?? 'ARS') : (t.service?.currency ?? 'ARS');
  return moneda === 'USD' ? 0 : valor || 0;
}

const nombreDe = (t) => t.a_nombre_de || t.contact?.name || t.contact_name_snapshot || 'Sin nombre';

/**
 * Turnos de a uno: una fila por profesional (o una sola si atiende una
 * persona), con los bloques, los huecos para ofrecer (desde ahora) y cuánto
 * del día está ocupado.
 */
async function diaDeTurnos({ ws, empresa, dia, ahora, mio }) {
  const cfg = configTurnos(empresa);
  const desdeIso = instante(dia, 0).toISOString();
  const hastaIso = instante(dia, 24 * 60).toISOString();
  let q = supabase
    .from('appointments')
    .select('id, start_at, end_at, status, a_nombre_de, contact_name_snapshot, staff_member_id, precio, moneda, service:services(name, duration_minutes, price, currency, cupo), contact:contacts(name)')
    .eq('workspace_id', ws)
    .is('deleted_at', null)
    .in('status', SE_VEN)
    .gte('start_at', desdeIso)
    .lt('start_at', hastaIso)
    .order('start_at');
  if (mio) q = q.or(`staff_member_id.eq.${mio},staff_member_id.is.null`);
  const [{ data: turnosData, error }, equipo, { data: servicios }] = await Promise.all([
    q,
    equipoActivo(ws),
    supabase.from('services').select('duration_minutes, cupo').eq('workspace_id', ws).eq('active', true).is('deleted_at', null),
  ]);
  if (error) throw error;
  // Las clases no van acá (las dibuja diaDeClases)
  const turnos = (turnosData ?? []).filter((t) => !(Number(t.service?.cupo) > 1));
  const cerrado = cerradoEl(cfg, dia);
  const dow = diaDeLaSemana(dia);
  // El hueco más chico que vale la pena ofrecer: el servicio más corto (30 min si no hay)
  const durs = (servicios ?? []).filter((s) => !(Number(s.cupo) > 1)).map((s) => Number(s.duration_minutes)).filter((n) => n > 0);
  const minimo = durs.length ? Math.min(...durs) : 30;
  const ahoraMin = dia === diaLocal(ahora) ? minutoDelDia(ahora) : dia < diaLocal(ahora) ? 24 * 60 : 0;

  // Una fila por profesional si son varios; los turnos sin nadie (o de alguien que ya no está) van en "Sin asignar"
  const personas = mio ? equipo.filter((p) => p.id === mio) : equipo;
  const filasBase =
    personas.length > 1 || mio
      ? personas.map((p) => ({ id: p.id, nombre: p.name, color: p.color ?? null, detalle: p.descripcion ?? null, persona: p }))
      : [{ id: personas[0]?.id ?? null, nombre: null, color: null, detalle: null, persona: personas[0] ?? null }];
  const deFila = (f) =>
    filasBase.length === 1 && !mio
      ? turnos
      : f.id
        ? turnos.filter((t) => t.staff_member_id === f.id)
        : turnos.filter((t) => !t.staff_member_id || !filasBase.some((x) => x.id === t.staff_member_id));
  const sinAsignar = filasBase.length > 1 || mio ? turnos.filter((t) => !t.staff_member_id || !filasBase.some((x) => x.id === t.staff_member_id)) : [];
  const filas = [...filasBase, ...(sinAsignar.length ? [{ id: null, nombre: 'Sin asignar', color: null, persona: null, sinHorario: true }] : [])];

  let abiertos = 0;
  let ocupados = 0;
  let huecosFuturos = 0;
  let minutosLibres = 0;
  const todosLosMinutos = [];
  const salida = filas.map((f) => {
    const suyos = f.sinHorario ? sinAsignar : deFila(f);
    const franjasMin = cerrado || f.sinHorario ? [] : franjas(cfg, f.persona, dow).map(([a, b]) => [aMinutos(a), aMinutos(b)]);
    const ocup = suyos.map((t) => [minutoDelDia(t.start_at), Math.min(24 * 60, minutoDelDia(t.start_at) + Math.round((new Date(t.end_at) - new Date(t.start_at)) / MIN))]);
    abiertos += franjasMin.reduce((s, [a, b]) => s + b - a, 0);
    ocupados += solapado(franjasMin, ocup);
    // Huecos: lo libre de aquí en adelante, que alcance para el servicio más corto
    const huecos = restar(franjasMin, ocup)
      .map(([a, b]) => [Math.max(a, Math.ceil(ahoraMin / 5) * 5), b])
      .filter(([a, b]) => b - a >= minimo)
      .map(([a, b]) => ({ inicio: instante(dia, a).toISOString(), fin: instante(dia, b).toISOString(), minutos: b - a }));
    huecosFuturos += huecos.length;
    minutosLibres += huecos.reduce((s, h) => s + h.minutos, 0);
    for (const [a, b] of franjasMin) todosLosMinutos.push(a, b);
    for (const [a, b] of ocup) todosLosMinutos.push(a, b);
    return {
      id: f.id,
      nombre: f.nombre,
      color: f.color,
      // Lo que hace (Estilista, Manicuría): va debajo del nombre en la grilla de Hoy
      detalle: f.detalle ?? null,
      franjas: franjasMin,
      bloques: suyos.map((t) => ({
        id: t.id,
        inicio: t.start_at,
        fin: t.end_at,
        estado: t.status,
        titulo: nombreDe(t),
        detalle: t.service?.name ?? null,
      })),
      huecos,
    };
  });

  // Un día sin horario de atención (el domingo, por ejemplo) y sin turnos: se dice, no se dibuja vacío
  const sinHorario = !cerrado && !turnos.length && salida.every((f) => !f.franjas.length);
  return {
    tu_dia: {
      tipo: 'turnos',
      dia,
      ...rango(todosLosMinutos),
      // T3: el mismo texto en todos lados ("Los domingos no abre")
      cerrado: cerrado ? cerrado.motivo || 'Cerrado' : sinHorario ? diaCerrado(cfg, dia)?.motivo ?? `Los ${DIAS[dow]} no abre` : null,
      filas: salida,
      resumen: {
        cantidad: turnos.length,
        ocupacion: abiertos ? Math.min(100, Math.round((ocupados / abiertos) * 100)) : null,
        huecos: huecosFuturos,
        minutos_libres: minutosLibres,
        no_vinieron: turnos.filter((t) => t.status === 'no_show').length,
        por_confirmar: turnos.filter((t) => OCUPAN.includes(t.status) && t.status !== 'confirmed').length,
      },
    },
    // Lo que entra hoy a precio de lista: los turnos del día que no son ausencias
    plataHoy: turnos.filter((t) => t.status !== 'no_show').reduce((s, t) => s + pesosDe(t), 0),
  };
}

/** Clases: cada clase del día con sus anotados y su cupo. */
async function diaDeClases({ ws, empresa, dia, ahora }) {
  const cfg = configTurnos(empresa);
  const { data: servicios } = await supabase
    .from('services')
    .select('id, name, duration_minutes, price, currency, color, active, cupo, horarios_fijos')
    .eq('workspace_id', ws)
    .is('deleted_at', null);
  const cerrado = cerradoEl(cfg, dia);
  const clases = cerrado ? [] : await clasesDelDia({ ws, cfg, servicios: servicios ?? [], dia });
  const precio = new Map((servicios ?? []).map((s) => [s.id, s.currency === 'USD' ? 0 : Number(s.price ?? 0)]));
  const vivas = clases.filter((c) => !c.sesion);
  const anotadosDe = (c) => c.turnos.length + c.fijos.length;
  const minutos = clases.flatMap((c) => [minutoDelDia(c.inicio), minutoDelDia(c.inicio) + Math.round((new Date(c.fin) - new Date(c.inicio)) / MIN)]);
  const cupoTotal = vivas.reduce((s, c) => s + Number(c.cupo || 0), 0);
  const anotados = vivas.reduce((s, c) => s + anotadosDe(c), 0);
  const futuras = vivas.filter((c) => new Date(c.fin) > ahora);
  return {
    tu_dia: {
      tipo: 'clases',
      dia,
      ...rango(minutos),
      cerrado: cerrado ? cerrado.motivo || 'Cerrado' : null,
      filas: [
        {
          id: null,
          nombre: null,
          color: null,
          franjas: [],
          bloques: clases.map((c) => ({
            id: `${c.servicio_id}|${c.inicio}`,
            inicio: c.inicio,
            fin: c.fin,
            estado: c.sesion ? (c.sesion.estado === 'cancelada' ? 'cancelada' : 'movida') : 'clase',
            titulo: c.nombre,
            detalle: null,
            anotados: anotadosDe(c),
            cupo: Number(c.cupo || 0),
          })),
          huecos: [],
        },
      ],
      resumen: {
        cantidad: vivas.length,
        ocupacion: cupoTotal ? Math.min(100, Math.round((anotados / cupoTotal) * 100)) : null,
        anotados,
        lugares_libres: futuras.reduce((s, c) => s + Math.max(0, Number(c.lugares || 0)), 0),
        llenas: vivas.filter((c) => Number(c.lugares) <= 0).length,
      },
    },
    // Las clases sueltas a precio de lista (los fijos pagan su plan aparte)
    plataHoy: vivas.reduce((s, c) => s + c.turnos.length * (precio.get(c.servicio_id) ?? 0), 0),
  };
}

/** Restaurante: cuántas mesas y personas hay en cada media hora del día. */
async function diaDeMesas({ ws, empresa, dia }) {
  const cfg = configTurnos(empresa);
  const [{ data: reservas, error }, { count: mesasTotal }] = await Promise.all([
    supabase
      .from('reservations')
      .select('id, start_at, end_at, status, guests, resource_id')
      .eq('workspace_id', ws)
      .is('deleted_at', null)
      .neq('status', 'cancelled')
      .gte('start_at', instante(dia, 0).toISOString())
      .lt('start_at', instante(dia, 24 * 60).toISOString()),
    supabase.from('resources').select('id', { count: 'exact', head: true }).eq('workspace_id', ws).eq('type', 'mesa').eq('active', true),
  ]);
  if (error) throw error;
  const cerrado = cerradoEl(cfg, dia);
  const rs = (reservas ?? []).filter((r) => r.status !== 'no_show');
  const iv = rs.map((r) => ({ a: minutoDelDia(r.start_at), b: Math.min(24 * 60, minutoDelDia(r.start_at) + Math.round((new Date(r.end_at) - new Date(r.start_at)) / MIN)), r }));
  const franjasMin = cerrado ? [] : (cfg.horarios[diaDeLaSemana(dia)] ?? []).map(([a, b]) => [aMinutos(a), aMinutos(b)]);
  const { desde, hasta } = rango([...franjasMin.flat(), ...iv.flatMap((x) => [x.a, x.b])], [12 * 60, 24 * 60]);
  const curva = [];
  for (let m = desde; m < hasta; m += 30) {
    const ahi = iv.filter((x) => x.a < m + 30 && x.b > m);
    curva.push({
      minuto: m,
      mesas: new Set(ahi.map((x) => x.r.resource_id ?? x.r.id)).size,
      personas: ahi.reduce((s, x) => s + Number(x.r.guests || 0), 0),
    });
  }
  const pico = curva.reduce((p, x) => (!p || x.mesas > p.mesas ? x : p), null);
  return {
    tu_dia: {
      tipo: 'mesas',
      dia,
      desde,
      hasta,
      // T3: un día sin horario y sin reservas está cerrado ("Los lunes no abre"), no vacío
      cerrado: cerrado ? cerrado.motivo || 'Cerrado' : !rs.length ? diaCerrado(cfg, dia)?.motivo ?? null : null,
      franjas: franjasMin,
      mesas_total: mesasTotal ?? 0,
      curva,
      filas: [],
      resumen: {
        cantidad: rs.length,
        personas: rs.reduce((s, r) => s + Number(r.guests || 0), 0),
        pico: pico && pico.mesas > 0 ? { minuto: pico.minuto, mesas: pico.mesas } : null,
        ocupacion: mesasTotal && pico ? Math.min(100, Math.round((pico.mesas / mesasTotal) * 100)) : null,
        por_confirmar: rs.filter((r) => r.status === 'requested').length,
      },
    },
    plataHoy: null,
  };
}

/** Ventas e inmobiliaria: las reuniones (o visitas) de hoy, en el horario del negocio. */
async function diaDeAgenda({ ws, empresa, dia }) {
  const { data, error } = await supabase
    .from('reuniones')
    .select('id, titulo, inicio, fin, estado, lead_id, contact:contacts(name, company)')
    .eq('workspace_id', ws)
    .is('deleted_at', null)
    .neq('estado', 'cancelada')
    .gte('inicio', instante(dia, 0).toISOString())
    .lt('inicio', instante(dia, 24 * 60).toISOString())
    .order('inicio');
  if (error) throw error;
  const reuniones = data ?? [];
  const horarios = normalizarHorarios(empresa?.config?.negocio?.horarios);
  const franjasMin = (horarios?.[diaDeLaSemana(dia)] ?? []).map(([a, b]) => [aMinutos(a), aMinutos(b)]);
  const minutos = [...franjasMin.flat(), ...reuniones.flatMap((r) => [minutoDelDia(r.inicio), minutoDelDia(r.fin)])];
  return {
    tu_dia: {
      tipo: 'agenda',
      dia,
      ...rango(minutos),
      cerrado: null,
      filas: [
        {
          id: null,
          nombre: null,
          color: null,
          franjas: franjasMin,
          bloques: reuniones.map((r) => ({
            id: r.id,
            inicio: r.inicio,
            fin: r.fin,
            estado: 'reunion',
            titulo: r.titulo,
            detalle: [r.contact?.name, r.contact?.company].filter(Boolean).join(' · ') || null,
          })),
          huecos: [],
        },
      ],
      resumen: { cantidad: reuniones.length },
    },
    leadsDeHoy: [...new Set(reuniones.map((r) => r.lead_id).filter(Boolean))],
  };
}

/** Los 7 días que terminan hoy (AAAA-MM-DD), del más viejo al de hoy. */
function semanaHastaHoy(hoy) {
  const base = new Date(`${hoy}T12:00:00Z`).getTime();
  return Array.from({ length: 7 }, (_, i) => new Date(base - (6 - i) * DIA_MS).toISOString().slice(0, 10));
}

/** La plata de la semana en un negocio de turnos o clases: lo facturado por día, lo que no entró por ausencias y la semana anterior. */
async function plataDeTurnos({ ws, hoy, mio }) {
  const dias = semanaHastaHoy(hoy);
  const desde = instante(dias[0], 0);
  const antes = new Date(desde.getTime() - 7 * DIA_MS);
  const hasta = instante(hoy, 24 * 60);
  // 05/10: de a 1.000 (Supabase cortaba en 1.000 sin avisar)
  const { data, error } = await todas(
    () => {
      const q = supabase
        .from('appointments')
        .select('start_at, status, precio, moneda, service:services(price, currency)')
        .eq('workspace_id', ws)
        .is('deleted_at', null)
        .in('status', ['completed', 'no_show'])
        .gte('start_at', antes.toISOString())
        .lt('start_at', hasta.toISOString())
        .order('start_at')
        .order('id');
      return mio ? q.or(`staff_member_id.eq.${mio},staff_member_id.is.null`) : q;
    },
    { tope: 20000 },
  );
  if (error) throw error;
  const porDia = new Map(dias.map((d) => [d, 0]));
  let facturado = 0;
  let perdido = 0;
  let anterior = 0;
  for (const t of data ?? []) {
    const d = diaLocal(t.start_at);
    const valor = pesosDe(t);
    if (new Date(t.start_at) < desde) {
      if (t.status === 'completed') anterior += valor;
      continue;
    }
    if (t.status === 'completed') {
      facturado += valor;
      porDia.set(d, (porDia.get(d) ?? 0) + valor);
    } else perdido += valor;
  }
  return { facturado, perdido_por_ausencias: perdido, semana_anterior: anterior, dias: dias.map((d) => ({ dia: d, valor: porDia.get(d) ?? 0 })) };
}

/**
 * La plata de la semana en un negocio que vende: lo ganado por día, la semana
 * anterior y lo que está en juego en las reuniones de hoy. Los pesos y los
 * dólares no se suman (AU-48): se muestra la moneda en la que trabaja el
 * negocio (una inmobiliaria suele trabajar en dólares).
 */
async function plataDeVentas({ ws, hoy, idsGanada, leadsDeHoy, mioONadie }) {
  const dias = semanaHastaHoy(hoy);
  const desde = instante(dias[0], 0);
  const antes = new Date(desde.getTime() - 7 * DIA_MS);
  const [{ data, error }, enJuego] = await Promise.all([
    mioONadie(
      supabase.from('leads').select('monto, moneda, cerrada_at, assigned_to').eq('workspace_id', ws).is('deleted_at', null).in('stage', idsGanada).gte('cerrada_at', antes.toISOString()).limit(5000),
      'assigned_to',
    ),
    leadsDeHoy.length ? supabase.from('leads').select('monto, moneda').eq('workspace_id', ws).is('deleted_at', null).in('id', leadsDeHoy) : Promise.resolve({ data: [] }),
  ]);
  if (error) throw error;
  const deLaMoneda = (moneda) => {
    const valor = (l) => ((l.moneda ?? 'ARS') === moneda ? Number(l.monto || 0) : 0);
    const porDia = new Map(dias.map((d) => [d, 0]));
    let ganado = 0;
    let anterior = 0;
    for (const l of data ?? []) {
      if (new Date(l.cerrada_at) < desde) {
        anterior += valor(l);
        continue;
      }
      ganado += valor(l);
      const d = diaLocal(l.cerrada_at);
      if (porDia.has(d)) porDia.set(d, porDia.get(d) + valor(l));
    }
    const juego = (enJuego.data ?? []).reduce((s, l) => s + valor(l), 0);
    return { moneda, hoy: { en_juego: juego }, semana: { ganado, semana_anterior: anterior, dias: dias.map((d) => ({ dia: d, valor: porDia.get(d) ?? 0 })) }, total: ganado + anterior + juego };
  };
  const pesos = deLaMoneda('ARS');
  const dolares = deLaMoneda('USD');
  const { total: _t, ...elegida } = dolares.total > pesos.total ? dolares : pesos;
  return elegida;
}

/**
 * Restaurante, para el calendario de Reservas (04/10): una fila por mesa (con
 * su zona en `grupo`), cada reserva un bloque y lo libre que alcanza para una
 * reserva (una hora). Las que no tienen mesa van en "Sin mesa".
 */
async function mesasDelDia({ ws, empresa, dia, ahora }) {
  const cfg = configTurnos(empresa);
  const [{ data: mesas, error: e1 }, { data: reservas, error: e2 }] = await Promise.all([
    supabase.from('resources').select('id, name, capacity, metadata, display_order').eq('workspace_id', ws).eq('type', 'mesa').eq('active', true).is('deleted_at', null).order('display_order').order('name'),
    supabase
      .from('reservations')
      .select('id, resource_id, start_at, end_at, status, guests, contact_name, a_nombre_de, contact:contacts(name)')
      .eq('workspace_id', ws)
      .is('deleted_at', null)
      .neq('status', 'cancelled')
      .gte('start_at', instante(dia, 0).toISOString())
      .lt('start_at', instante(dia, 24 * 60).toISOString())
      .order('start_at'),
  ]);
  if (e1) throw e1;
  if (e2) throw e2;
  const cerrado = cerradoEl(cfg, dia);
  const franjasMin = cerrado ? [] : (cfg.horarios[diaDeLaSemana(dia)] ?? []).map(([a, b]) => [aMinutos(a), aMinutos(b)]);
  const ahoraMin = dia === diaLocal(ahora) ? minutoDelDia(ahora) : dia < diaLocal(ahora) ? 24 * 60 : 0;
  const rs = reservas ?? [];
  const lista = mesas ?? [];
  const nombre = (r) => r.a_nombre_de || r.contact?.name || r.contact_name || 'Sin nombre';
  const tramo = (r) => [minutoDelDia(r.start_at), Math.min(24 * 60, minutoDelDia(r.start_at) + Math.round((new Date(r.end_at) - new Date(r.start_at)) / MIN))];
  const todos = [...franjasMin.flat()];
  const fila = (m, suyas) => {
    // Lo que no vino deja la mesa libre
    const ocup = suyas.filter((r) => OCUPAN_MESA.includes(r.status) || r.status === 'completed').map(tramo);
    for (const [a, b] of suyas.map(tramo)) todos.push(a, b);
    const huecos = m
      ? restar(franjasMin, ocup)
          .map(([a, b]) => [Math.max(a, Math.ceil(ahoraMin / 5) * 5), b])
          .filter(([a, b]) => b - a >= 60)
          .map(([a, b]) => ({ inicio: instante(dia, a).toISOString(), fin: instante(dia, b).toISOString(), minutos: b - a }))
      : [];
    return {
      id: m?.id ?? null,
      nombre: m ? m.name : 'Sin mesa',
      color: null,
      detalle: m?.capacity ? `${m.capacity} personas` : null,
      grupo: m ? zonaDe(m) : 'Sin mesa',
      franjas: m ? franjasMin : [],
      bloques: suyas.map((r) => ({ id: r.id, inicio: r.start_at, fin: r.end_at, estado: r.status, titulo: nombre(r), detalle: `${r.guests} ${Number(r.guests) === 1 ? 'persona' : 'personas'}` })),
      huecos,
    };
  };
  const filas = lista.map((m) => fila(m, rs.filter((r) => r.resource_id === m.id)));
  const sinMesa = rs.filter((r) => !r.resource_id || !lista.some((m) => m.id === r.resource_id));
  if (sinMesa.length) filas.push(fila(null, sinMesa));
  const vivas = rs.filter((r) => r.status !== 'no_show');
  return {
    tipo: 'mesas',
    dia,
    ...rango(todos, [12 * 60, 24 * 60]),
    cerrado: cerrado ? cerrado.motivo || 'Cerrado' : null,
    franjas: franjasMin,
    mesas_total: lista.length,
    filas,
    resumen: {
      cantidad: vivas.length,
      personas: vivas.reduce((s, r) => s + Number(r.guests || 0), 0),
      por_confirmar: vivas.filter((r) => r.status === 'requested').length,
    },
  };
}

/**
 * El calendario de la pantalla de Turnos, Clases o Reservas para cualquier
 * día (04/10, Maxi: "el mismo calendario que Hoy"). Turnos: una fila por
 * profesional; clases: una fila por tipo de clase; restaurante: una por mesa.
 */
export async function calendarioDelDia({ ws, empresa, perfil, dia, ahora = new Date(), mio = null }) {
  if (perfil.tipoNegocio === 'gastronomia') return mesasDelDia({ ws, empresa, dia, ahora });
  if (perfil.tipoNegocio === 'clases') {
    const { tu_dia } = await diaDeClases({ ws, empresa, dia, ahora });
    const porClase = new Map();
    for (const b of tu_dia.filas[0]?.bloques ?? []) {
      const clave = b.id.split('|')[0];
      if (!porClase.has(clave)) porClase.set(clave, { id: clave, nombre: b.titulo, color: null, detalle: null, franjas: [], bloques: [], huecos: [] });
      porClase.get(clave).bloques.push(b);
    }
    return { ...tu_dia, filas: [...porClase.values()].sort((a, b) => a.bloques[0].inicio.localeCompare(b.bloques[0].inicio)) };
  }
  return (await diaDeTurnos({ ws, empresa, dia, ahora, mio })).tu_dia;
}

/**
 * Tu día y la plata de Hoy. `perfil` sale de perfilDe(empresa); `mio` es la
 * ficha de quien atiende si pidió "lo mío" (null = todo el equipo).
 * Devuelve { tu_dia, plata } (plata = null si el rubro no tiene plata para mostrar).
 */
export async function calcularTuDia({ ws, empresa, perfil, ahora = new Date(), mio = null, idsGanada = [], mioONadie = (q) => q }) {
  const hoy = diaLocal(ahora);
  if (perfil.turnos) {
    const tipo = perfil.tipoNegocio;
    if (tipo === 'gastronomia') {
      const { tu_dia } = await diaDeMesas({ ws, empresa, dia: hoy });
      return { tu_dia, plata: null };
    }
    const [{ tu_dia, plataHoy }, semana] = await Promise.all([
      tipo === 'clases' ? diaDeClases({ ws, empresa, dia: hoy, ahora }) : diaDeTurnos({ ws, empresa, dia: hoy, ahora, mio }),
      plataDeTurnos({ ws, hoy, mio }),
    ]);
    return { tu_dia, plata: { tipo: 'turnos', hoy: { estimado: plataHoy ?? 0 }, semana } };
  }
  if (perfil.ventas) {
    const { tu_dia, leadsDeHoy } = await diaDeAgenda({ ws, empresa, dia: hoy });
    const p = await plataDeVentas({ ws, hoy, idsGanada, leadsDeHoy, mioONadie });
    return { tu_dia, plata: { tipo: 'ventas', ...p } };
  }
  return { tu_dia: null, plata: null };
}

