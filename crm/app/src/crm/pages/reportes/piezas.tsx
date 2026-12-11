import { cn } from '@/lib/utils';
import { Vacio } from '@/components/halyon/piezas';

export const TEXTO_PERIODO: Record<string, string> = {
  '7d': 'En los últimos 7 días',
  '30d': 'En los últimos 30 días',
  mes: 'Este mes',
  '90d': 'En los últimos 90 días',
  anio: 'Este año',
};

/** Barra horizontal (rediseño 04/10): gruesa y redonda, sobre un fondo apenas marcado. */
export function Barra({
  valor,
  maximo,
  tono = 'ink',
  color,
  gruesa = false,
}: {
  valor: number;
  maximo: number;
  tono?: 'ink' | 'rojo' | 'violeta' | 'ambar' | 'verde';
  /** Color propio (ej. el de cada persona del equipo). */
  color?: string | null;
  /** La de "Hasta dónde llegan" (más alta, como en la maqueta) */
  gruesa?: boolean;
}) {
  const ancho = maximo && valor > 0 ? Math.max(2, (valor / maximo) * 100) : 0;
  const clase = {
    ink: 'bg-ink/70',
    rojo: 'bg-rojo/70',
    violeta: 'bg-violeta/70',
    ambar: 'bg-amarillo',
    verde: 'bg-verde',
  }[tono];
  return (
    <div className={cn('flex-1 overflow-hidden rounded-full bg-paper-3/70', gruesa ? 'h-3.5' : 'h-2.5')} aria-hidden="true">
      <div className={cn('h-full rounded-full', !color && clase)} style={{ width: `${ancho}%`, ...(color ? { background: color } : {}) }} />
    </div>
  );
}

/** Un número del resumen de arriba: qué es, el número grande y la aclaración. */
export function Metrica({
  titulo,
  valor,
  nota,
  alerta,
}: {
  titulo: string;
  valor: string;
  nota?: string;
  alerta?: boolean;
}) {
  return (
    <div className="flex min-w-0 flex-col">
      <dt className="text-sm text-ink-soft">{titulo}</dt>
      <dd className={cn('text-cifra font-semibold tracking-[-0.02em] tabular-nums', alerta && 'text-rojo')}>{valor}</dd>
      {nota && <dd className="text-2sm text-ink-soft">{nota}</dd>}
    </div>
  );
}

/** Lista de nombres con su barra y cantidad. */
export function ListaBarras({
  filas,
  tono = 'ink',
  vacio,
  ancho = 'w-[120px]',
  pie,
}: {
  filas: { nombre: string; cantidad: number }[];
  tono?: 'ink' | 'rojo' | 'violeta' | 'ambar' | 'verde';
  vacio: string;
  ancho?: string;
  pie?: React.ReactNode;
}) {
  if (!filas.length) return <Vacio compacto titulo={vacio} />;
  const max = Math.max(...filas.map((f) => f.cantidad));
  return (
    <div className="flex flex-col gap-2.5">
      {filas.map((f) => (
        <div key={f.nombre} className="flex items-center gap-3">
          <span
            className={cn('shrink-0 truncate text-sm', ancho)}
            title={f.nombre}
          >
            {f.nombre}
          </span>
          <Barra valor={f.cantidad} maximo={max} tono={tono} />
          <span className="w-10 shrink-0 text-right text-sm tabular-nums">
            {f.cantidad}
          </span>
        </div>
      ))}
      {pie && <p className="mt-auto pt-1 text-2xs text-ink-soft">{pie}</p>}
    </div>
  );
}
