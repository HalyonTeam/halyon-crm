/**
 * CV-65: pestañas para las secciones largas de Configuración (como Equipo y
 * permisos y Configurar turnos). La pestaña elegida queda en la dirección
 * (?pestana=…), así un link lleva directo y "atrás" no la pierde.
 */
import { useLayoutEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { LucideIcon } from '@/components/iconos';
import { cn } from '@/lib/utils';

export type Pestana<T extends string> = { id: T; nombre: string; icono?: LucideIcon };

/** La pestaña de la dirección (si no es una de estas, la primera) y cómo cambiarla. */
export function usePestana<T extends string>(pestanas: readonly Pestana<T>[]): [T, (id: T) => void] {
  const [params, setParams] = useSearchParams();
  const pedida = params.get('pestana');
  const primera = pestanas[0]!.id;
  const actual = (pestanas.find((p) => p.id === pedida)?.id ?? primera) as T;
  const ir = (id: T) => {
    const p = new URLSearchParams(params);
    if (id === primera) p.delete('pestana');
    else p.set('pestana', id);
    setParams(p, { replace: true });
  };
  return [actual, ir];
}

export function BarraDePestanas<T extends string>({
  pestanas,
  actual,
  onCambio,
  etiqueta,
}: {
  pestanas: readonly Pestana<T>[];
  actual: T;
  onCambio: (id: T) => void;
  etiqueta: string;
}) {
  return (
    <Segmentado
      opciones={pestanas.map(({ id, nombre, icono }) => ({ id, nombre, icono }))}
      actual={actual}
      onCambio={onCambio}
      etiqueta={etiqueta}
      rol="tab"
      ancho
    />
  );
}

/**
 * El control segmentado de la casa: carril en píldora de 36 px y lo elegido
 * en una píldora blanca apoyada (tanda 2, 10/10; antes, esquina de 6 y gris).
 * Sin negrita. Sirve para
 * "Lo mío / Todo el equipo", "Tablero / Lista", "Responder / Nota interna" y
 * las pestañas de Configuración. Reemplaza las copias a mano de bg-paper-2 p-1.
 */
export function Segmentado<T extends string>({
  opciones,
  actual,
  onCambio,
  etiqueta,
  rol = 'radio',
  ancho = false,
  className,
}: {
  /** `datos`: atributos data-* propios de cada opción (los usan las pruebas y los scripts de crm/dev) */
  opciones: readonly { id: T; nombre: React.ReactNode; icono?: LucideIcon; cantidad?: number; datos?: Record<`data-${string}`, string> }[];
  actual: T;
  onCambio: (id: T) => void;
  etiqueta: string;
  /** "tab" si cambia lo que se ve abajo (pestañas), "radio" si elige un valor */
  rol?: 'tab' | 'radio';
  /** en el celular ocupa todo el ancho y reparte los segmentos */
  ancho?: boolean;
  className?: string;
}) {
  // Tanda 2 (pasada de movimiento): lo elegido es una píldora que se desliza al cambiar,
  // en vez de saltar. Se mide el botón elegido; la primera vez se ubica sin animar.
  const carril = useRef<HTMLDivElement>(null);
  const [pildora, setPildora] = useState<{ x: number; y: number; w: number; h: number; animar: boolean } | null>(null);
  useLayoutEffect(() => {
    const c = carril.current;
    if (!c) return;
    const medir = () => {
      const b = c.querySelector<HTMLElement>('[data-elegido="true"]');
      if (!b) return setPildora(null);
      // También la altura: en el celular algunas van en dos filas (la píldora no ocupa las dos)
      setPildora((antes) => ({ x: b.offsetLeft, y: b.offsetTop, w: b.offsetWidth, h: b.offsetHeight, animar: !!antes }));
    };
    medir();
    const ro = new ResizeObserver(medir);
    ro.observe(c);
    return () => ro.disconnect();
  }, [actual, opciones.length]);
  return (
    <div
      ref={carril}
      className={cn(
        'relative isolate flex h-9 max-w-full shrink-0 gap-0.5 overflow-x-auto rounded-full bg-caja-2 p-1 [scrollbar-width:none]',
        // w-fit: dentro de una caja que no es flex, el carril se estiraba y quedaba un pedazo gris vacío al final
        ancho ? 'self-stretch sm:w-fit sm:self-start' : 'w-fit self-start',
        className,
      )}
      role={rol === 'tab' ? 'tablist' : 'radiogroup'}
      aria-label={etiqueta}
    >
      {pildora && (
        <span
          aria-hidden="true"
          className={cn('segmento-elegido pointer-events-none absolute top-0 left-0 -z-10 rounded-full motion-reduce:transition-none', pildora.animar && 'transition-[transform,width,height] duration-(--dur-media) ease-(--ease-mover)')}
          style={{ width: pildora.w, height: pildora.h, transform: `translate(${pildora.x}px, ${pildora.y}px)` }}
        />
      )}
      {opciones.map(({ id, nombre, icono: Icono, cantidad, datos }) => {
        const elegido = actual === id;
        return (
          <button
            key={id}
            type="button"
            role={rol}
            {...(rol === 'tab' ? { 'aria-selected': elegido } : { 'aria-checked': elegido })}
            onClick={() => onCambio(id)}
            data-pestana-seccion={id}
            data-elegido={elegido}
            {...datos}
            className={cn(
              'flex h-7 shrink-0 items-center justify-center gap-1.5 rounded-full px-3.5 text-2sm font-medium whitespace-nowrap transition-[color,background-color,box-shadow] duration-150',
              ancho && 'flex-1 sm:flex-none sm:px-4',
              // Sin la píldora medida todavía (el primer cuadro), el elegido se pinta solo
              elegido ? (pildora ? 'text-ink' : 'segmento-elegido') : 'text-ink-soft hover:text-ink',
            )}
          >
            {/* en el celular, con cuatro o más, sin ícono: así entran sin deslizar (con tres o menos, el ícono queda) */}
            {Icono && <Icono className={cn('size-4', opciones.length > 3 && 'hidden sm:block')} />}
            {nombre}
            {cantidad !== undefined && cantidad > 0 && <span className="text-ink-faint tabular-nums">{cantidad}</span>}
          </button>
        );
      })}
    </div>
  );
}
