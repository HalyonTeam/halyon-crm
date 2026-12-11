/**
 * La tarjeta de fidelidad como la ve el cliente (T4, Bloques 12 y 15): un
 * pase digital con la marca del negocio (su color y su logo), como los de
 * Google Wallet o Apple Wallet. Con sellos, un casillero por visita; con
 * puntos, una barra hasta el premio. Se usa en la configuración (vista
 * previa), en la ficha del cliente y en la página pública.
 */
import { useRef } from 'react';
import { iniciales } from '@/lib/iniciales';
import { Check, Gift } from '@/components/iconos';
import { sellosNuevosDesde } from '@/crm/lib/movimiento';
import { colores } from '@/lib/color-marca';
import { cn } from '@/lib/utils';

export interface DatosTarjeta {
  tipo: 'sellos' | 'puntos';
  saldo: number;
  meta: number;
  premio: string;
}

/** "sello" / "sellos" o "punto" / "puntos". */
export const unidad = (tipo: 'sellos' | 'puntos', n: number) => (tipo === 'puntos' ? (n === 1 ? 'punto' : 'puntos') : n === 1 ? 'sello' : 'sellos');

/** "Le faltan 3 sellos para: Un corte gratis" o "Tiene el premio listo". */
export function textoDeAvance(t: DatosTarjeta, persona: 'vos' | 'el' = 'el') {
  const faltan = Math.max(0, t.meta - t.saldo);
  if (!faltan) return persona === 'vos' ? `¡Ya tenés tu premio! ${t.premio}` : `Tiene el premio listo: ${t.premio}`;
  const verbo = persona === 'vos' ? (faltan === 1 ? 'Te falta' : 'Te faltan') : faltan === 1 ? 'Le falta' : 'Le faltan';
  return `${verbo} ${faltan} ${unidad(t.tipo, faltan)} para: ${t.premio}`;
}

/** Cuántas columnas de sellos: que entren parejos (hasta 30 sellos). */
export const columnasDeSellos = (meta: number) => (meta <= 6 ? meta : meta <= 10 ? (meta % 2 ? 5 : meta / 2) : meta <= 12 ? 6 : meta <= 16 ? 8 : 10);

/**
 * B8: desde qué sello animar. Cuando el saldo sube mientras la tarjeta está a
 * la vista (se sumó un sello), los nuevos entran con un "pop"; al abrirla o si
 * baja (una corrección), quedan quietos.
 */
function useSellosNuevos(saldo: number): number {
  const antes = useRef(saldo);
  const desde = useRef(saldo);
  desde.current = sellosNuevosDesde(antes.current, desde.current, saldo);
  antes.current = saldo;
  return desde.current;
}


export function TarjetaFidelidad({
  negocio,
  nombre,
  color,
  logo,
  className,
  persona = 'el',
  ...t
}: DatosTarjeta & { negocio: string; nombre?: string | null; color?: string | null; logo?: string | null; className?: string; persona?: 'vos' | 'el' }) {
  const lista = t.saldo >= t.meta;
  const marca = colores(color ?? null);
  const columnas = columnasDeSellos(t.meta);
  const nuevosDesde = useSellosNuevos(t.saldo);
  // Tanda 2 (10/10): una tarjeta de verdad. Toda del color del negocio, con luz arriba a la
  // izquierda y sombra abajo (profundidad), y los sellos estampados sobre ella: el sello puesto
  // va del color del texto de la tarjeta (blanco sobre oscuro, oscuro sobre claro), un poco girado.
  const fondo = `radial-gradient(120% 90% at 0% 0%, rgb(255 255 255 / 0.22), transparent 55%), linear-gradient(150deg, color-mix(in oklab, ${marca.fondo} 88%, white) 0%, ${marca.fondo} 45%, color-mix(in oklab, ${marca.fondo} 72%, black) 100%)`;
  return (
    <div
      className={cn(
        'relative isolate overflow-hidden rounded-[28px] shadow-[inset_0_1px_0_rgb(255_255_255/0.28),inset_0_0_0_1px_rgb(255_255_255/0.08),0_2px_4px_rgb(0_0_0/0.08),0_28px_56px_-26px_rgb(0_0_0/0.55)]',
        className,
      )}
      style={{ background: fondo, color: marca.texto }}
      data-tarjeta-fidelidad
    >
      <span className="pointer-events-none absolute -end-16 -top-20 -z-10 size-56 rounded-full bg-current opacity-[0.07]" aria-hidden="true" />
      <span className="pointer-events-none absolute -end-6 top-16 -z-10 size-28 rounded-full bg-current opacity-[0.06]" aria-hidden="true" />

      {/* El frente: la marca y el saldo */}
      <div className="flex flex-col gap-6 px-5 pt-5">
        <div className="flex items-center gap-3">
          {logo ? (
            <img src={logo} alt="" className="size-11 shrink-0 rounded-2xl bg-white object-contain p-1 shadow-[0_2px_8px_rgb(0_0_0/0.18)]" />
          ) : (
            <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-current/15 text-base font-bold">{iniciales(negocio)}</span>
          )}
          <div className="min-w-0">
            <p className="truncate text-base font-semibold">{negocio}</p>
            <p className="truncate text-2xs opacity-75">Tarjeta de fidelidad</p>
          </div>
        </div>
        <div className="flex items-end justify-between gap-3">
          <div className="min-w-0">
            <p className="text-2xs tracking-[0.08em] uppercase opacity-70">{nombre ? 'Tarjeta de' : 'Tu tarjeta'}</p>
            <p className="truncate text-xl leading-tight font-semibold">{nombre ?? ''}</p>
          </div>
          <p className="shrink-0 text-right leading-none" data-saldo>
            <span className="text-[2rem] font-semibold tracking-[-0.03em] tabular-nums">{t.saldo}</span>
            <span className="text-base font-medium opacity-70"> / {t.meta}</span>
            <span className="mt-1 block text-2xs opacity-75">{unidad(t.tipo, t.meta)}</span>
          </p>
        </div>
      </div>

      {/* Los sellos o la barra, sobre la misma tarjeta */}
      <div className="flex flex-col gap-4 px-5 pt-5 pb-5">
        {t.tipo === 'sellos' ? (
          <div className="grid gap-2.5" style={{ gridTemplateColumns: `repeat(${columnas}, minmax(0, 1fr))` }} aria-hidden="true">
            {Array.from({ length: t.meta }, (_, i) => {
              const puesto = i < t.saldo;
              const ultimo = i === t.meta - 1;
              const recien = puesto && i >= nuevosDesde;
              return (
                <span
                  key={i}
                  className={cn(
                    'grid aspect-square w-full max-w-14 place-items-center justify-self-center rounded-full transition-colors',
                    puesto ? 'shadow-[0_3px_8px_rgb(0_0_0/0.22),inset_0_-2px_0_rgb(0_0_0/0.08)]' : 'border-[1.5px] border-dashed border-current/35 bg-current/[0.07]',
                    recien && 'animar-sello',
                  )}
                  data-sello-nuevo={recien || undefined}
                  // Si se suman varios juntos, entran de a uno (60 ms entre cada uno)
                  style={puesto ? { background: marca.texto, color: marca.fondo, animationDelay: recien ? `${(i - nuevosDesde) * 60}ms` : undefined } : undefined}
                >
                  {/* Un poco girado, como un sello de goma (cada uno distinto, siempre igual) */}
                  <span className="grid size-full place-items-center" style={puesto ? { transform: `rotate(${((i * 37) % 17) - 8}deg)` } : undefined}>
                    {puesto ? <Check className="size-[45%]" strokeWidth={3} /> : ultimo ? <Gift className="size-[45%] opacity-75" strokeWidth={1.8} /> : null}
                  </span>
                </span>
              );
            })}
          </div>
        ) : (
          <div className="h-3 overflow-hidden rounded-full bg-current/15" aria-hidden="true">
            {/* B8: se llena con transform (no con el ancho), así no mueve el diseño */}
            <div className="barra-avance h-full w-full rounded-full" style={{ transform: `translateX(-${100 - Math.min(100, (t.saldo / t.meta) * 100)}%)`, background: marca.texto }} />
          </div>
        )}

        <p
          className={cn('flex items-center gap-2 rounded-2xl px-3.5 py-2.5 text-2sm', lista ? 'font-semibold' : 'bg-current/10')}
          style={lista ? { background: marca.texto, color: marca.fondo } : undefined}
        >
          <Gift className="size-4 shrink-0" strokeWidth={1.8} />
          <span className={cn(!lista && 'opacity-90')}>{textoDeAvance(t, persona)}</span>
        </p>
      </div>
    </div>
  );
}
