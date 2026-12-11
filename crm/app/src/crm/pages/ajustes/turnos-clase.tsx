/**
 * Lo propio de una clase (T1, Bloque 12): cuántos lugares tiene y en qué
 * días y horas se da. Va dentro del formulario del servicio.
 */
import { useState } from 'react';
import { Plus, X } from '@/components/iconos';
import { ElegirHora } from '@/components/halyon/fecha';
import { DIAS_SEMANA, ORDEN_DIAS } from '@/crm/pages/turnos/util';
import { Button } from '@/components/ui/button';
import { pastilla } from './estilos';

export type HorariosFijos = Record<string, string[]>;

const CUPOS = [4, 6, 8, 10, 12, 15, 20, 30];

export function ElegirCupo({ valor, onCambio }: { valor: number; onCambio: (n: number) => void }) {
  const opciones = [...new Set([...CUPOS, valor])].sort((a, b) => a - b);
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-2sm font-medium">Lugares por clase</span>
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Lugares por clase">
        {opciones.map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={valor === n}
            data-cupo={n}
            onClick={() => onCambio(n)}
            className={pastilla(valor === n, 'min-w-10 tabular-nums')}
          >
            {n}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Cuántas clases por semana quedaron cargadas. */
export const clasesPorSemana = (h: HorariosFijos | null | undefined) => Object.values(h ?? {}).reduce((s, hs) => s + (hs?.length ?? 0), 0);

/** "Lun y mié 18:00 · Sáb 10:00" (agrupa los días que tienen las mismas horas). */
export function resumenDeClase(h: HorariosFijos | null | undefined): string {
  const grupos = new Map<string, number[]>();
  for (const d of ORDEN_DIAS) {
    const horas = [...(h?.[String(d)] ?? [])].sort();
    if (!horas.length) continue;
    const k = horas.join(' y ');
    grupos.set(k, [...(grupos.get(k) ?? []), d]);
  }
  const corto = (d: number) => DIAS_SEMANA[d].slice(0, 3).toLowerCase();
  const lista = (ds: number[]) => (ds.length === 1 ? corto(ds[0]) : `${ds.slice(0, -1).map(corto).join(', ')} y ${corto(ds[ds.length - 1])}`);
  return [...grupos.entries()].map(([horas, ds]) => `${lista(ds).replace(/^./, (c) => c.toUpperCase())} ${horas}`).join(' · ');
}

export function EditorDeClase({ valor, onCambio }: { valor: HorariosFijos; onCambio: (h: HorariosFijos) => void }) {
  const [nueva, setNueva] = useState<Record<number, string>>({});
  const horasDe = (d: number) => [...(valor[String(d)] ?? [])].sort();
  const poner = (d: number, hs: string[]) => onCambio({ ...valor, [String(d)]: [...new Set(hs)].sort() });

  return (
    <div className="flex flex-col gap-1.5" data-horarios-clase>
      <span className="text-2sm font-medium">
        Días y horas <span className="font-normal text-ink-soft">(si lo dejás vacío, se ofrece en todo el horario de atención)</span>
      </span>
      <ul className="flex flex-col divide-y divide-line-soft rounded-md border border-line-soft">
        {ORDEN_DIAS.map((d) => (
          <li key={d} className="flex flex-wrap items-center gap-2 px-3 py-2">
            <span className="w-20 shrink-0 text-2sm">{DIAS_SEMANA[d]}</span>
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
              {horasDe(d).map((h) => (
                <span key={h} className="inline-flex h-7 items-center gap-1 rounded-full bg-paper-2 ps-2.5 pe-1 text-2xs font-medium tabular-nums">
                  {h}
                  <button type="button" onClick={() => poner(d, horasDe(d).filter((x) => x !== h))} className="grid size-5 place-items-center rounded-full text-ink-soft hover:bg-line-soft hover:text-ink" aria-label={`Sacar ${DIAS_SEMANA[d]} ${h}`}>
                    <X className="size-3" />
                  </button>
                </span>
              ))}
              {!horasDe(d).length && <span className="text-2xs text-ink-soft">Sin clase</span>}
            </div>
            <div className="flex items-center gap-1">
              <ElegirHora paso={15} desde="06:00" hasta="23:00" value={nueva[d] ?? ''} onChange={(h) => setNueva((x) => ({ ...x, [d]: h }))} className="w-24" aria-label={`Hora de la clase del ${DIAS_SEMANA[d].toLowerCase()}`} />
              <Button
                type="button"
                size="icon"
                variant="outline"
                disabled={!nueva[d]}
                data-agregar-hora={d}
                onClick={() => {
                  poner(d, [...horasDe(d), nueva[d]]);
                  setNueva((x) => ({ ...x, [d]: '' }));
                }}
                aria-label={`Agregar la hora al ${DIAS_SEMANA[d].toLowerCase()}`}
              >
                <Plus className="size-4" />
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
