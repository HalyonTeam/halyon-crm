import { useEffect, useState } from 'react';
import { negocioApi } from '@/lib/crm-api';

/** L3: el rubro que la empresa eligió en el alta (para los ejemplos de servicios). null si no hay o mientras carga. */
export function useRubroAlta(): string | null {
  const [rubro, setRubro] = useState<string | null>(null);
  useEffect(() => {
    let vivo = true;
    negocioApi
      .get()
      .then((n) => vivo && setRubro(n.rubro ?? null))
      .catch(() => {});
    return () => {
      vivo = false;
    };
  }, []);
  return rubro;
}
