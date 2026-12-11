// Ciudad pública y pronóstico aproximado. Nunca se consulta una dirección ni GPS.
// Nominatim: sólo consultas completas, caché y una petición por segundo global.
import { MARCA } from '../config.js';

const ciudades = new Map();
const pronosticos = new Map();
let cola = Promise.resolve();
let ultimaCiudad = 0;
let pendientes = 0;
const headers = { accept: 'application/json', 'User-Agent': `CRM-Clima/1.0 ${MARCA.sitio}` };

export function puntoValido(lat, lon) {
  return Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
}

function guardar(cache, clave, dato) {
  if (cache.size >= 500) cache.delete(cache.keys().next().value);
  cache.set(clave, dato);
}

export async function buscarCiudades(nombre) {
  const clave = nombre.trim().toLocaleLowerCase('es');
  if (ciudades.has(clave)) return ciudades.get(clave);
  if (pendientes >= 8) throw new Error('La búsqueda está ocupada');
  pendientes += 1;
  const tarea = cola.then(async () => {
    if (ciudades.has(clave)) return ciudades.get(clave);
    const espera = Math.max(0, 1100 - (Date.now() - ultimaCiudad));
    if (espera) await new Promise((r) => setTimeout(r, espera));
    ultimaCiudad = Date.now();
    const u = new URL(process.env.CLIMA_CIUDADES_URL || 'https://nominatim.openstreetmap.org/search');
    u.search = new URLSearchParams({ city: nombre, format: 'jsonv2', addressdetails: '1', limit: '5', 'accept-language': 'es' }).toString();
    const r = await fetch(u, { headers, signal: AbortSignal.timeout(7000) });
    if (!r.ok) throw new Error('No pudimos buscar la ciudad');
    const xs = await r.json();
    if (!Array.isArray(xs)) throw new Error('La búsqueda de ciudades no respondió');
    const lista = xs.map((x) => ({
      nombre: x.address?.city || x.address?.town || x.address?.village || x.name,
      region: [x.address?.state, x.address?.country].filter(Boolean).join(', '),
      lat: Number(Number(x.lat).toFixed(2)), lon: Number(Number(x.lon).toFixed(2)),
    })).filter((x) => x.nombre && puntoValido(x.lat, x.lon));
    guardar(ciudades, clave, lista);
    return lista;
  });
  cola = tarea.catch(() => {});
  try { return await tarea; } finally { pendientes -= 1; }
}

export function resumirPronostico(dato, ahora = Date.now()) {
  const serie = dato?.properties?.timeseries;
  const xs = Array.isArray(serie) ? serie.filter((x) => Number.isFinite(Date.parse(x?.time))) : [];
  if (!xs.length) throw new Error('Sin pronóstico');
  const actual = xs.reduce((a, b) => Math.abs(new Date(a.time).getTime() - ahora) <= Math.abs(new Date(b.time).getTime() - ahora) ? a : b);
  const temperatura = actual.data?.instant?.details?.air_temperature;
  if (!Number.isFinite(temperatura) || Math.abs(new Date(actual.time).getTime() - ahora) > 3 * 3600000) throw new Error('El pronóstico no está actualizado');
  return {
    temperatura: Math.round(temperatura),
    simbolo: actual.data?.next_1_hours?.summary?.symbol_code || actual.data?.next_6_hours?.summary?.symbol_code || '',
    fecha: actual.time,
  };
}

export async function traerClima(lat, lon) {
  if (!puntoValido(lat, lon)) throw new Error('Ciudad inválida');
  const clave = `${lat.toFixed(2)},${lon.toFixed(2)}`;
  const previo = pronosticos.get(clave);
  if (previo && previo.hasta > Date.now()) return resumirPronostico(previo.dato);
  if (previo?.promesa) return previo.promesa;
  const promesa = (async () => {
    const u = new URL('https://api.met.no/weatherapi/locationforecast/2.0/compact');
    u.search = new URLSearchParams({ lat: lat.toFixed(2), lon: lon.toFixed(2) }).toString();
    const r = await fetch(u, { headers, signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error('No pudimos traer el clima');
    const dato = await r.json();
    const resumen = resumirPronostico(dato);
    const vence = Date.parse(r.headers.get('expires') || '');
    guardar(pronosticos, clave, { dato, hasta: Number.isFinite(vence) ? Math.max(vence, Date.now() + 60000) : Date.now() + 3600000 });
    return resumen;
  })();
  guardar(pronosticos, clave, { promesa });
  try { return await promesa; } catch (e) { pronosticos.delete(clave); throw e; }
}
