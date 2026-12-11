/**
 * Pipo, el copiloto de Halyon (CP-1, CP-2): la burbuja con ojos. Aparece en
 * todo lo que hace la IA (el botón flotante, el editor de Chats, Hoy,
 * Automatizaciones) con el mismo nombre y la misma cara.
 *
 * EstadoIA (PR-11): lo que viene de Pipo se ve distinto según qué pasó:
 * "Sugerencia de Pipo" (todavía no se hizo nada), "✓ Hecho por Pipo" (ya
 * quedó guardado) o "⚠ No se pudo" (falló). Así nadie confunde una propuesta
 * con algo que ya pasó.
 */
import { AlertTriangle, Check } from '@/components/iconos';
import { hace } from '@/lib/formato';
import { cn } from '@/lib/utils';

export const PIPO = 'Pipo';

/**
 * La pastilla de Pipo (UI1, Bloque 17): la carita y la palabra, en un violeta
 * suave que se distingue del buscador y la campana. Va arriba en el celular y
 * arriba de la charla o el mail abierto.
 */
export const CLASE_PASTILLA_PIPO =
  'flex h-8 shrink-0 touch-manipulation items-center gap-1 rounded-full bg-[color-mix(in_oklab,var(--violet-ink)_11%,transparent)] ps-1 pe-2.5 text-2sm font-semibold text-violeta transition-transform duration-150 ease-out select-none active:scale-[0.96]';

const TAMANOS = { xs: 'size-4', sm: 'size-5', md: 'size-8', lg: 'size-12', xl: 'size-20' } as const;

/**
 * La cara de Pipo, quieta (el Pipo oficial del kit web, CV-151). xs y sm usan la
 * imagen chica (para botones). Con movimiento: PipoAnimado (pipo-animado.tsx),
 * solo donde se lo ve grande o en su panel abierto.
 */
export function PipoCara({ tamano = 'md', className }: { tamano?: keyof typeof TAMANOS; className?: string }) {
  const chica = tamano === 'xs' || tamano === 'sm';
  return (
    <img
      src={chica ? '/pipo/pipo-64.webp' : tamano === 'xl' ? '/pipo/pipo-192.webp' : '/pipo/pipo-160.webp'}
      alt=""
      aria-hidden="true"
      draggable={false}
      className={cn('shrink-0 select-none', TAMANOS[tamano], className)}
    />
  );
}

export type PosePipo = 'senala' | 'ok' | 'festeja' | 'yo' | 'saluda';

/**
 * Pipo de cuerpo entero en una pose del kit (CV-151, Maxi 11/10): para que en
 * una misma pantalla no se repita la misma cara. "senala" apunta a la derecha
 * (a un botón al lado), "ok" para lo que salió bien, "festeja" para un logro.
 * Quieta (sale de crm/dev/pipo-kit.sh, 160 px).
 */
export function PipoPose({ pose, className }: { pose: PosePipo; className?: string }) {
  return <img src={`/pipo/pose-${pose}-160.webp`} alt="" aria-hidden="true" width={160} height={160} loading="lazy" decoding="async" draggable={false} className={cn('shrink-0 select-none', className)} />;
}

export type EstadoIA = 'sugerencia' | 'aplicado' | 'fallo';

/**
 * Marca de estado de lo que hizo o propone Pipo (PR-11). `cuando`: para
 * "Hecho por Pipo · hace 3 minutos". `accion`: el botón de la sugerencia
 * (Aplicar, Usar…).
 */
export function MarcaIA({ estado, cuando, accion, motivo, className }: { estado: EstadoIA; cuando?: string | null; accion?: React.ReactNode; motivo?: string | null; className?: string }) {
  if (estado === 'sugerencia') {
    return (
      <span className={cn('inline-flex flex-wrap items-center gap-1.5 text-2xs font-medium text-violeta', className)}>
        <PipoCara tamano="xs" /> Sugerencia de {PIPO}
        {accion && <span className="text-ink-faint">·</span>}
        {accion}
      </span>
    );
  }
  if (estado === 'aplicado') {
    return (
      <span className={cn('inline-flex items-center gap-1.5 text-2xs font-medium text-verde', className)}>
        <Check className="size-3.5" strokeWidth={2.5} /> Hecho por {PIPO}
        {cuando && <span className="font-normal text-ink-soft">· {hace(cuando)}</span>}
      </span>
    );
  }
  return (
    <span className={cn('inline-flex items-center gap-1.5 text-2xs font-medium text-rojo', className)}>
      <AlertTriangle className="size-3.5" /> No se pudo{motivo ? `: ${motivo}` : ''}
    </span>
  );
}

/** Tarjeta con lo que propone Pipo: se distingue de lo que ya está hecho. */
export function TarjetaIA({ estado = 'sugerencia', children, pie, className, ...resto }: { estado?: EstadoIA; children: React.ReactNode; pie?: React.ReactNode; className?: string } & Omit<React.HTMLAttributes<HTMLDivElement>, 'className' | 'children'>) {
  return (
    <div
      {...resto}
      className={cn(
        'flex flex-col gap-2 rounded-xl border px-3 py-2.5',
        estado === 'sugerencia' && 'border-violeta/30 bg-[color-mix(in_oklab,var(--violet-ink)_6%,transparent)]',
        estado === 'aplicado' && 'border-verde/30 bg-verde-bg',
        estado === 'fallo' && 'border-rojo/30 bg-rojo-bg',
        className,
      )}
    >
      {children}
      {pie}
    </div>
  );
}
