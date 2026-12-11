// CV-207 (Maxi, 12/10): la dirección del envío se busca en Google mientras se
// escribe (Places API (New), autocompletar), así queda bien escrita y en el
// pedido se ve dónde queda. La clave es la de las propiedades
// (GOOGLE_MAPS_KEY) y nunca sale al navegador: la app le pregunta a la API.
// Las sugerencias favorecen la ciudad de la empresa (se ubica una vez y queda
// en memoria). Sin clave, no sugiere nada y se escribe a mano como siempre.
import { geocodificar, hayGoogle } from './ubicacion-propiedad.js';

const CLAVE = () => process.env.GOOGLE_MAPS_KEY || '';
const centros = new Map(); // ciudad → { lat, lng } | null

async function centroDe(ciudad) {
  const c = String(ciudad ?? '').trim();
  if (!c) return null;
  if (centros.has(c)) return centros.get(c);
  const punto = await geocodificar(/argentina/i.test(c) ? c : `${c}, Argentina`).catch(() => null);
  if (centros.size > 2000) centros.clear();
  centros.set(c, punto);
  return punto;
}

/**
 * Hasta 5 direcciones parecidas a lo escrito: [{ texto, principal, secundario }].
 * `sesion`: el mismo valor mientras se escribe una dirección (Google cobra por sesión).
 */
export async function sugerirDirecciones(texto, { ciudad = null, sesion = null } = {}) {
  const q = String(texto ?? '').trim();
  if (!hayGoogle() || q.length < 4) return [];
  const centro = await centroDe(ciudad);
  const cuerpo = {
    input: q,
    languageCode: 'es',
    regionCode: 'ar',
    includedRegionCodes: ['ar'],
    ...(sesion ? { sessionToken: sesion } : {}),
    // Lo de la ciudad del negocio primero (unos 15 km alrededor), sin dejar afuera lo demás
    ...(centro ? { locationBias: { circle: { center: { latitude: centro.lat, longitude: centro.lng }, radius: 15000 } } } : {}),
  };
  const r = await fetch('https://places.googleapis.com/v1/places:autocomplete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': CLAVE() },
    body: JSON.stringify(cuerpo),
    signal: AbortSignal.timeout(6000),
  });
  const d = await r.json().catch(() => null);
  if (!r.ok) throw new Error(`Google: ${d?.error?.message ?? r.status}`);
  return (d?.suggestions ?? [])
    .map((s) => s.placePrediction)
    .filter(Boolean)
    .slice(0, 5)
    .map((p) => ({
      texto: p.text?.text ?? '',
      principal: p.structuredFormat?.mainText?.text ?? p.text?.text ?? '',
      secundario: p.structuredFormat?.secondaryText?.text ?? '',
    }))
    .filter((x) => x.texto);
}
