import { useEffect, useState } from 'react';

/** ¿Coincide la media query? Se actualiza al cambiar el tamaño de la ventana. */
export function useMedia(query: string): boolean {
  const [coincide, setCoincide] = useState(
    () => typeof window !== 'undefined' && window.matchMedia(query).matches,
  );
  useEffect(() => {
    const mq = window.matchMedia(query);
    const cambio = () => setCoincide(mq.matches);
    cambio();
    mq.addEventListener('change', cambio);
    return () => mq.removeEventListener('change', cambio);
  }, [query]);
  return coincide;
}

/** Compu: 1024 px o más (donde aparece el menú lateral). */
export const useEsCompu = () => useMedia('(min-width: 1024px)');
