import { useCallback, useEffect, useState } from 'react';

/** Tema de la app: claro (por defecto), oscuro o el del sistema. */
export type Tema = 'claro' | 'oscuro' | 'sistema';
const KEY = 'halyon-tema';
const listeners = new Set<(t: Tema) => void>();

function leer(): Tema {
  try {
    const t = localStorage.getItem(KEY);
    if (t === 'oscuro' || t === 'sistema') return t;
  } catch {
    /* sin localStorage: claro */
  }
  return 'claro';
}

function esOscuro(t: Tema) {
  return t === 'oscuro' || (t === 'sistema' && window.matchMedia('(prefers-color-scheme: dark)').matches);
}

/** T16: la barra del celular sigue al tema elegido, no al del teléfono. */
export const COLOR_BARRA = { claro: '#F8F6F1', oscuro: '#0F0F11' } as const;

function aplicar(t: Tema) {
  const oscuro = esOscuro(t);
  document.documentElement.classList.toggle('dark', oscuro);
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute('content', oscuro ? COLOR_BARRA.oscuro : COLOR_BARRA.claro));
}

export function setTema(t: Tema) {
  try {
    localStorage.setItem(KEY, t);
  } catch {
    /* ignorar */
  }
  aplicar(t);
  listeners.forEach((l) => l(t));
}

/** Tema elegido y si hoy se ve oscuro. */
export function useTema() {
  const [tema, set] = useState<Tema>(leer);
  const [oscuro, setOscuro] = useState(() => esOscuro(leer()));

  useEffect(() => {
    const l = (t: Tema) => {
      set(t);
      setOscuro(esOscuro(t));
    };
    listeners.add(l);
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onSys = () => {
      if (leer() === 'sistema') {
        aplicar('sistema');
        setOscuro(mq.matches);
      }
    };
    mq.addEventListener('change', onSys);
    return () => {
      listeners.delete(l);
      mq.removeEventListener('change', onSys);
    };
  }, []);

  const cambiar = useCallback((t: Tema) => setTema(t), []);
  return { tema, oscuro, setTema: cambiar };
}
