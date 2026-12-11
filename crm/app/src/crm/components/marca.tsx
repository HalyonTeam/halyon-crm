import { Check } from '@/components/iconos';
import { cn } from '@/lib/utils';

/** Colores pensados para que se lean bien con texto blanco encima. */
export const COLORES_MARCA = [
  '#1A1712',
  '#5B4BDB',
  '#0E7C66',
  '#B03A5B',
  '#C2410C',
  '#0369A1',
  '#7C3AED',
  '#4D7C0F',
];

/** Elegir el color de la marca: muestras o uno propio. */
export function ElegirColor({
  valor,
  onCambio,
}: {
  valor: string | null;
  onCambio: (c: string) => void;
}) {
  const propio =
    valor && !COLORES_MARCA.includes(valor.toUpperCase()) ? valor : null;
  return (
    <div
      className="flex flex-wrap items-center gap-2"
      role="radiogroup"
      aria-label="Color de la marca"
    >
      {COLORES_MARCA.map((c) => {
        const elegido = valor?.toUpperCase() === c;
        return (
          <button
            key={c}
            type="button"
            role="radio"
            aria-checked={elegido}
            aria-label={`Color ${c}`}
            onClick={() => onCambio(c)}
            className={cn(
              'flex size-9 items-center justify-center rounded-full ring-offset-2 ring-offset-sheet transition-shadow',
              elegido && 'ring-2 ring-acento',
            )}
            style={{ background: c }}
          >
            {elegido && <Check className="size-4 text-white" strokeWidth={3} />}
          </button>
        );
      })}
      <label
        className={cn(
          'relative flex h-9 cursor-pointer items-center gap-2 rounded-full bg-paper-2 px-3 text-2sm font-medium text-ink-soft hover:text-ink',
          propio && 'pastilla-elegida',
        )}
      >
        <span
          className="size-4 rounded-full border border-line-soft"
          style={{
            background:
              propio ??
              'conic-gradient(red, yellow, lime, aqua, blue, magenta, red)',
          }}
        />
        Otro
        <input
          type="color"
          value={propio ?? '#1A1712'}
          onChange={(e) => onCambio(e.target.value.toUpperCase())}
          className="absolute inset-0 cursor-pointer opacity-0"
          aria-label="Elegir otro color"
        />
      </label>
    </div>
  );
}
