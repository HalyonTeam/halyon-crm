// Cotización del dólar (blue y oficial) para convertir montos. La trae la API
// (no el navegador) y la guarda una hora en memoria.
import { json } from '../lib/http.js';

const FUENTE = 'https://dolarapi.com/v1/dolares';
const DURA_MS = 60 * 60 * 1000;
let cache = null;

async function traer() {
  if (cache && Date.now() - cache.en < DURA_MS) return cache.dato;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 6000);
  try {
    const r = await fetch(FUENTE, { signal: ctrl.signal, headers: { accept: 'application/json' } });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const lista = await r.json();
    const de = (casa) => lista.find((x) => x.casa === casa);
    const blue = de('blue');
    const oficial = de('oficial');
    if (!blue) throw new Error('sin dato del blue');
    const dato = {
      venta: blue.venta,
      compra: blue.compra,
      promedio: (blue.venta + blue.compra) / 2,
      oficial: oficial ? { venta: oficial.venta, compra: oficial.compra } : null,
      updatedAt: blue.fechaActualizacion,
      source: 'dolarapi.com',
    };
    cache = { dato, en: Date.now() };
    return dato;
  } finally {
    clearTimeout(t);
  }
}

export const handleCotizacion = async (_req, res) => {
  try {
    json(res, 200, { ok: true, cotizacion: await traer() });
  } catch (err) {
    console.warn('[cotizacion]', err.message);
    if (cache) return json(res, 200, { ok: true, cotizacion: cache.dato, vieja: true });
    json(res, 503, { ok: false, error: 'No pudimos traer la cotización del dólar' });
  }
};

export const rutas = [['GET', '/api/cotizacion', handleCotizacion]];
