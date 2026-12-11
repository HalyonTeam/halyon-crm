import { useEffect, useState } from 'react';
import { conversacionesApi, type CanalCharla } from '@/lib/crm-api';
import { alCambiar, respaldo } from '@/lib/tiempo-real';

/**
 * Charlas con mensajes sin leer (el número del menú). Una sola consulta
 * compartida entre todos los componentes que la usan; se pausa si la pestaña
 * no está a la vista.
 */

let charlasSinLeer = 0;
let pollTimer: ReturnType<typeof setInterval> | null = null;
const listeners = new Set<(n: number) => void>();
// Por canal (P14) y por bandeja: sin leer en cada uno, qué canales tiene la
// empresa, y los números de Chats, Correo y comentarios nuevos (van aparte en el menú).
export interface PorCanal {
  por_canal: Record<CanalCharla, number>;
  canales: CanalCharla[];
  por_cuenta: Record<string, number>;
  chats: number;
  correo: number;
  comentarios: number;
}
let porCanal: PorCanal = { por_canal: { whatsapp: 0, email: 0, instagram: 0, facebook: 0 }, canales: [], por_cuenta: {}, chats: 0, correo: 0, comentarios: 0 };
const listenersCanal = new Set<(d: PorCanal) => void>();
const POLL_INTERVAL_MS = 10000;

async function refresh(): Promise<void> {
  try {
    const r = await conversacionesApi.noLeidas();
    const { charlas } = r;
    const nuevo: PorCanal = {
      por_canal: Object.assign({ whatsapp: 0, email: 0, instagram: 0, facebook: 0 }, r.por_canal),
      canales: r.canales ?? [],
      por_cuenta: r.por_cuenta ?? {},
      chats: r.chats ?? charlas,
      correo: r.correo ?? 0,
      comentarios: r.comentarios ?? 0,
    };
    if (JSON.stringify(nuevo) !== JSON.stringify(porCanal)) {
      porCanal = nuevo;
      listenersCanal.forEach((cb) => cb(porCanal));
    }
    if (charlas !== charlasSinLeer) {
      charlasSinLeer = charlas;
      listeners.forEach((cb) => cb(charlas));
    }
  } catch {
    // Un error de la consulta periódica no rompe la pantalla.
  }
}

const alVolver = () => document.visibilityState === 'visible' && refresh();

function ensurePolling(): void {
  if (pollTimer) return;
  refresh();
  // Con la pestaña oculta no se consulta; al volver, se actualiza enseguida.
  // CV-30: con el canal al instante andando, esta consulta queda de respaldo
  const toca = respaldo();
  pollTimer = setInterval(() => document.visibilityState !== 'hidden' && toca() && refresh(), POLL_INTERVAL_MS);
  document.addEventListener('visibilitychange', alVolver);
}

function stopPolling(): void {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
    document.removeEventListener('visibilitychange', alVolver);
  }
}

export function useUnreadMessages(): number {
  const [n, setN] = useState(charlasSinLeer);
  useEffect(() => {
    listeners.add(setN);
    ensurePolling();
    return () => {
      listeners.delete(setN);
      if (listeners.size === 0 && listenersCanal.size === 0) stopPolling();
    };
  }, []);
  return n;
}

/** Sin leer por canal y canales de la empresa (se actualiza con la misma consulta). */
export function useSinLeerPorCanal(): PorCanal {
  const [d, setD] = useState(porCanal);
  useEffect(() => {
    listenersCanal.add(setD);
    ensurePolling();
    return () => {
      listenersCanal.delete(setD);
      if (listeners.size === 0 && listenersCanal.size === 0) stopPolling();
    };
  }, []);
  return d;
}

/** Refresca ya (después de leer una charla o mandar un mensaje). */
export function refreshUnreadNow(): void {
  refresh();
}

// CV-30: entra o sale un mensaje → los "sin leer" al instante (solo si alguien los está mirando)
alCambiar(['charlas'], () => pollTimer && refresh());
