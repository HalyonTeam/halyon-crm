/**
 * Gráficos del Inicio del Super Admin (CV-71): barras por mes, sin librerías
 * (divs, como el panel de Hoy). Cada tarjeta: título, el número del mes, la
 * diferencia con el mes anterior y las barras de los últimos meses.
 */
import { ArrowDownRight, ArrowUpRight } from '@/components/iconos';
import { Link } from 'react-router-dom';
import { cn } from '@/lib/utils';

const MES_CORTO = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const MES_LARGO = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** "2026-10" → "oct". */
export const mesCorto = (mes: string) => MES_CORTO[Number(mes.slice(5, 7)) - 1] ?? mes;
/** "2026-10" → "octubre". */
export const mesLargo = (mes: string) => MES_LARGO[Number(mes.slice(5, 7)) - 1] ?? mes;

export type Serie = {
  nombre: string;
  /** Clase del color de la barra (ej. "bg-ink", "bg-violeta/70"). */
  clase: string;
  valores: number[];
};

/**
 * Barras por mes. Con dos series, van apiladas (la primera abajo). El mes
 * actual (el último) va resaltado y el resto más suave.
 */
export function BarrasMes({
  meses,
  series,
  formato = (n) => n.toLocaleString('es-AR'),
  descripcion,
  agrupadas = false,
}: {
  meses: string[];
  series: Serie[];
  formato?: (n: number) => string;
  descripcion: string;
  /** Las series lado a lado en vez de apiladas (cuando no se suman, como nuevas y bajas). */
  agrupadas?: boolean;
}) {
  const totales = meses.map((_, i) => series.reduce((s, x) => s + (x.valores[i] ?? 0), 0));
  const max = agrupadas ? Math.max(...series.flatMap((x) => x.valores), 0) : Math.max(...totales, 0);
  const ultimo = meses.length - 1;
  return (
    <figure className="min-w-0">
      <div
        className="flex h-28 items-end gap-1.5 sm:gap-2"
        role="img"
        aria-label={`${descripcion}: ${meses.map((m, i) => `${mesLargo(m)} ${formato(totales[i])}`).join(', ')}`}
      >
        {meses.map((m, i) => {
          // Hasta el 82 %: arriba queda lugar para el número del mes actual
          const alto = max > 0 ? (totales[i] / max) * 82 : 0;
          return (
            <div
              key={m}
              className="group/barra relative flex h-full min-w-0 flex-1 flex-col justify-end"
              title={`${mesLargo(m)}: ${series.length > 1 ? series.map((s) => `${s.nombre} ${formato(s.valores[i] ?? 0)}`).join(' · ') : formato(totales[i])}`}
            >
              {agrupadas ? (
                <div className="flex h-full items-end gap-[3px]">
                  {series.map((x) => {
                    const v = x.valores[i] ?? 0;
                    return (
                      <div key={x.nombre} className="flex h-full min-w-0 flex-1 flex-col justify-end">
                        {i === ultimo && v > 0 && (
                          <span className="mb-1 text-center text-2xs font-semibold tabular-nums" aria-hidden="true">
                            {formato(v)}
                          </span>
                        )}
                        <div
                          className={cn(
                            'w-full rounded-[3px] transition-opacity',
                            v === 0 ? 'h-[3px] bg-paper-3' : x.clase,
                            v > 0 && (i === ultimo ? 'opacity-100' : 'opacity-40 group-hover/barra:opacity-75'),
                          )}
                          style={v > 0 ? { height: `${Math.max(6, (v / max) * 82)}%` } : undefined}
                        />
                      </div>
                    );
                  })}
                </div>
              ) : null}
              {!agrupadas && i === ultimo && totales[i] > 0 && (
                <span className="mb-1 text-right text-2xs font-semibold whitespace-nowrap tabular-nums sm:text-center" aria-hidden="true">
                  {formato(totales[i])}
                </span>
              )}
              {agrupadas ? null : totales[i] === 0 ? (
                <div className="h-[3px] w-full rounded-[3px] bg-paper-3" />
              ) : (
                <div
                  className={cn(
                    'flex w-full flex-col-reverse overflow-hidden rounded-[4px] transition-opacity',
                    i === ultimo ? 'opacity-100' : 'opacity-40 group-hover/barra:opacity-75',
                  )}
                  style={{ height: `${Math.max(6, alto)}%` }}
                >
                  {series.map((s) =>
                    (s.valores[i] ?? 0) > 0 ? (
                      <div key={s.nombre} className={cn('w-full', s.clase)} style={{ flexGrow: s.valores[i] }} />
                    ) : null,
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
      <div className="mt-1.5 flex gap-1.5 sm:gap-2" aria-hidden="true">
        {meses.map((m, i) => (
          <span
            key={m}
            className={cn('min-w-0 flex-1 text-center text-2xs leading-none', i === ultimo ? 'font-semibold text-ink' : 'text-ink-faint')}
          >
            {mesCorto(m)}
          </span>
        ))}
      </div>
      {series.length > 1 && (
        <figcaption className="mt-3 flex flex-wrap gap-x-4 gap-y-1" aria-hidden="true">
          {series.map((s) => (
            <span key={s.nombre} className="flex items-center gap-1.5 text-2xs text-ink-soft">
              <span className={cn('size-2 rounded-full', s.clase)} />
              {s.nombre}
              <span className="font-medium text-ink tabular-nums">{formato(s.valores[ultimo] ?? 0)}</span>
            </span>
          ))}
        </figcaption>
      )}
    </figure>
  );
}

/** "+3 vs. septiembre" en verde, "−2" en rojo (o al revés si bajar es bueno). */
export function Diferencia({
  actual,
  anterior,
  mesAnterior,
  formato = (n) => n.toLocaleString('es-AR'),
  bajarEsBueno = false,
}: {
  actual: number;
  anterior: number;
  mesAnterior: string;
  formato?: (n: number) => string;
  bajarEsBueno?: boolean;
}) {
  const d = Math.round((actual - anterior) * 100) / 100;
  if (d === 0) return <span className="text-2xs text-ink-faint">igual que en {mesLargo(mesAnterior)}</span>;
  const sube = d > 0;
  const bueno = sube !== bajarEsBueno;
  const Icono = sube ? ArrowUpRight : ArrowDownRight;
  return (
    <span className={cn('inline-flex items-center gap-0.5 text-2xs font-medium', bueno ? 'text-verde' : 'text-rojo')}>
      <Icono className="size-3.5" strokeWidth={2.2} />
      {sube ? '+' : '−'}
      {formato(Math.abs(d))}
      <span className="font-normal text-ink-soft">&nbsp;vs. {mesLargo(mesAnterior)}</span>
    </span>
  );
}

/** Tarjeta de un gráfico: título, número grande, nota y el gráfico. */
export function TarjetaGrafico({
  titulo,
  valor,
  nota,
  a,
  children,
  pie,
}: {
  titulo: string;
  valor: string;
  nota?: React.ReactNode;
  /** Adónde lleva "Ver" (opcional). */
  a?: { to: string; texto: string };
  children: React.ReactNode;
  pie?: React.ReactNode;
}) {
  return (
    <section className="flex min-w-0 flex-col gap-4 rounded-2xl border border-borde-suave bg-panel shadow-apoyado p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-2sm font-medium text-ink-soft">{titulo}</h2>
          <p className="mt-1 text-[1.75rem] leading-none font-semibold tracking-[-0.02em] tabular-nums">{valor}</p>
          {nota && <div className="mt-1.5">{nota}</div>}
        </div>
        {a && (
          <Link to={a.to} className="shrink-0 text-2sm font-medium text-ink-soft hover:text-ink">
            {a.texto}
          </Link>
        )}
      </div>
      {children}
      {pie && <div className="border-t border-line-soft pt-3">{pie}</div>}
    </section>
  );
}

/** Reparto de un total en filas con barra (ej. gasto de IA por función). */
export function Reparto({ filas, formato }: { filas: Array<{ nombre: string; valor: number }>; formato: (n: number) => string }) {
  const visibles = filas.filter((f) => f.valor > 0);
  if (!visibles.length) return null;
  const max = Math.max(...visibles.map((f) => f.valor));
  return (
    <ul className="flex flex-col gap-1.5">
      {visibles.map((f) => (
        <li key={f.nombre} className="flex items-center gap-2 text-2xs">
          <span className="w-[112px] shrink-0 truncate text-ink-soft" title={f.nombre}>
            {f.nombre}
          </span>
          <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-paper-3" aria-hidden="true">
            <span className="block h-full rounded-full bg-ink/55" style={{ width: `${Math.max(6, (f.valor / max) * 100)}%` }} />
          </span>
          <span className="w-16 shrink-0 text-right font-medium tabular-nums">{formato(f.valor)}</span>
        </li>
      ))}
    </ul>
  );
}
