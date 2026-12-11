/**
 * Pipo flotando abajo a la derecha en la compu (Maxi, 04/10: "como en la
 * landing"). Abre el panel de Pipo y se esconde mientras está abierto.
 *
 * Maxi (11/10): Pipo solo, sin pastilla ni burbuja alrededor, con el mismo
 * movimiento del panel abierto, y siempre anclado abajo a la derecha. Antes
 * (A14, 09/10) subía por el borde para esquivar los botones de abajo, pero al
 * scrollear quedaba a distintas alturas o desaparecía: ahora la página deja
 * lugar abajo para que nada quede debajo de él (ver app-shell).
 *
 * CaraConOjos (la carita que parpadea) se usa en la barra del celular.
 */
import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useAsistenteAbierto } from '@/crm/lib/asistente-store';
import { cn } from '@/lib/utils';
import { PIPO } from './pipo';
import { PipoAnimado } from './pipo-animado';

/** La carita con los ojos que parpadean (cada 3 a 7 segundos). */
export function CaraConOjos({ className }: { className?: string }) {
  const [cerrados, setCerrados] = useState(false);
  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    let reloj = 0;
    const siguiente = () => {
      reloj = window.setTimeout(() => {
        if (!document.hidden) {
          setCerrados(true);
          window.setTimeout(() => setCerrados(false), 140);
        }
        siguiente();
      }, 2800 + Math.random() * 4200);
    };
    siguiente();
    return () => window.clearTimeout(reloj);
  }, []);
  return (
    <span className={cn('pipo-cara-flota relative block shrink-0', className)} aria-hidden="true">
      <img src="/pipo/pipo-sin-ojos.webp" alt="" width={192} height={192} draggable={false} className="block size-full select-none" />
      {/* CV-151: los ojos del Pipo del kit (el derecho, más cerca, se ve un poco más grande) */}
      {(['left-[30.6%] top-[46.5%] h-[14.5%] w-[7.7%]', 'left-[49.5%] top-[43.3%] h-[17.5%] w-[9.6%]'] as const).map((pos) => (
        <span
          key={pos}
          className={cn('absolute origin-[50%_60%] rounded-full bg-white shadow-[0_0_3px_rgba(255,255,255,0.9)] transition-transform duration-[90ms]', pos, cerrados && 'scale-y-[0.12]')}
        />
      ))}
    </span>
  );
}

/** En Chats y Correo no va: tapaba "Enviar" y ahí Pipo ya está en la cabecera de la charla. */
const SIN_FLOTANTE = ['/crm/chats', '/crm/correo'];
/** Las pantallas de alto completo (Turnos, Agenda) no dejan lugar abajo: ahí Pipo flota encima. */
const ALTO_COMPLETO = ['/crm/turnos', '/crm/agenda'];

/** ¿La página deja lugar abajo para Pipo flotante? (así nada queda debajo de él al llegar al final) */
export function dejaLugarAPipo(ruta: string) {
  return ![...SIN_FLOTANTE, ...ALTO_COMPLETO].some((r) => ruta.startsWith(r));
}

export function PipoFlotante() {
  const [abierto, setAbierto] = useAsistenteAbierto();
  const { pathname } = useLocation();
  if (SIN_FLOTANTE.some((r) => pathname.startsWith(r))) return null;
  return (
    <button
      type="button"
      onClick={() => setAbierto(true)}
      aria-label={`Preguntale a ${PIPO}`}
      data-pipo-flotante
      title={`Preguntale a ${PIPO}`}
      className={cn(
        'fixed right-5 bottom-5 z-40 hidden size-16 touch-manipulation items-center justify-center drop-shadow-[0_8px_14px_rgba(21,18,31,0.22)] transition-[opacity,transform] duration-200 ease-out select-none hover:-translate-y-0.5 active:scale-[0.94] lg:flex',
        abierto && 'pointer-events-none translate-y-4 scale-95 opacity-0',
      )}
    >
      <PipoAnimado variante="chico" demora={600} className="size-[72px]" />
    </button>
  );
}
