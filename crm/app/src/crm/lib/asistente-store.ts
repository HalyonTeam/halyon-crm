import { useEffect, useState } from 'react';

/** Abre y cierra el asistente de IA desde cualquier botón (en el celular está arriba, EXP-03). */
let abierto = false;
const subs = new Set<(v: boolean) => void>();

export function setAsistenteAbierto(v: boolean) {
  abierto = v;
  subs.forEach((s) => s(v));
}

export function useAsistenteAbierto(): [boolean, (v: boolean) => void] {
  const [v, setV] = useState(abierto);
  useEffect(() => {
    subs.add(setV);
    return () => {
      subs.delete(setV);
    };
  }, []);
  return [v, setAsistenteAbierto];
}
