// Los números del Super Admin por mes (CV-71, Inicio): empresas nuevas y
// bajas, mensajes, gasto de IA e ingresos estimados por plan. Los usa la
// pantalla de Inicio, Pipo del Super Admin y el MCP de solo lectura (CV-74),
// así los tres dicen lo mismo.
import { MARCA, WORKSPACE_ID } from '../config.js';
import { supabase } from '../db.js';
import { consumoIA } from './ia.js';
import { listarPlanes, PLAN_DUENO } from './planes.js';
import { agruparPorNombre } from './usos-ia.js';

// Argentina: UTC-3 todo el año
const OFFSET_H = 3;

/** Los últimos `n` meses (del más viejo al actual): { mes: 'AAAA-MM', desde, hasta } en hora de Argentina. */
export function ultimosMeses(n = 6, ahora = new Date()) {
  const local = new Date(ahora.getTime() - OFFSET_H * 3_600_000);
  const meses = [];
  for (let i = n - 1; i >= 0; i--) {
    const desde = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth() - i, 1, OFFSET_H));
    const hasta = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth() - i + 1, 1, OFFSET_H));
    meses.push({ mes: `${desde.getUTCFullYear()}-${String(desde.getUTCMonth() + 1).padStart(2, '0')}`, desde, hasta });
  }
  return meses;
}

/** Las empresas que cuentan como clientes: sin las demo ni la de Halyon (la de siempre, WORKSPACE_ID, o con el plan Dueño). */
export const esDeHalyon = (w) => w.id === WORKSPACE_ID || w.config?.plan?.id === PLAN_DUENO;
export const esCliente = (w) => w.config?.demo !== true && !esDeHalyon(w);

/** ¿Estaba en la prueba gratis en ese momento? */
const enPruebaEl = (w, cuando) => {
  const p = w.config?.prueba;
  if (!p?.hasta) return false;
  const fin = p.vencida_at ? Math.min(new Date(p.vencida_at).getTime(), new Date(p.hasta).getTime()) : new Date(p.hasta).getTime();
  return cuando < fin;
};

/** Lo que paga por mes con su plan de hoy (en dólares y en pesos; 0 si es gratis o está en prueba). */
function cuotaDe(w, planes, cuando) {
  if (enPruebaEl(w, cuando)) return { usd: 0, ars: 0 };
  const id = w.config?.plan?.id;
  const p = (id && planes.get(id)) || w.config?.plan || {};
  return { usd: Number(p.precio_usd) || 0, ars: Number(p.precio_ars) || 0 };
}

/** ¿Existía y seguía activa (sin archivar) en ese momento? */
const vivaEl = (w, cuando) => new Date(w.created_at).getTime() < cuando && (!w.archivada_at || new Date(w.archivada_at).getTime() >= cuando);

/** ¿Estaba suspendida en ese momento? */
const suspendidaEl = (w, cuando) => !!w.suspendida_at && new Date(w.suspendida_at).getTime() <= cuando;

/**
 * S1: los clientes vivos en un momento (hoy, por defecto): sin las demo ni la
 * de Halyon, sin archivar ni suspender. Es la misma cuenta en Inicio, en la
 * tarjeta del mes y en lo que contesta Pipo del Super Admin.
 */
export function clientesVivos(empresas, ahora = new Date()) {
  const cuando = ahora.getTime();
  return empresas.filter((w) => esCliente(w) && vivaEl(w, cuando) && !suspendidaEl(w, cuando));
}

/** S1: cuántas personas (activas) tienen esos clientes. */
export async function personasDe(ids) {
  if (!ids.length) return 0;
  const { count, error } = await supabase.from('team_members').select('id', { count: 'exact', head: true }).in('workspace_id', ids).is('deleted_at', null).eq('status', 'activo');
  if (error) throw error;
  return count ?? 0;
}

// Con 4 decimales: los gastos de IA son de centavos
const redondo = (n) => Math.round(n * 10000) / 10000;

async function contar(tabla, desde, hasta, filtro) {
  let q = supabase.from(tabla).select('id', { count: 'exact', head: true }).gte('created_at', desde.toISOString()).lt('created_at', hasta.toISOString());
  if (filtro) q = filtro(q);
  const { count, error } = await q;
  if (error) throw error;
  return count ?? 0;
}

/**
 * Las series de Inicio. Devuelve, por mes: empresas (nuevas, bajas, activas al
 * cierre), mensajes (recibidos y enviados), IA (US$ y en qué) e ingresos
 * estimados (con el plan que tiene cada empresa hoy; los reales llegan con el
 * cobro). Más el corte del mes actual por plan.
 */
export async function seriesInicio({ meses: n = 6, ahora = new Date() } = {}) {
  const meses = ultimosMeses(n, ahora);
  const [{ data: ws, error }, planesLista] = await Promise.all([
    supabase.from('workspaces').select('id, name, commercial_name, created_at, archivada_at, suspendida_at, config'),
    listarPlanes().catch(() => []),
  ]);
  if (error) throw error;
  const clientes = (ws ?? []).filter(esCliente);
  const noClientes = (ws ?? []).filter((w) => !esCliente(w));
  const planes = new Map(planesLista.map((p) => [p.id, p]));

  const porMes = await Promise.all(
    meses.map(async ({ mes, desde, hasta }) => {
      const fin = Math.min(hasta.getTime(), ahora.getTime());
      const [recibidos, enviados, ia, deHalyon] = await Promise.all([
        contar('mensajes', desde, hasta, (q) => q.eq('direction', 'inbound')),
        contar('mensajes', desde, hasta, (q) => q.eq('direction', 'outbound')),
        consumoIA(null, desde, hasta).catch(() => null),
        // Lo que gastan Halyon y las demo (no es gasto de un cliente)
        Promise.all(noClientes.map((w) => consumoIA(w.id, desde, hasta).then((c) => c.usd))).then((l) => l.reduce((a, b) => a + b, 0)).catch(() => null),
      ]);
      const entre = (f) => f && new Date(f) >= desde && new Date(f) < hasta;
      // S1: activas al cierre del mes (o hoy): la misma cuenta que Inicio y Pipo
      const vivas = clientesVivos(clientes, new Date(fin));
      const ingresos = vivas.reduce(
        (s, w) => {
          const c = cuotaDe(w, planes, fin);
          return { usd: s.usd + c.usd, ars: s.ars + c.ars };
        },
        { usd: 0, ars: 0 },
      );
      return {
        mes,
        empresas: {
          nuevas: clientes.filter((w) => entre(w.created_at)).length,
          bajas: clientes.filter((w) => entre(w.archivada_at)).length,
          activas: vivas.length,
        },
        mensajes: { recibidos, enviados },
        // null = no se pudo leer (se muestra "sin dato", no US$ 0)
        ia: ia
          ? {
              usd: redondo(ia.usd),
              clientes_usd: deHalyon === null ? null : redondo(Math.max(0, ia.usd - deHalyon)),
              pedidos: ia.pedidos,
              por_uso: Object.fromEntries(Object.entries(ia.porUso ?? {}).map(([k, v]) => [k, Math.round(v.usd * 10000) / 10000])),
              // CV-71: en qué se fue, con los nombres simples de la auditoría (usos-ia.js)
              por_grupo: agruparPorNombre(ia.porUso).map((g) => ({ nombre: g.nombre, usd: Math.round(g.usd * 10000) / 10000, pedidos: g.pedidos })),
            }
          : null,
        ingresos: { usd: Math.round(ingresos.usd * 100) / 100, ars: Math.round(ingresos.ars) },
      };
    }),
  );

  // Hoy, por plan: cuántas empresas tiene cada uno y cuánto suman
  const ya = ahora.getTime();
  const porPlan = new Map();
  for (const w of clientes.filter((x) => vivaEl(x, ya) && !x.suspendida_at)) {
    const prueba = enPruebaEl(w, ya);
    const id = prueba ? 'en_prueba' : (w.config?.plan?.id ?? 'sin_plan');
    const nombre = prueba ? 'En prueba' : (planes.get(id)?.nombre ?? w.config?.plan?.nombre ?? 'Sin plan');
    const c = cuotaDe(w, planes, ya);
    const f = porPlan.get(id) ?? { id, nombre, empresas: 0, usd: 0, ars: 0 };
    f.empresas += 1;
    f.usd += c.usd;
    f.ars += c.ars;
    porPlan.set(id, f);
  }

  return {
    meses: porMes,
    por_plan: [...porPlan.values()].sort((a, b) => b.usd - a.usd || b.empresas - a.empresas),
    nota_ingresos: `Estimado con el plan que tiene cada empresa hoy, sin contar las pruebas, las demo ni la de ${MARCA.nombre}. Los reales llegan con el cobro.`,
  };
}
