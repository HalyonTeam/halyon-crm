import { cn } from '@/lib/utils';

/**
 * Encabezado de cada pantalla: título a la izquierda y acciones a la derecha.
 * Queda pegado arriba al hacer scroll (en compu).
 */
export function ContentHeader({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className="border-b border-line-soft bg-paper/90 backdrop-blur-md lg:sticky lg:top-0 lg:z-20">
      <div
        className={cn(
          'container-fluid flex min-h-14 flex-wrap items-center justify-between gap-x-3 gap-y-2 py-2.5',
          className,
        )}
      >
        {children}
      </div>
    </div>
  );
}

/** Título + descripción opcional para el encabezado. */
export function PageTitle({ title, description, icon }: { title: string; description?: string; icon?: React.ReactNode }) {
  return (
    <div className="flex min-w-0 items-center gap-2.5">
      {icon}
      <div className="min-w-0">
        <h1 className="sr-only">{title}</h1>
        {description && <p className="truncate text-2sm text-ink-soft">{description}</p>}
      </div>
    </div>
  );
}
