/**
 * Cotización del dólar (blue) para convertir montos. La trae la API
 * (GET /api/cotizacion); acá se guarda una hora en el navegador.
 */

import { useEffect, useState } from 'react';
import { API_URL, encabezadosDeSesion } from '@/lib/crm-api';
import { auth } from '@/lib/firebase';

const CACHE_KEY = 'halyon:exchange-rate-ars-usd';
const CACHE_TTL_MS = 60 * 60 * 1000; // 1 hora

interface ExchangeRate {
  /** Valor de venta del dólar blue (lo que el operador pagaría por comprar USD) */
  venta: number;
  /** Valor de compra del blue */
  compra: number;
  /** Promedio (lo que mostramos como default) */
  promedio: number;
  /** ISO timestamp de cuando se actualizó upstream */
  updatedAt: string;
  /** Source name */
  source: string;
}

interface CachedRate extends ExchangeRate {
  cachedAt: number;
}

let memoryCache: ExchangeRate | null = null;
let inFlight: Promise<ExchangeRate | null> | null = null;

async function fetchRate(): Promise<ExchangeRate | null> {
  if (inFlight) return inFlight;
  inFlight = (async () => {
    try {
      const token = await auth.currentUser?.getIdToken();
      const res = await fetch(`${API_URL}/api/cotizacion`, { headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...encabezadosDeSesion() } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const { cotizacion } = (await res.json()) as { cotizacion: ExchangeRate };
      const rate: ExchangeRate = { ...cotizacion, source: 'dolarapi.com (blue)' };
      memoryCache = rate;
      try {
        const cached: CachedRate = { ...rate, cachedAt: Date.now() };
        localStorage.setItem(CACHE_KEY, JSON.stringify(cached));
      } catch {
        /* quota — ignorar */
      }
      return rate;
    } catch (err) {
      console.warn('[exchange-rate] fetch falló:', (err as Error).message);
      return null;
    } finally {
      inFlight = null;
    }
  })();
  return inFlight;
}

function loadCached(): ExchangeRate | null {
  if (memoryCache) return memoryCache;
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const cached = JSON.parse(raw) as CachedRate;
    if (!cached.cachedAt || Date.now() - cached.cachedAt > CACHE_TTL_MS) return null;
    memoryCache = cached;
    return cached;
  } catch {
    return null;
  }
}

/**
 * Hook reactivo. Devuelve `null` mientras carga. Si la fetch falla, queda
 * en null y los componentes muestran solo USD sin conversión.
 */
export function useExchangeRate(): ExchangeRate | null {
  const [rate, setRate] = useState<ExchangeRate | null>(() => loadCached());

  useEffect(() => {
    if (rate) return; // Ya hay valor en cache, no refetch
    let cancelled = false;
    fetchRate().then((r) => {
      if (!cancelled && r) setRate(r);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return rate;
}

/** Conversión USD → ARS para mostrar inline. */
export function formatArsFromUsd(usdAmount: number, rate: ExchangeRate | null): string {
  if (!rate || !usdAmount) return '';
  const ars = usdAmount * rate.promedio;
  return ars.toLocaleString('es-AR', { maximumFractionDigits: 0 });
}
