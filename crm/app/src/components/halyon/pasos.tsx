/**
 * CV-76 · las piezas que comparten el alta (registro, código, contraseña y los
 * pasos del negocio) y el primer ingreso, para que se sienta un solo recorrido:
 *
 * - `AvanceAlta`: "Paso X de Y", el "Atrás" y la barra en segmentos (la misma
 *   del primer ingreso).
 * - `PasoAnimado`: cada paso entra deslizándose del lado hacia el que se va
 *   (al avanzar, desde la derecha; al volver, desde la izquierda). Solo entra
 *   el nuevo: el anterior se va al instante, así nunca hay dos pasos a la vez
 *   ni saltos de altura. Con "reducir movimiento", aparece sin moverse.
 * - `useBotonSobreElTeclado`: en el iPhone el teclado tapa el botón de abajo
 *   (Android ya achica la página por `interactive-widget`): cuando se abre,
 *   sube la página lo justo para verlo sin tapar el campo que se está llenando.
 */
import { useEffect, type RefObject } from 'react';
import { ArrowLeft } from '@/components/iconos';
import { cn } from '@/lib/utils';

export type Direccion = 'adelante' | 'atras' | null;

/** L1: "Paso 1 de 5 · Confirmá tu mail": la parte del paso, cuando un paso tiene varias pantallas. */
export const textoAvance = (paso: number, total: number, parte?: string) => `Paso ${paso} de ${total}${parte ? ` · ${parte}` : ''}`;

export function AvanceAlta({ paso, total, parte, onAtras, className }: { paso: number; total: number; /** L1: en qué parte del paso está. */ parte?: string; onAtras?: () => void; className?: string }) {
  return (
    <div className={cn('flex flex-col gap-2.5', className)} data-avance-alta>
      <div className="flex h-5 items-center justify-between text-2sm text-ink-soft">
        <span className="tabular-nums" data-avance-texto>
          {textoAvance(paso, total, parte)}
        </span>
        {onAtras && (
          <button type="button" onClick={onAtras} className="-me-1 inline-flex items-center gap-1 rounded-md px-1 transition-colors duration-(--dur-toque) hover:text-ink" data-alta-atras>
            <ArrowLeft className="size-3.5" /> Atrás
          </button>
        )}
      </div>
      <div className="flex gap-1" aria-hidden="true">
        {Array.from({ length: total }, (_, n) => (
          <span key={n} className={cn('h-1 flex-1 rounded-full transition-colors duration-(--dur-media)', n < paso ? 'bg-ink' : 'bg-paper-3')} />
        ))}
      </div>
    </div>
  );
}

/** Envuelve un paso: con `clave` nueva, entra con el deslizamiento de `direccion`. */
export function PasoAnimado({ clave, direccion, className, children }: { clave: string; direccion: Direccion; className?: string; children: React.ReactNode }) {
  return (
    <div key={clave} className={cn(direccion === 'adelante' && 'paso-entra-adelante', direccion === 'atras' && 'paso-entra-atras', className)} data-paso-animado={clave}>
      {children}
    </div>
  );
}

export function useBotonSobreElTeclado(boton: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    let reloj = 0;
    const ajustar = () => {
      const el = boton.current;
      const foco = document.activeElement as HTMLElement | null;
      if (!el || !foco || !/^(INPUT|SELECT|TEXTAREA)$/.test(foco.tagName)) return;
      // Sin teclado abierto no hay nada que acomodar
      if (vv.height > window.innerHeight * 0.85) return;
      const abajo = vv.offsetTop + vv.height;
      const sobra = el.getBoundingClientRect().bottom + 12 - abajo;
      if (sobra <= 0) return;
      // Lo que se puede subir sin que el campo quede tapado arriba
      const lugar = foco.getBoundingClientRect().top - vv.offsetTop - 16;
      const mover = Math.min(sobra, lugar);
      if (mover > 0) window.scrollBy({ top: mover });
    };
    const despues = () => {
      window.clearTimeout(reloj);
      reloj = window.setTimeout(ajustar, 320);
    };
    vv.addEventListener('resize', despues);
    document.addEventListener('focusin', despues);
    return () => {
      window.clearTimeout(reloj);
      vv.removeEventListener('resize', despues);
      document.removeEventListener('focusin', despues);
    };
  }, [boton]);
}
