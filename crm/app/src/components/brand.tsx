import { ATRIBUCION, MARCA, partesDelNombre } from '@/lib/marca';
import { cn } from '@/lib/utils';

/** La Y de Halyon (ícono, CV-46), con el trazo en tinta o en blanco según el tema. */
export function HalyonMark({ size = 28, className }: { size?: number; className?: string }) {
  return (
    <span className={cn('inline-flex shrink-0', className)} style={{ width: size, height: size }} aria-hidden="true">
      <img src="/brand/icono.svg" alt="" width={size} height={size} className="size-full select-none dark:hidden" draggable={false} />
      <img src="/brand/icono-blanco.svg" alt="" width={size} height={size} className="hidden size-full select-none dark:block" draggable={false} />
    </span>
  );
}

/** El logo de letras de Halyon (CV-31: HALYON con el brazo de la Y en violeta), claro u oscuro según el tema. Se le da el alto con className. */
export function HalyonLetras({ className }: { className?: string }) {
  return (
    <span className={cn('inline-flex shrink-0', className)}>
      <img src="/brand/halyon-letras.svg" alt={MARCA.nombreCorto} className="h-full w-auto select-none dark:hidden" draggable={false} />
      <img src="/brand/halyon-letras-blanco.svg" alt={MARCA.nombreCorto} className="hidden h-full w-auto select-none dark:block" draggable={false} />
    </span>
  );
}

/** El nombre del producto (MARCA, ON6): la primera palabra fuerte y el resto suave (si el nombre tiene dos palabras). */
export function HalyonNombre({ className }: { className?: string }) {
  const [fuerte, suave] = partesDelNombre();
  return (
    <span className={cn('font-semibold tracking-[-0.02em] text-ink', className)}>
      {fuerte}
      {suave && <> <span className="text-ink-soft font-medium">{suave}</span></>}
    </span>
  );
}

/**
 * Firma de Halyon Team: va en el pie del login, del menú lateral y de las
 * páginas públicas. No reemplaza la marca del negocio que usa el CRM.
 */
export function HalyonFirma({ className }: { className?: string }) {
  // CV-33: discreta, con la Y, y "Hecho en Argentina" abajo de todo
  return (
    <div className={cn('text-2xs leading-5 text-ink-soft', className)}>
      <div className="inline-flex flex-wrap items-center gap-x-1">
        Desarrollado por
        <a
          href={ATRIBUCION.url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 font-semibold text-ink underline decoration-dotted underline-offset-2 hover:decoration-solid"
        >
          <HalyonMark size={12} />
          {ATRIBUCION.nombre}
        </a>
      </div>
      <div>
        Hecho en Argentina <span aria-label="bandera de Argentina">🇦🇷</span>
      </div>
    </div>
  );
}

/**
 * El pie de las pantallas del CRM (04/10, como en las maquetas): una línea
 * chica al final del contenido en la compu y dos líneas centradas en el celular.
 */
export function PieHalyon({ className }: { className?: string }) {
  return (
    <footer className={cn('flex flex-col items-center gap-0.5 text-2xs text-ink-faint sm:flex-row sm:items-center sm:gap-1.5', className)}>
      <span>
        Desarrollado por{' '}
        <a href={ATRIBUCION.url} target="_blank" rel="noopener noreferrer" className="font-medium text-ink-soft underline decoration-dotted underline-offset-2 hover:decoration-solid">
          {ATRIBUCION.nombre}
        </a>
      </span>
      <span className="hidden sm:inline" aria-hidden="true">
        ·
      </span>
      <span>
        Hecho en Argentina <span aria-label="bandera de Argentina">🇦🇷</span>
      </span>
    </footer>
  );
}
