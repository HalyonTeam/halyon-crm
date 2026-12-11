/**
 * Actualizaciones sin que se note (P11).
 *
 * Después de publicar una versión nueva, la app que alguien tiene abierta
 * sigue siendo la vieja, y las pantallas que se bajan al abrirlas pueden no
 * existir más (archivo con otro nombre): la pantalla quedaba en blanco.
 * - Si una pantalla no se puede bajar, se recarga una vez (la sesión no se
 *   pierde: el login vive en el navegador).
 * - Cada 5 minutos (y al volver a la pestaña) se mira /version.json: si hay
 *   otra versión, se actualiza sola en el próximo cambio de pantalla, nunca
 *   en medio de algo que se está escribiendo.
 */
import { lazy, useEffect, type ComponentType } from 'react';
import { useLocation } from 'react-router-dom';

export const VERSION: string = typeof __HALYON_VERSION__ === 'string' ? __HALYON_VERSION__ : 'dev';
const CLAVE = 'halyon-recargado-at';

/** ¿Se puede recargar? No más de una vez cada 30 s (así nunca entra en un bucle). */
export function puedeRecargar(ahora: number, ultima: string | null, ventanaMs = 30_000): boolean {
  return !ultima || !(ahora - Number(ultima) < ventanaMs);
}

export function recargarUnaVez(): boolean {
  let ultima: string | null = null;
  try {
    ultima = sessionStorage.getItem(CLAVE);
  } catch {
    /* sin sessionStorage */
  }
  if (!puedeRecargar(Date.now(), ultima)) return false;
  try {
    sessionStorage.setItem(CLAVE, String(Date.now()));
  } catch {
    /* sin sessionStorage */
  }
  window.location.reload();
  return true;
}

/** Como React.lazy, pero si la pantalla no se puede bajar recarga una vez. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function lazyConReintento<T extends ComponentType<any>>(fabrica: () => Promise<{ default: T }>) {
  return lazy(() =>
    fabrica().catch((err: unknown) => {
      if (recargarUnaVez()) return new Promise<{ default: T }>(() => {});
      throw err;
    }),
  );
}

/** ¿La versión publicada es otra que la que está corriendo? */
export function esOtraVersion(actual: string, remota: unknown): boolean {
  return actual !== 'dev' && typeof remota === 'string' && remota.length > 0 && remota !== actual;
}

let hayNueva = false;

export async function revisarVersion(): Promise<boolean> {
  if (VERSION === 'dev' || hayNueva) return hayNueva;
  try {
    const r = await fetch(`${import.meta.env.BASE_URL}version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (r.ok) hayNueva = esOtraVersion(VERSION, ((await r.json()) as { version?: unknown }).version);
  } catch {
    /* sin red: se prueba la próxima */
  }
  return hayNueva;
}

/** Va en el armazón de la app: revisa la versión y actualiza al cambiar de pantalla. */
export function useActualizacionSilenciosa() {
  const { pathname } = useLocation();

  useEffect(() => {
    if (VERSION === 'dev') return;
    const cada = window.setInterval(() => void revisarVersion(), 5 * 60_000);
    const alVolver = () => document.visibilityState === 'visible' && void revisarVersion();
    document.addEventListener('visibilitychange', alVolver);
    // Error al bajar una parte de la app (Vite lo avisa con este evento)
    const alFallarCarga = (e: Event) => {
      if (recargarUnaVez()) e.preventDefault();
    };
    window.addEventListener('vite:preloadError', alFallarCarga);
    return () => {
      window.clearInterval(cada);
      document.removeEventListener('visibilitychange', alVolver);
      window.removeEventListener('vite:preloadError', alFallarCarga);
    };
  }, []);

  useEffect(() => {
    if (hayNueva) recargarUnaVez();
  }, [pathname]);
}
