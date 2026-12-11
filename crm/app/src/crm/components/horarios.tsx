import { Plus, X } from '@/components/iconos';
import { ElegirHora } from '@/components/halyon/fecha';
import type { Horarios } from '@/lib/crm-api';
import { cn } from '@/lib/utils';
import { Switch } from '@/components/ui/switch';

const DIAS = [
  'Domingo',
  'Lunes',
  'Martes',
  'Miércoles',
  'Jueves',
  'Viernes',
  'Sábado',
];
const ORDEN = [1, 2, 3, 4, 5, 6, 0];

/** Revisa que cada franja termine después de empezar. */
export function horariosValidos(h: Horarios) {
  return Object.values(h).every((fs) => fs.every(([a, b]) => a && b && a < b));
}

/**
 * Horarios de atención por día: cada día se prende o se apaga y puede tener
 * una o más franjas (ej. de 9 a 13 y de 16 a 20).
 */
export function EditorHorarios({
  valor,
  onCambio,
  deshabilitado,
}: {
  valor: Horarios;
  onCambio: (h: Horarios) => void;
  deshabilitado?: boolean;
}) {
  const set = (d: number, fs: [string, string][]) =>
    onCambio({ ...valor, [String(d)]: fs });

  return (
    <ul className="flex flex-col divide-y divide-line-soft">
      {ORDEN.map((d) => {
        const fs = valor[String(d)] ?? [];
        const abierto = fs.length > 0;
        return (
          <li
            key={d}
            className="flex flex-col gap-2 py-2.5 sm:flex-row sm:items-start sm:gap-4"
          >
            <label className="flex w-36 shrink-0 items-center gap-3 sm:h-9 lg:h-8">
              <Switch
                checked={abierto}
                disabled={deshabilitado}
                onCheckedChange={(v) => set(d, v ? [['09:00', '18:00']] : [])}
                aria-label={`${DIAS[d]}: ${abierto ? 'abierto' : 'cerrado'}`}
              />
              <span
                className={cn(
                  'text-sm',
                  abierto ? 'font-medium' : 'text-ink-soft',
                )}
              >
                {DIAS[d]}
              </span>
            </label>
            {abierto ? (
              <div className="flex flex-1 flex-col gap-1.5">
                {fs.map(([a, b], i) => (
                  <div key={i} className="flex flex-wrap items-center gap-2">
                    <ElegirHora
                      paso={15}
                      desde="00:00"
                      hasta="23:45"
                      value={a}
                      disabled={deshabilitado}
                      onChange={(h) =>
                        set(
                          d,
                          fs.map((f, j) =>
                            j === i ? [h, f[1]] : f,
                          ),
                        )
                      }
                      className={cn(
                        'w-[7.5rem] lg:h-8',
                        a >= b && 'border-rojo',
                      )}
                      aria-label={`${DIAS[d]}: desde`}
                    />
                    <span className="text-2sm text-ink-soft">a</span>
                    <ElegirHora
                      paso={15}
                      desde="00:00"
                      hasta="23:45"
                      value={b}
                      disabled={deshabilitado}
                      onChange={(h) =>
                        set(
                          d,
                          fs.map((f, j) =>
                            j === i ? [f[0], h] : f,
                          ),
                        )
                      }
                      className={cn(
                        'w-[7.5rem] lg:h-8',
                        a >= b && 'border-rojo',
                      )}
                      aria-label={`${DIAS[d]}: hasta`}
                    />
                    {fs.length > 1 && (
                      <button
                        type="button"
                        disabled={deshabilitado}
                        onClick={() =>
                          set(
                            d,
                            fs.filter((_, j) => j !== i),
                          )
                        }
                        className="flex size-9 shrink-0 items-center justify-center rounded-md text-ink-faint hover:bg-paper-2 hover:text-rojo lg:size-8"
                        aria-label="Sacar esta franja"
                      >
                        <X className="size-4" />
                      </button>
                    )}
                    {i === fs.length - 1 && fs.length < 4 && (
                      <button
                        type="button"
                        disabled={deshabilitado}
                        onClick={() =>
                          set(d, [
                            ...fs,
                            [
                              b < '16:00' ? '16:00' : b,
                              b < '16:00' ? '20:00' : '23:00',
                            ],
                          ])
                        }
                        className="inline-flex h-9 items-center gap-1 rounded-md px-2 text-2sm text-ink-soft hover:bg-paper-2 hover:text-ink lg:h-8"
                        title="Agregar otra franja (ej. de tarde)"
                      >
                        <Plus className="size-3.5" /> Franja
                      </button>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <span className="text-2sm text-ink-soft sm:leading-9">
                Cerrado
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
