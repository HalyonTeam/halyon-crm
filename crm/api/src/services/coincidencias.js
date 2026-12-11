// Inmobiliaria: qué propiedades le sirven a una consulta y qué consultas
// buscan algo como una propiedad (lo que en Tokko Broker se llama "búsquedas").
// Compara la operación (comprar → venta, alquilar → alquiler), la zona, los
// ambientes y el presupuesto, y explica por qué con frases cortas.
import { supabase } from '../db.js';
import { enLaPagina, linkDePropiedades, slugDePropiedad } from '../routes/propiedades-pagina.js';
import { etapaProyecto } from './embudo.js';
import { periodoDelPrecio } from './precio-propiedad.js';
import { lugaresSinDistancia } from './ubicacion-propiedad.js';
import { monedaValida } from '../lib/monedas.js';

const sinAcentos = (t) =>
  String(t ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');

const PALABRAS_VACIAS = new Set(['de', 'del', 'la', 'el', 'los', 'las', 'en', 'y', 'cerca', 'zona', 'barrio', 'cualquiera', 'a', 'al']);

/** Operación de la propiedad que busca cada necesidad. */
const OPERACION = { compra: ['venta'], alquiler: ['alquiler', 'alquiler_temporario'] };

/** "hasta USD 120.000", "USD 70.000 a 90.000", "hasta $ 450.000" → { max, moneda }. */
export function leerPresupuesto(texto) {
  if (!texto) return null;
  const t = sinAcentos(texto);
  const numeros = [...t.matchAll(/\d[\d.,]*/g)]
    .map((m) => Number(m[0].replace(/\.(?=\d{3}\b)/g, '').replace(/,(?=\d{3}\b)/g, '').replace(',', '.')))
    .filter((n) => Number.isFinite(n) && n > 0);
  if (!numeros.length) return null;
  let max = Math.max(...numeros);
  if (/\d\s*k\b|\bmil\b/.test(t) && max < 10_000) max *= 1000;
  const moneda = /usd|us\$|u\$s|dolar/.test(t) ? 'USD' : 'ARS';
  return { max, moneda };
}

/** Primer número de "3", "3 ambientes, 2 dormitorios" → 3. */
function leerAmbientes(texto) {
  const m = String(texto ?? '').match(/\d+/);
  return m ? Number(m[0]) : null;
}

/** Palabras que importan de una zona ("Cerca de la Universidad" → ["universidad"]). */
function palabrasZona(zona) {
  return sinAcentos(zona)
    .split(/[^a-z0-9ñ]+/)
    .filter((p) => p.length > 2 && !PALABRAS_VACIAS.has(p));
}

/**
 * Qué tan bien le sirve una propiedad a una consulta. null si no tiene nada
 * que ver (otra operación). Si no, { puntos, razones, avisos }.
 */
export function coincidencia(lead, propiedad, { paraClientes = false } = {}) {
  const d = propiedad.rubro_data ?? {};
  const c = lead.campos ?? {};
  const ops = OPERACION[lead.necesidad];
  if (!ops || !ops.includes(d.operacion)) return null;
  let puntos = 1;
  const razones = [];
  const avisos = [];

  const zona = typeof c.zona === 'string' ? c.zona : '';
  const palabras = palabrasZona(zona);
  if (palabras.length) {
    // Auditoría 14/10: para un interesado, la dirección oculta no cuenta (si no, preguntando
    // por calles y números el agente le confirmaba cuál era)
    const direccion = !paraClientes || d.direccion_exacta === true ? (d.direccion ?? '') : '';
    const donde = sinAcentos(`${direccion} ${d.zona ?? ''} ${d.barrio ?? ''} ${propiedad.name ?? ''}`);
    if (palabras.some((p) => donde.includes(p))) {
      puntos += 3;
      razones.push(`En ${zona.trim().charAt(0).toUpperCase()}${zona.trim().slice(1)}`);
    } else {
      puntos -= 1;
    }
  }

  const amb = leerAmbientes(c.ambientes);
  const ambProp = Number(d.ambientes) || null;
  if (amb && ambProp) {
    if (ambProp === amb) {
      puntos += 2;
      razones.push(`${ambProp} ${ambProp === 1 ? 'ambiente' : 'ambientes'}`);
    } else if (Math.abs(ambProp - amb) === 1) {
      puntos += 1;
      avisos.push(`${ambProp} ${ambProp === 1 ? 'ambiente' : 'ambientes'} (busca ${amb})`);
    } else {
      puntos -= 1;
    }
  }

  const presupuesto = leerPresupuesto(c.presupuesto);
  const precio = Number(d.precio) || null;
  const monedaProp = monedaValida(d.moneda_precio);
  if (presupuesto && precio && presupuesto.moneda === monedaProp) {
    if (precio <= presupuesto.max) {
      puntos += 2;
      razones.push('Dentro del presupuesto');
    } else if (precio <= presupuesto.max * 1.1) {
      avisos.push('Un poco más cara que su presupuesto');
    } else {
      puntos -= 2;
      avisos.push('Se pasa del presupuesto');
    }
  }
  return { puntos, razones, avisos };
}

/** Se puede ofrecer: ni vendida/alquilada ni reservada. */
export function disponible(workspace, p) {
  const e = etapaProyecto(workspace, p.stage);
  return e?.tipo !== 'terminada' && !/reserv/i.test(`${p.stage} ${e?.nombre ?? ''}`);
}

/**
 * Auditoría del 03/10 (punto 6, AU-73): a un cliente solo se le ofrecen
 * propiedades publicadas. En captación o tasación todavía no están para
 * mostrar (el equipo sí las ve, en Pipo y en las coincidencias).
 */
export function ofrecibleAClientes(workspace, p) {
  const e = etapaProyecto(workspace, p.stage);
  return disponible(workspace, p) && (e?.id === 'publicada' || e?.publica === true);
}

const CAMPOS_PROPIEDAD = 'id, name, stage, rubro_data, share_enabled, share_token, contact_id';

/**
 * Propiedades en cartera que le pueden servir a una consulta (las mejores 5).
 * `paraClientes`: las que el bot le puede ofrecer al interesado (publicadas).
 */
export async function propiedadesParaConsulta(workspace, lead, { paraClientes = false } = {}) {
  if (!OPERACION[lead.necesidad]) return [];
  const { data } = await supabase.from('projects').select(CAMPOS_PROPIEDAD).eq('workspace_id', workspace.id).is('deleted_at', null).limit(500);
  return (data ?? [])
    .filter((p) => (paraClientes ? ofrecibleAClientes : disponible)(workspace, p) && !(p.contact_id && p.contact_id === lead.contact_id))
    .map((p) => ({ p, c: coincidencia(lead, p, { paraClientes }) }))
    .filter(({ c }) => c && c.puntos > 0)
    .sort((a, b) => b.c.puntos - a.c.puntos)
    .slice(0, 5)
    .map(({ p, c }) => ({
      id: p.id,
      nombre: p.name,
      etapa: etapaProyecto(workspace, p.stage)?.nombre ?? p.stage,
      direccion: !paraClientes || p.rubro_data?.direccion_exacta === true ? (p.rubro_data?.direccion ?? null) : null,
      precio: Number(p.rubro_data?.precio) || null,
      moneda: monedaValida(p.rubro_data?.moneda_precio),
      // 09/10: "por mes" (alquiler) o lo que diga el temporario
      periodo: periodoDelPrecio(p.rubro_data),
      // AU-72: el link /p/ es el seguimiento para el dueño: nunca va a un interesado.
      // Al interesado va el aviso público, si la propiedad está en la página (05/10).
      link: paraClientes && enLaPagina(workspace, p) && workspace.config?.pagina_propiedades?.activa !== false ? linkDePropiedades(workspace.slug, slugDePropiedad(p)) : null,
      ...(paraClientes ? { detalles: detallesParaClientes(p.rubro_data) } : {}),
      razones: c.razones,
      avisos: c.avisos,
    }));
}

/**
 * Lo que el agente le puede contar a un interesado de una propiedad (05/10,
 * demo para clientes: antes solo tenía el nombre y el precio, y ante cualquier
 * pregunta pasaba la charla). La dirección exacta solo si se muestra en el aviso.
 */
export function detallesParaClientes(r = {}) {
  const n = (v) => (Number(v) > 0 ? Number(v) : null);
  const t = (v, max) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
  const d = {
    tipo: t(r.tipo, 40),
    operacion: t(r.operacion, 40),
    direccion: r.direccion_exacta === true ? t(r.direccion, 120) : null,
    barrio: t(r.barrio, 80),
    ambientes: n(r.ambientes),
    dormitorios: n(r.dormitorios),
    banos: n(r.banos),
    cocheras: n(r.cocheras),
    m2_cubiertos: n(r.m2_cubiertos),
    m2_totales: n(r.m2_totales),
    antiguedad: r.antiguedad === 0 ? 'a estrenar' : n(r.antiguedad),
    expensas: n(r.expensas),
    caracteristicas: t(r.amenities, 300),
    // Auditoría 14/10: con la dirección oculta, solo los nombres (sin metros ni el orden por cercanía) y sin la distancia al centro
    cerca: r.direccion_exacta === true ? t(r.cerca_destacado, 120) : null,
    lugares_cerca: Array.isArray(r.cerca)
      ? (r.direccion_exacta === true ? r.cerca.slice(0, 5).map((x) => `${x.nombre} (${x.metros} m)`) : lugaresSinDistancia(r.cerca.slice(0, 5)).map((x) => x.nombre)).join(', ') || null
      : null,
    descripcion: t(r.descripcion, 500),
  };
  return Object.fromEntries(Object.entries(d).filter(([, v]) => v !== null && v !== undefined));
}

/** Consultas abiertas que buscan algo como esta propiedad (las mejores 8). */
export async function consultasParaPropiedad(workspace, propiedad, filtrar = (q) => q) {
  const necesidades = Object.entries(OPERACION)
    .filter(([, ops]) => ops.includes(propiedad.rubro_data?.operacion))
    .map(([n]) => n);
  if (!necesidades.length) return [];
  let q = supabase
    .from('leads')
    .select('id, title, stage, necesidad, campos, contact_id, assigned_to, contact:contacts(name, phone)')
    .eq('workspace_id', workspace.id)
    .is('deleted_at', null)
    .is('cerrada_at', null)
    .in('necesidad', necesidades)
    .limit(500);
  const { data } = await filtrar(q);
  return (data ?? [])
    .filter((l) => !(l.contact_id && l.contact_id === propiedad.contact_id))
    .map((l) => ({ l, c: coincidencia(l, propiedad) }))
    .filter(({ c }) => c && c.puntos > 0)
    .sort((a, b) => b.c.puntos - a.c.puntos)
    .slice(0, 8)
    .map(({ l, c }) => ({
      id: l.id,
      titulo: l.title,
      contacto: l.contact?.name ?? null,
      telefono: l.contact?.phone ?? null,
      razones: c.razones,
      avisos: c.avisos,
    }));
}

/**
 * I4 (09/10): la propiedad que nombró el interesado o el agente ("el depto de
 * San Martín 845", "Casa de Darragueira") entre las de la cartera. Primero
 * mira las que ya se le ofrecieron (`ofrecidas`, con id y nombre); después,
 * toda la cartera. Devuelve el id, o null si no hay una sola que coincida.
 */
export function elegirPropiedad(texto, propiedades = []) {
  const palabras = (t) => sinAcentos(t).replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter((p) => p && !PALABRAS_VACIAS.has(p));
  const dicho = palabras(texto);
  if (!dicho.length) return null;
  const puntos = (p) => {
    const suyas = new Set([...palabras(p.nombre ?? p.name), ...palabras(p.direccion ?? p.rubro_data?.direccion)]);
    const iguales = dicho.filter((w) => suyas.has(w));
    // Un número de calle que coincide vale más que una palabra suelta ("depto", "casa")
    return iguales.length + iguales.filter((w) => /\d/.test(w)).length;
  };
  const conPuntos = propiedades.map((p) => ({ p, n: puntos(p) })).filter((x) => x.n >= Math.min(2, dicho.length)).sort((a, b) => b.n - a.n);
  if (!conPuntos.length || (conPuntos[1] && conPuntos[1].n === conPuntos[0].n)) return null;
  return conPuntos[0].p.id;
}

/** La propiedad de la cartera que nombró la persona (ver `elegirPropiedad`). */
export async function propiedadPorTexto(workspaceId, texto, ofrecidas = []) {
  if (!texto) return null;
  const entreOfrecidas = elegirPropiedad(texto, ofrecidas);
  if (entreOfrecidas) return entreOfrecidas;
  const { data } = await supabase.from('projects').select('id, name, rubro_data').eq('workspace_id', workspaceId).is('deleted_at', null).limit(500);
  return elegirPropiedad(texto, data ?? []);
}
