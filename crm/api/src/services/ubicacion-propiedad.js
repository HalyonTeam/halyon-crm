// Ubicación y "qué hay cerca" de una propiedad (plan del 04/10), con Google
// (GOOGLE_MAPS_KEY: Geocoding API y Places API (New)). Se calcula UNA vez al
// guardar o cambiar la dirección y queda en rubro_data (lat, lng, cerca,
// cerca_destacado, ubicacion_de): las visitas a la página no consultan a Google.
import { supabase } from '../db.js';

const CLAVE = () => process.env.GOOGLE_MAPS_KEY || '';
export const hayGoogle = () => !!CLAVE();

/** Lo que pone el servidor en rubro_data: la app no lo pisa al guardar. */
export const CLAVES_UBICACION = ['lat', 'lng', 'cerca', 'cerca_destacado', 'ubicacion_de'];

/**
 * Qué se busca cerca, en este orden, y cuántos de cada uno. Google clasifica
 * mal muchos lugares (una pastería como súper, un consultorio como hospital):
 * además del tipo, el nombre tiene que parecerse a lo que se busca.
 */
const CATEGORIAS = [
  { tipo: 'supermercado', tipos: ['supermarket', 'grocery_store'], cuantos: 1, detalle: 'Supermercado', nombre: /super|mercado|almac[eé]n|autoservicio|despensa|hiper|carrefour|\bd[ií]a\b|coto|\bvea\b|jumbo|disco|chango|an[oó]nima|walmart|toledo|maxiconsumo|diarco|makro/i },
  { tipo: 'escuela', tipos: ['primary_school', 'secondary_school', 'school', 'preschool'], cuantos: 2, detalle: 'Escuela', nombre: /escuela|colegio|jard[ií]n|instituto|\besc\b|primaria|secundaria|\bE\.?[EPS]\.?\s*N|n[°º]\s*\d/i },
  { tipo: 'plaza', tipos: ['park', 'plaza'], cuantos: 1, detalle: 'Plaza o parque', nombre: /plaza|plazoleta|parque|paseo|reserva|bosque|lago|costanera|sendero/i },
  { tipo: 'transporte', tipos: ['bus_stop', 'bus_station', 'train_station', 'subway_station', 'light_rail_station'], cuantos: 1, detalle: 'Parada de colectivo', nombre: /^(?!.*\b(s\.?r\.?l|s\.?a)\b)/i },
  { tipo: 'salud', tipos: ['hospital', 'medical_center'], cuantos: 1, detalle: 'Salud', nombre: /hospital|sanatorio|cl[ií]nica|centro de salud|centro m[eé]dico|\bcaps\b|policl|guardia|unidad sanitaria/i, excluir: /est[eé]tic|veterin|animal|odonto|dental|kinesio|belleza|spa\b/i },
];
const RADIO = 1200;

/** Metros en línea recta entre dos puntos. */
export function metrosEntre(a, b) {
  const R = 6_371_000;
  const rad = (x) => (x * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(h)));
}

/** "San Martín 845, Tandil, Argentina" (la ciudad de la empresa si falta la localidad). */
export function textoParaUbicar(r, ciudadEmpresa) {
  const direccion = String(r?.direccion ?? '').trim();
  if (!direccion) return null;
  const ciudad = String(r?.localidad || ciudadEmpresa || '').trim();
  const partes = [direccion];
  if (ciudad && !direccion.toLowerCase().includes(ciudad.toLowerCase())) partes.push(ciudad);
  if (!/argentina/i.test(partes.join(' '))) partes.push('Argentina');
  return partes.join(', ');
}

export async function geocodificar(texto) {
  const u = new URL('https://maps.googleapis.com/maps/api/geocode/json');
  u.searchParams.set('address', texto);
  u.searchParams.set('region', 'ar');
  u.searchParams.set('language', 'es');
  u.searchParams.set('key', CLAVE());
  const r = await fetch(u, { signal: AbortSignal.timeout(8000) });
  const d = await r.json().catch(() => null);
  const loc = d?.status === 'OK' ? d.results?.[0]?.geometry?.location : null;
  if (!loc) throw new Error(`Google no encontró "${texto}" (${d?.status ?? r.status})`);
  return { lat: loc.lat, lng: loc.lng };
}

async function buscarCerca(punto, { tipos, cuantos, nombre, excluir }) {
  const r = await fetch('https://places.googleapis.com/v1/places:searchNearby', {
    method: 'POST',
    signal: AbortSignal.timeout(8000),
    headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': CLAVE(), 'X-Goog-FieldMask': 'places.displayName,places.location' },
    body: JSON.stringify({
      includedPrimaryTypes: tipos,
      maxResultCount: 12,
      rankPreference: 'DISTANCE',
      languageCode: 'es',
      locationRestriction: { circle: { center: { latitude: punto.lat, longitude: punto.lng }, radius: RADIO } },
    }),
  });
  const d = await r.json().catch(() => null);
  if (!r.ok) throw new Error(`Places: ${d?.error?.message ?? r.status}`);
  return (d?.places ?? [])
    .map((p) => ({ nombre: p.displayName?.text ?? '', lat: p.location?.latitude, lng: p.location?.longitude }))
    .filter((p) => p.nombre && Number.isFinite(p.lat) && nombre.test(p.nombre) && !excluir?.test(p.nombre))
    .slice(0, cuantos);
}

/** "A 4 cuadras del centro de Tandil" (una cuadra ≈ 100 m). */
export function textoAlCentro(metros, ciudad) {
  const donde = ciudad ? `del centro de ${ciudad}` : 'del centro';
  if (metros < 150) return `En el centro${ciudad ? ` de ${ciudad}` : ''}`;
  if (metros < 2000) return `A ${Math.max(2, Math.round(metros / 100))} cuadras ${donde}`;
  return `A ${(metros / 1000).toLocaleString('es-AR', { maximumFractionDigits: 1 })} km ${donde}`;
}

/**
 * Busca la ubicación y lo que hay cerca. Devuelve lo que se guarda en
 * rubro_data, o null si no hay dirección o no hay clave.
 */
export async function calcularUbicacion(r, ciudadEmpresa) {
  const texto = textoParaUbicar(r, ciudadEmpresa);
  if (!texto || !hayGoogle()) return null;
  const punto = await geocodificar(texto);
  const grupos = await Promise.all(CATEGORIAS.map((c) => buscarCerca(punto, c).catch(() => [])));
  const cerca = CATEGORIAS.flatMap((c, i) => grupos[i].map((p) => ({ tipo: c.tipo, nombre: p.nombre.slice(0, 80), detalle: c.detalle, metros: metrosEntre(punto, p) })))
    .sort((a, b) => a.metros - b.metros)
    .slice(0, 8);
  // La distancia al centro de la localidad
  const ciudad = String(r?.localidad || ciudadEmpresa || '').trim();
  let cerca_destacado = null;
  if (ciudad) {
    const centro = await geocodificar(`${ciudad}, Argentina`).catch(() => null);
    if (centro) cerca_destacado = textoAlCentro(metrosEntre(punto, centro), ciudad);
  }
  return { lat: punto.lat, lng: punto.lng, cerca, cerca_destacado, ubicacion_de: texto };
}

/** Al guardar desde la app, lo calculado por el servidor se mantiene (salvo que cambie la dirección). */
export function ubicacionAlGuardar(antes, nuevo) {
  const viejo = antes?.rubro_data ?? {};
  const cambio = (viejo.direccion ?? '') !== (nuevo?.direccion ?? '') || (viejo.localidad ?? '') !== (nuevo?.localidad ?? '');
  const limpio = Object.fromEntries(Object.entries(nuevo ?? {}).filter(([k]) => !CLAVES_UBICACION.includes(k)));
  if (cambio) return { rubro: limpio, recalcular: !!String(nuevo?.direccion ?? '').trim() };
  const guardado = Object.fromEntries(CLAVES_UBICACION.filter((k) => viejo[k] !== undefined).map((k) => [k, viejo[k]]));
  return { rubro: { ...limpio, ...guardado }, recalcular: false };
}

/**
 * Calcula y guarda la ubicación de una propiedad. Solo escribe si la dirección
 * sigue siendo la misma que se buscó (si la cambiaron mientras tanto, gana la nueva).
 */
export async function actualizarUbicacion(ws, id) {
  const [{ data: p }, { data: w }] = await Promise.all([
    supabase.from('projects').select('id, rubro_data').eq('id', id).eq('workspace_id', ws).maybeSingle(),
    supabase.from('workspaces').select('config').eq('id', ws).maybeSingle(),
  ]);
  if (!p) return null;
  const u = await calcularUbicacion(p.rubro_data ?? {}, w?.config?.negocio?.ciudad);
  if (!u) return null;
  const { data: ahora } = await supabase.from('projects').select('rubro_data').eq('id', id).eq('workspace_id', ws).maybeSingle();
  if (textoParaUbicar(ahora?.rubro_data, w?.config?.negocio?.ciudad) !== u.ubicacion_de) return null;
  const { error } = await supabase.from('projects').update({ rubro_data: { ...(ahora.rubro_data ?? {}), ...u } }).eq('id', id).eq('workspace_id', ws);
  if (error) throw new Error(error.message);
  return u;
}

/**
 * Auditoría 14/10: con la dirección oculta, lo cercano va sin distancias y en un
 * orden fijo (por tipo y nombre). Las distancias exactas dejaban ubicar la casa
 * cruzando círculos, y hasta el orden por cercanía la acotaba a unos 140 m
 * (la verificación final lo midió). La distancia al centro tampoco se publica.
 */
const ORDEN_CERCA = CATEGORIAS.map((c) => c.tipo);
export function lugaresSinDistancia(cerca) {
  if (!Array.isArray(cerca)) return null;
  const pos = (t) => (ORDEN_CERCA.includes(t) ? ORDEN_CERCA.indexOf(t) : ORDEN_CERCA.length);
  return cerca
    .filter((c) => c?.nombre)
    .map((c) => ({ tipo: c.tipo, nombre: c.nombre, detalle: c.detalle ?? null, metros: null }))
    .sort((a, b) => pos(a.tipo) - pos(b.tipo) || String(a.nombre).localeCompare(String(b.nombre), 'es'));
}
