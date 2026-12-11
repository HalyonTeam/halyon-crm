/** Dibuja las preguntas de `preguntar()` (T1): un solo cuadro para toda la app. */
import { useEffect, useState } from 'react';
import { suscribirPreguntas } from '@/lib/preguntar';
import { ConfirmarAccion } from './confirmar';

export function Preguntador() {
  const [p, setP] = useState<Parameters<Parameters<typeof suscribirPreguntas>[0]>[0]>(null);
  useEffect(() => suscribirPreguntas(setP), []);
  return (
    <ConfirmarAccion
      pedido={p ? { titulo: p.titulo, texto: p.texto, si: p.si, peligro: p.peligro, onSi: () => p.responder(true) } : null}
      onCerrar={() => p?.responder(false)}
    />
  );
}
