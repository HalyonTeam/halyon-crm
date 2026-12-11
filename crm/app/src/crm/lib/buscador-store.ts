import { useEffect, useState } from 'react';

/** Abre y cierra el buscador (⌘K) desde cualquier botón de la app. */
let abierto = false;
const subs = new Set<(v: boolean) => void>();

export function setBuscadorAbierto(v: boolean) {
  abierto = v;
  subs.forEach((s) => s(v));
}

export function useBuscador(): [boolean, (v: boolean) => void] {
  const [v, setV] = useState(abierto);
  useEffect(() => {
    subs.add(setV);
    return () => {
      subs.delete(setV);
    };
  }, []);
  return [v, setBuscadorAbierto];
}
