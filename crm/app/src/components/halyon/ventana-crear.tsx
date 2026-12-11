/**
 * CV-156 (11/10, Maxi): las ventanas de crear (oportunidad, producto,
 * proyecto o propiedad) con el mismo estilo que "Nuevo contacto": arriba el
 * ícono y el título, el nombre grande sin recuadro como primer campo, los
 * datos en dos columnas y abajo Cancelar y el botón negro con ⌘↵.
 */
import { Plus, TriangleAlert, X } from '@/components/iconos';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

/** El recuadro de los campos comunes, igual al de "Nuevo contacto". */
export const CLASE_CAMPO =
  'h-10 w-full rounded-xl border border-borde-suave bg-panel px-3 text-sm text-ink placeholder:text-ink-faint focus:border-ink/30 focus:outline-none focus:ring-2 focus:ring-ink/10';

export function VentanaCrear({
  open,
  onOpenChange,
  icono: Icono,
  titulo,
  descripcion,
  onGuardar,
  guardando,
  textoBoton,
  textoGuardando = 'Guardando…',
  deshabilitado,
  editando = false,
  error,
  pie,
  ancho = 'sm:max-w-xl',
  children,
  ...resto
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  icono: React.ComponentType<{ className?: string }>;
  titulo: string;
  /** Para lectores de pantalla (lo que se ve va debajo del nombre grande). */
  descripcion: string;
  onGuardar: () => void | Promise<void>;
  guardando: boolean;
  textoBoton: string;
  textoGuardando?: string;
  deshabilitado?: boolean;
  /** Editando: sin el "+" en el botón. */
  editando?: boolean;
  error?: string | null;
  /** Algo a la izquierda del pie (por ejemplo "Crear otro después"). */
  pie?: React.ReactNode;
  ancho?: string;
  children: React.ReactNode;
} & Record<`data-${string}`, string | boolean | undefined>) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={cn('max-h-[92dvh] gap-0 overflow-hidden p-0', ancho)} {...resto}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!deshabilitado && !guardando) void onGuardar();
          }}
          onKeyDown={(e) => {
            // ⌘↵ / Ctrl+↵ guarda desde cualquier campo
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              if (!deshabilitado && !guardando) void onGuardar();
            }
          }}
          className="flex max-h-[92dvh] flex-col"
        >
          <header className="flex items-center gap-2 border-b border-line-soft px-5 py-3.5 pe-12">
            <span className="flex size-7 items-center justify-center rounded-lg bg-paper-2 text-ink-soft">
              <Icono className="size-4" />
            </span>
            <DialogTitle className="text-base font-semibold">{titulo}</DialogTitle>
            <DialogDescription className="sr-only">{descripcion}</DialogDescription>
          </header>

          <div className="flex flex-1 flex-col gap-5 overflow-y-auto px-5 py-5">{children}</div>

          {error && (
            <p role="alert" className="mx-5 mb-3 flex items-start gap-2 rounded-md bg-rojo-bg px-3 py-2 text-2sm text-rojo">
              <TriangleAlert className="mt-0.5 size-4 shrink-0" /> {error}
            </p>
          )}
          <footer className="flex flex-wrap items-center gap-2 border-t border-line-soft px-5 py-3.5 max-sm:pb-[calc(0.875rem+env(safe-area-inset-bottom))]">
            {pie}
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} className="ms-auto">
              Cancelar
            </Button>
            <Button type="submit" disabled={guardando || deshabilitado} className="gap-2">
              {!guardando && !editando && <Plus className="size-4" />}
              {guardando ? textoGuardando : textoBoton}
              <kbd className="hidden rounded bg-white/15 px-1.5 text-2xs font-medium sm:inline">⌘↵</kbd>
            </Button>
          </footer>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * El nombre grande, sin recuadro, con su ícono redondo a la izquierda y una
 * línea de ayuda abajo (como el nombre de "Nuevo contacto").
 */
export function TituloGrande({
  id,
  etiqueta,
  icono: Icono,
  valor,
  onCambio,
  placeholder,
  ayuda,
  maxLength,
  imagen,
  ...resto
}: {
  id: string;
  /** Para lectores de pantalla. */
  etiqueta: string;
  icono: React.ComponentType<{ className?: string }>;
  valor: string;
  onCambio: (v: string) => void;
  placeholder: string;
  ayuda?: React.ReactNode;
  maxLength?: number;
  /** En lugar del ícono (por ejemplo, la foto del producto). */
  imagen?: React.ReactNode;
} & Record<`data-${string}`, string | boolean | undefined>) {
  return (
    <div className="flex items-center gap-4">
      {imagen ?? (
        <span className="flex size-14 shrink-0 items-center justify-center rounded-full bg-paper-3 text-ink-soft" aria-hidden="true">
          <Icono className="size-6" />
        </span>
      )}
      <div className="min-w-0 flex-1">
        <label htmlFor={id} className="sr-only">
          {etiqueta}
        </label>
        <input
          id={id}
          value={valor}
          onChange={(e) => onCambio(e.target.value)}
          placeholder={placeholder}
          maxLength={maxLength}
          autoComplete="off"
          autoFocus
          className="w-full bg-transparent text-2xl font-semibold tracking-tight text-ink placeholder:text-ink-faint focus:outline-none"
          {...resto}
        />
        {ayuda && <p className="text-2sm text-ink-soft">{ayuda}</p>}
      </div>
    </div>
  );
}

/** Un campo con su nombre arriba (y la cruz para sacarlo, si se agregó con "Agregar"). */
export function Campo({ id, label, opcional, onSacar, children, className }: { id?: string; label: string; opcional?: boolean; onSacar?: () => void; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <span className="flex items-center justify-between">
        <label htmlFor={id} className="text-2sm font-medium text-ink">
          {label}
          {opcional && <span className="font-normal text-ink-soft"> (opcional)</span>}
        </label>
        {onSacar && (
          <button type="button" onClick={onSacar} aria-label={`Sacar ${label.toLowerCase()}`} className="flex size-6 items-center justify-center rounded-full text-ink-faint hover:bg-paper-2 hover:text-ink">
            <X className="size-3.5" />
          </button>
        )}
      </span>
      {children}
    </div>
  );
}

/** La fila "Agregar" con los campos que faltan, en pastillas. */
export function Agregar({ opciones, onSumar }: { opciones: { k: string; nombre: string; icono: React.ComponentType<{ className?: string }> }[]; onSumar: (k: string) => void }) {
  if (!opciones.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5" data-agregar-campos>
      <span className="me-1 text-2sm text-ink-soft">Agregar</span>
      {opciones.map(({ k, nombre, icono: Icono }) => (
        <button
          key={k}
          type="button"
          onClick={() => onSumar(k)}
          data-agregar={k}
          className="inline-flex h-8 items-center gap-1.5 rounded-full border border-borde-suave bg-panel px-3 text-2sm font-medium text-ink transition-colors hover:bg-paper-2"
        >
          <Icono className="size-3.5 text-ink-soft" /> {nombre}
        </button>
      ))}
    </div>
  );
}
