/**
 * Anti-robots del registro (Cloudflare Turnstile). Solo aparece si la app
 * tiene VITE_TURNSTILE_SITE_KEY; sin clave, la API igual limita por IP. El
 * token que devuelve el widget viaja en `turnstile` al registrarse.
 */
import { useEffect, useRef } from 'react';

declare global {
  interface Window {
    turnstile?: {
      render: (el: HTMLElement, opts: { sitekey: string; action?: string; callback: (token: string) => void; 'expired-callback'?: () => void; 'error-callback'?: () => void; language?: string; theme?: string }) => string;
      remove: (id: string) => void;
      reset: (id: string) => void;
    };
  }
}

export const TURNSTILE_SITE_KEY = (import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined)?.trim() || '';

const SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

function cargarScript(): Promise<void> {
  if (window.turnstile) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const previo = document.querySelector<HTMLScriptElement>(`script[src="${SCRIPT}"]`);
    if (previo) {
      previo.addEventListener('load', () => resolve());
      previo.addEventListener('error', () => reject(new Error('turnstile')));
      return;
    }
    const s = document.createElement('script');
    s.src = SCRIPT;
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('turnstile'));
    document.head.appendChild(s);
  });
}

/**
 * `accion`: la que revisa la API ("registro"). `reinicio`: al cambiar, el
 * widget saca un token nuevo (cada token sirve una sola vez: si el envío
 * falla, hace falta otro).
 */
export function Turnstile({ onToken, onFallo, accion = 'registro', reinicio = 0 }: { onToken: (token: string | null) => void; onFallo?: (fallo: boolean) => void; accion?: string; reinicio?: number }) {
  const caja = useRef<HTMLDivElement>(null);
  const widget = useRef<string | null>(null);
  useEffect(() => {
    if (!TURNSTILE_SITE_KEY || !caja.current) return;
    let id: string | null = null;
    let vivo = true;
    cargarScript()
      .then(() => {
        if (!vivo || !caja.current || !window.turnstile) return;
        id = window.turnstile.render(caja.current, {
          sitekey: TURNSTILE_SITE_KEY,
          action: accion,
          language: 'es',
          callback: (t) => {
            onFallo?.(false);
            onToken(t);
          },
          'expired-callback': () => onToken(null),
          // Si Cloudflare no puede hacer la comprobación, la pantalla lo dice (antes quedaba esperando sin explicar nada)
          'error-callback': () => {
            onToken(null);
            onFallo?.(true);
          },
        });
        widget.current = id;
      })
      .catch(() => {
        onToken(null);
        onFallo?.(true);
      });
    return () => {
      vivo = false;
      if (id && window.turnstile) window.turnstile.remove(id);
      widget.current = null;
    };
  }, [onToken, onFallo, accion]);
  useEffect(() => {
    if (reinicio && widget.current && window.turnstile) {
      onToken(null);
      window.turnstile.reset(widget.current);
    }
  }, [reinicio, onToken]);
  if (!TURNSTILE_SITE_KEY) return null;
  return <div ref={caja} className="min-h-[65px]" aria-label="Comprobación de que sos una persona" />;
}
