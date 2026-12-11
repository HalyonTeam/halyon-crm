/**
 * C3 (Maxi, 10/10): pasar lista de una clase de una sola vez. Los anotados y los
 * fijos, cada uno con "Vino" o "No vino", y "Guardar asistencia". Hace lo mismo
 * que marcar de a uno (suma en la tarjeta de fidelidad y, si con eso la completa,
 * lo pregunta), pero todo junto. Los fijos se pasan a turno de esa clase primero.
 */
import { useState } from 'react';
import { Check, UserX } from '@/components/iconos';
import { toast } from 'sonner';
import { ApiError, fijasApi, turnosApi, type ApiTurno, type ClaseDelDia, type FijoEnClase } from '@/lib/crm-api';
import { preguntar } from '@/lib/preguntar';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog';
import { nombreEnAgenda } from './util';

type Asistencia = 'vino' | 'no_vino';
type Fila = { clave: string; nombre: string; turno?: ApiTurno; fijo?: FijoEnClase; antes: Asistencia | null };

const ESTADO: Record<Asistencia, 'completed' | 'no_show'> = { vino: 'completed', no_vino: 'no_show' };

export function filasDeLaLista(anotados: ApiTurno[], fijos: FijoEnClase[]): Fila[] {
  const antes = (t: ApiTurno): Asistencia | null => (t.status === 'completed' ? 'vino' : t.status === 'no_show' ? 'no_vino' : null);
  return [
    ...fijos.map((f) => ({ clave: `fijo-${f.inscripcion_id}`, nombre: f.nombre, fijo: f, antes: null })),
    ...anotados.map((t) => ({ clave: t.id, nombre: nombreEnAgenda(t), turno: t, antes: antes(t) })),
  ];
}

export function PasarLista({ clase, anotados, abierto, onCerrar, onListo }: { clase: ClaseDelDia; anotados: ApiTurno[]; abierto: boolean; onCerrar: () => void; onListo: () => void }) {
  const filas = filasDeLaLista(anotados, clase.fijos ?? []);
  // Arranca con lo que ya estaba marcado y, si no, "vino" (lo más común)
  const [marcas, setMarcas] = useState<Record<string, Asistencia>>(() => Object.fromEntries(filas.map((f) => [f.clave, f.antes ?? 'vino'])));
  const [guardando, setGuardando] = useState(false);
  const vinieron = filas.filter((f) => (marcas[f.clave] ?? 'vino') === 'vino').length;

  async function guardar() {
    setGuardando(true);
    let sellos = 0;
    let fallas = 0;
    try {
      for (const f of filas) {
        const marca = marcas[f.clave] ?? 'vino';
        if (f.antes === marca) continue;
        try {
          const id = f.turno?.id ?? (await fijasApi.clase(f.fijo!.inscripcion_id, { inicio: clase.inicio })).id;
          try {
            const r = await turnosApi.cambiarConTarjeta(id, { estado: ESTADO[marca] });
            if (r.tarjeta) sellos++;
          } catch (e) {
            // AU-62: con este "vino" completa la tarjeta: se pregunta, como al marcar de a uno
            if (e instanceof ApiError && e.code === 'completa_tarjeta' && (await preguntar(`${f.nombre}: ${e.message}`, { titulo: '¿Completar la tarjeta?', si: 'Sí, sumar' }))) {
              await turnosApi.cambiarConTarjeta(id, { estado: ESTADO[marca], confirmar_premio: true });
              sellos++;
            } else if (!(e instanceof ApiError && e.code === 'completa_tarjeta')) throw e;
          }
        } catch {
          fallas++;
        }
      }
      if (fallas) toast.error(`No pudimos guardar ${fallas === 1 ? 'a una persona' : `a ${fallas} personas`}. Probá de nuevo.`);
      else toast.success(`Lista guardada: ${vinieron === 1 ? 'vino 1' : `vinieron ${vinieron}`} de ${filas.length}${sellos ? ` · ${sellos === 1 ? 'sumó 1 tarjeta' : `sumaron ${sellos} tarjetas`}` : ''}`);
      onListo();
      if (!fallas) onCerrar();
    } finally {
      setGuardando(false);
    }
  }

  return (
    <Dialog open={abierto} onOpenChange={(v) => !v && onCerrar()}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-md" data-pasar-lista>
        <DialogTitle>
          Pasar lista · {clase.nombre} {clase.hora}
        </DialogTitle>
        <DialogDescription>Marcá quién vino. Al guardar, suma en la tarjeta de fidelidad de quienes vinieron.</DialogDescription>
        <div className="mb-1 flex justify-end">
          <Button variant="ghost" size="sm" onClick={() => setMarcas(Object.fromEntries(filas.map((f) => [f.clave, 'vino'])))} data-todos-vinieron>
            <Check /> Vinieron todos
          </Button>
        </div>
        <ul className="flex flex-col divide-y divide-line-soft rounded-xl bg-caja-2 px-3">
          {filas.map((f) => {
            const marca = marcas[f.clave] ?? 'vino';
            return (
              <li key={f.clave} className="flex items-center gap-3 py-2.5" data-alumno={f.nombre}>
                <span className="min-w-0 flex-1 truncate text-sm font-medium">
                  {f.nombre}
                  {f.fijo && <span className="ms-1.5 text-2xs font-normal text-ink-soft">fijo</span>}
                </span>
                <span className="flex shrink-0 gap-1 rounded-full bg-panel p-0.5 shadow-apoyado" role="radiogroup" aria-label={`Asistencia de ${f.nombre}`}>
                  {(
                    [
                      ['vino', 'Vino', Check],
                      ['no_vino', 'No vino', UserX],
                    ] as const
                  ).map(([id, nombre, Icono]) => (
                    <button
                      key={id}
                      type="button"
                      role="radio"
                      aria-checked={marca === id}
                      onClick={() => setMarcas((m) => ({ ...m, [f.clave]: id }))}
                      className={cn(
                        'inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-2sm font-medium transition-colors',
                        marca === id ? (id === 'vino' ? 'bg-verde-bg text-verde' : 'bg-rojo-bg text-rojo') : 'text-ink-soft hover:text-ink',
                      )}
                      data-marca={id}
                    >
                      <Icono className="size-3.5" /> {nombre}
                    </button>
                  ))}
                </span>
              </li>
            );
          })}
        </ul>
        <DialogFooter className="mt-2">
          <Button variant="ghost" onClick={onCerrar}>
            Cancelar
          </Button>
          <Button disabled={guardando || !filas.length} onClick={guardar} data-guardar-asistencia>
            {guardando ? 'Guardando…' : 'Guardar asistencia'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
