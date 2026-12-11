import { useEffect, useState } from 'react';
import { avisosApi, type Aviso } from '@/lib/crm-api';
import { sonar } from '@/lib/sonidos';
import { alCambiar, respaldo } from '@/lib/tiempo-real';

/**
 * Avisos de la campana (el agente pasó una charla, agendó una reunión, se
 * conectó WhatsApp…). Una sola consulta cada 30 s para toda la app.
 */
let estado: { avisos: Aviso[]; sinLeer: number } = { avisos: [], sinLeer: 0 };
// Los avisos ya vistos por esta pestaña (null hasta la primera carga, que no suena)
let conocidos: Set<string> | null = null;
let timer: ReturnType<typeof setInterval> | null = null;
const subs = new Set<(e: typeof estado) => void>();

export async function refrescarAvisos() {
  try {
    const r = await avisosApi.list();
    // Maxi (12/10): llegó un pedido de afuera (el agente o la tienda) → suena, en cualquier pantalla
    if (conocidos && !location.pathname.startsWith('/crm/cocina') && r.avisos.some((a) => a.tipo === 'pedido' && !a.leida_at && !conocidos!.has(a.id))) sonar('pedido');
    conocidos = new Set(r.avisos.map((a) => a.id));
    estado = { avisos: r.avisos, sinLeer: r.sin_leer };
    subs.forEach((s) => s(estado));
  } catch {
    /* se reintenta en la próxima vuelta */
  }
}

export async function marcarAvisosLeidos() {
  if (!estado.sinLeer) return;
  const ahora = new Date().toISOString();
  estado = {
    avisos: estado.avisos.map((a) => ({ ...a, leida_at: a.leida_at ?? ahora })),
    sinLeer: 0,
  };
  subs.forEach((s) => s(estado));
  await avisosApi.marcarLeidos().catch(() => {});
}

/**
 * CV-34: al abrir la campana, los avisos quedan vistos en el servidor (aunque
 * se toque uno y se cambie de pantalla sin cerrarla). En la lista siguen en
 * negrita hasta que se cierra, para que se note qué es nuevo.
 */
export async function verAvisos() {
  if (!estado.sinLeer) return;
  await avisosApi.marcarLeidos().catch(() => {});
}

/** CV-34: saca los avisos ya vistos de la campana. */
export async function limpiarAvisos() {
  const antes = estado;
  estado = { avisos: estado.avisos.filter((a) => !a.leida_at), sinLeer: estado.sinLeer };
  subs.forEach((s) => s(estado));
  try {
    await avisosApi.limpiar();
  } catch (e) {
    estado = antes;
    subs.forEach((s) => s(estado));
    throw e;
  }
}

export function useAvisos() {
  const [e, setE] = useState(estado);
  useEffect(() => {
    subs.add(setE);
    if (!timer) {
      refrescarAvisos();
      const toca = respaldo();
      timer = setInterval(
        () => document.visibilityState !== 'hidden' && toca() && refrescarAvisos(),
        30_000,
      );
    }
    return () => {
      subs.delete(setE);
      if (subs.size === 0 && timer) {
        clearInterval(timer);
        timer = null;
      }
    };
  }, []);
  return e;
}

// CV-30: la campana, al instante
alCambiar(['avisos'], () => timer && refrescarAvisos());
