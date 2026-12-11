/**
 * Desplegable con el diseño de Halyon (en lugar del <select> del navegador).
 * Acepta "ninguno" (null) con su propio texto, que Radix no permite como "".
 */
import { cn } from '@/lib/utils';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

const NADA = '__nada__';

export function Eleccion<T extends string>({
  valor,
  onCambio,
  opciones,
  vacio,
  etiqueta,
  deshabilitado,
  className,
  tamanio = 'md',
  id,
}: {
  valor: T | null | undefined;
  onCambio: (v: T | null) => void;
  opciones: Array<{ valor: T; nombre: string }>;
  /** Texto de "ninguno" (si no se pasa, no se puede dejar vacío). */
  vacio?: string;
  /** Para lectores de pantalla cuando no hay <label> alrededor. */
  etiqueta?: string;
  deshabilitado?: boolean;
  className?: string;
  tamanio?: 'sm' | 'md' | 'lg';
  id?: string;
}) {
  return (
    <Select
      value={valor ?? (vacio ? NADA : undefined)}
      onValueChange={(v) => onCambio(v === NADA ? null : (v as T))}
      disabled={deshabilitado}
      indicatorPosition="right"
    >
      <SelectTrigger
        id={id}
        size={tamanio}
        aria-label={etiqueta}
        className={cn('border-line-strong', className)}
      >
        <SelectValue placeholder={vacio} />
      </SelectTrigger>
      <SelectContent>
        {vacio && (
          <SelectItem value={NADA} className="text-ink-soft">
            {vacio}
          </SelectItem>
        )}
        {opciones.map((o) => (
          <SelectItem key={o.valor} value={o.valor}>
            {o.nombre}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
