/**
 * CV-72 · La plata de la semana, al costado de Hoy. Solo aparece si la API la
 * mandó: con el permiso de montos del rol (P49) y si la persona no eligió
 * ocultarla en Hoy (Mi cuenta). Turnos y clases: lo facturado a precio de
 * lista, lo que no entró por ausencias y un gráfico de 7 días. Ventas: lo
 * ganado. Siempre comparado con la semana anterior.
 */
import { ArrowDownRight, ArrowUpRight, EyeOff } from '@/components/iconos';
import { Link } from 'react-router-dom';
import type { PlataHoy } from '@/lib/crm-api';
import { monto } from '@/lib/formato';
import { cn } from '@/lib/utils';
import { cambioPorcentual } from './tu-dia-util';

const LETRA = ['D', 'L', 'M', 'M', 'J', 'V', 'S'];
const NOMBRE_DIA = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const diaSemana = (dia: string) => new Date(`${dia}T12:00:00Z`).getUTCDay();

export function PlataDeLaSemana({ plata, conReportes }: { plata: PlataHoy; conReportes: boolean }) {
  const total = plata.tipo === 'turnos' ? plata.semana.facturado : plata.semana.ganado;
  const cambio = cambioPorcentual(total, plata.semana.semana_anterior);
  const dias = plata.semana.dias;
  const max = Math.max(1, ...dias.map((d) => d.valor));
  const titulo = plata.tipo === 'turnos' ? 'Facturado en 7 días' : 'Ganado en 7 días';
  const moneda = plata.tipo === 'ventas' ? (plata.moneda ?? 'ARS') : 'ARS';
  const $ = (v: number) => monto(v, moneda);
  return (
    <section aria-labelledby="plata-titulo" className="flex flex-col gap-3 rounded-2xl border border-borde-suave bg-panel shadow-apoyado p-4" data-plata>
      <div className="flex items-start justify-between gap-2">
        <h2 id="plata-titulo" className="text-2sm font-medium text-ink-soft">
          {titulo}
        </h2>
        <Link to="/crm/ajustes?seccion=cuenta" className="inline-flex items-center gap-1 text-2xs text-ink-faint hover:text-ink" title="Podés ocultar la plata de Hoy en Mi cuenta">
          <EyeOff className="size-3.5" aria-hidden="true" /> Ocultar
        </Link>
      </div>
      <div>
        <p className="text-2xl leading-none font-semibold tracking-[-0.02em] tabular-nums">{$(total)}</p>
        <p className="mt-1.5 flex flex-wrap items-center gap-x-1.5 text-2xs text-ink-soft">
          {cambio == null ? (
            total > 0 ? (
              'La semana pasada no hubo'
            ) : plata.tipo === 'turnos' ? (
              'Todavía nada esta semana, a precio de lista'
            ) : (
              'Todavía nada esta semana'
            )
          ) : (
            <>
              <span className={cn('inline-flex items-center gap-0.5 font-medium', cambio > 0 ? 'text-verde' : cambio < 0 ? 'text-rojo' : 'text-ink-soft')}>
                {cambio > 0 ? <ArrowUpRight className="size-3.5" aria-hidden="true" /> : cambio < 0 ? <ArrowDownRight className="size-3.5" aria-hidden="true" /> : null}
                {cambio > 0 ? `${cambio} % más` : cambio < 0 ? `${-cambio} % menos` : 'Igual'}
              </span>
              que la semana pasada ({$(plata.semana.semana_anterior)})
            </>
          )}
        </p>
      </div>
      <figure>
        <div
          className="flex h-14 items-end gap-1"
          role="img"
          aria-label={`${titulo} por día: ${dias.map((d) => `${NOMBRE_DIA[diaSemana(d.dia)]} ${$(d.valor)}`).join(', ')}`}
        >
          {dias.map((d, i) => (
            <div key={d.dia} className="flex h-full flex-1 flex-col justify-end" title={`${NOMBRE_DIA[diaSemana(d.dia)]}: ${$(d.valor)}`}>
              <div
                className={cn('animar-entrada w-full rounded-[3px]', d.valor === 0 ? 'h-[3px] bg-paper-3' : i === dias.length - 1 ? 'bg-verde' : 'bg-verde/35')}
                style={{ ...(d.valor ? { height: `${Math.max(8, (d.valor / max) * 100)}%` } : {}), animationDelay: `${i * 35}ms` }}
              />
            </div>
          ))}
        </div>
        <div className="mt-1 flex gap-1" aria-hidden="true">
          {dias.map((d, i) => (
            <span key={d.dia} className={cn('flex-1 text-center text-2xs leading-none', i === dias.length - 1 ? 'font-semibold text-ink' : 'text-ink-faint')}>
              {LETRA[diaSemana(d.dia)]}
            </span>
          ))}
        </div>
      </figure>
      {plata.tipo === 'turnos' && plata.semana.perdido_por_ausencias > 0 && (
        <p className="border-t border-line-soft pt-3 text-2sm">
          <span className="font-semibold text-rojo tabular-nums">{monto(plata.semana.perdido_por_ausencias)}</span>{' '}
          <span className="text-ink-soft">no entraron por ausencias.</span>{' '}
          {conReportes && (
          <Link to="/crm/reportes" className="text-ink-soft underline-offset-2 hover:text-ink hover:underline">
            Ver en reportes
          </Link>
          )}
        </p>
      )}
    </section>
  );
}
