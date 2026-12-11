import { useEffect, useState } from 'react';
import { ElegirFechaHora } from '@/components/halyon/fecha';
import { Check, Pencil } from '@/components/iconos';
import { toast } from 'sonner';
import { leadsApi } from '@/lib/crm-api';
import { useWorkspace } from '@/crm/hooks/use-workspace';
import { ejemploProximoPaso } from '@/crm/lib/pipo-rubro';
import { cuando, vencido } from '@/lib/formato';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

function aLas10(diasDesdeHoy: number) {
  const d = new Date();
  d.setDate(d.getDate() + diasDesdeHoy);
  d.setHours(10, 0, 0, 0);
  return d;
}

function proximoLunes() {
  const d = new Date();
  const faltan = (8 - d.getDay()) % 7 || 7;
  return aLas10(faltan);
}

const RAPIDAS: { nombre: string; fecha: () => Date }[] = [
  {
    nombre: 'Hoy',
    fecha: () => {
      const d = new Date();
      d.setMinutes(0, 0, 0);
      d.setHours(Math.min(d.getHours() + 2, 19));
      return d;
    },
  },
  { nombre: 'Mañana', fecha: () => aLas10(1) },
  { nombre: 'En 3 días', fecha: () => aLas10(3) },
  { nombre: 'El lunes', fecha: proximoLunes },
  { nombre: 'En 2 semanas', fecha: () => aLas10(14) },
];

function aInputFecha(d: Date) {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

/**
 * Próximo paso de una oportunidad (lo que hay que hacer y cuándo). Toda
 * oportunidad abierta tiene que tener uno para no enfriarse.
 */
export function ProximoPaso({
  leadId,
  accion,
  fecha,
  onGuardado,
  compacto = false,
}: {
  leadId: string;
  accion: string | null;
  fecha: string | null;
  onGuardado: () => void;
  compacto?: boolean;
}) {
  const { workspace } = useWorkspace();
  const [editando, setEditando] = useState(false);
  const [texto, setTexto] = useState(accion ?? '');
  const [cuandoEs, setCuandoEs] = useState<string>(
    fecha ? aInputFecha(new Date(fecha)) : aInputFecha(aLas10(1)),
  );
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    if (!editando) {
      setTexto(accion ?? '');
      setCuandoEs(
        fecha ? aInputFecha(new Date(fecha)) : aInputFecha(aLas10(1)),
      );
    }
  }, [accion, fecha, editando]);

  async function guardar(nuevoTexto: string | null, nuevaFecha: string | null) {
    setGuardando(true);
    try {
      await leadsApi.update(leadId, {
        proxima_accion: nuevoTexto,
        proxima_accion_at: nuevaFecha
          ? new Date(nuevaFecha).toISOString()
          : null,
      });
      onGuardado();
      return true;
    } catch (e) {
      toast.error(`No se pudo guardar: ${(e as Error).message}`);
      return false;
    } finally {
      setGuardando(false);
    }
  }

  if (!editando) {
    const atrasado = vencido(fecha);
    return (
      <div
        className={cn(
          'flex items-start gap-2 rounded-md',
          !compacto && 'bg-paper-2 px-3 py-2.5',
        )}
      >
        <div className="min-w-0 flex-1">
          {accion ? (
            <>
              <p className="text-sm leading-snug">{accion}</p>
              {fecha && (
                <p
                  className={cn(
                    'mt-0.5 text-2xs',
                    atrasado ? 'font-semibold text-rojo' : 'text-ink-soft',
                  )}
                >
                  {cuando(fecha)}
                  {atrasado && ' · atrasado'}
                </p>
              )}
            </>
          ) : (
            <p className="text-2sm text-ambar">
              Sin próximo paso. Definilo para que no se enfríe.
            </p>
          )}
        </div>
        <div className="flex shrink-0 gap-0.5">
          {accion && (
            <Button
              variant="ghost"
              size="icon"
              disabled={guardando}
              onClick={async () => {
                if (await guardar(null, null)) {
                  toast.success('Listo. ¿Cuál es el siguiente paso?');
                  setTexto('');
                  setEditando(true);
                }
              }}
              className="hover:bg-paper-3 hover:text-verde"
              aria-label="Marcar el paso como hecho"
              title="Hecho"
            >
              <Check className="size-4" />
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setEditando(true)}
            className="hover:bg-paper-3"
            aria-label={
              accion ? 'Cambiar el próximo paso' : 'Definir el próximo paso'
            }
            title={accion ? 'Cambiar' : 'Definir'}
          >
            <Pencil className="size-3.5" />
          </Button>
        </div>
      </div>
    );
  }

  return (
    <form
      className="flex flex-col gap-2.5 rounded-md border border-line bg-sheet p-3"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!texto.trim()) return;
        if (await guardar(texto.trim(), cuandoEs)) setEditando(false);
      }}
    >
      <Input
        autoFocus
        value={texto}
        onChange={(e) => setTexto(e.target.value)}
        placeholder={`Qué hay que hacer. Ej: ${ejemploProximoPaso({ plantillas: workspace?.plantillas })}`}
        aria-label="Próximo paso"
      />
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Cuándo">
        {RAPIDAS.map((r) => {
          const valor = aInputFecha(r.fecha());
          return (
            <button
              key={r.nombre}
              type="button"
              onClick={() => setCuandoEs(valor)}
              className={cn(
                'inline-flex h-8 items-center rounded-full px-3 text-2sm font-medium transition-colors lg:h-7',
                cuandoEs.slice(0, 10) === valor.slice(0, 10)
                  ? 'pastilla-elegida'
                  : 'bg-paper-2 text-ink-soft hover:text-ink',
              )}
            >
              {r.nombre}
            </button>
          );
        })}
      </div>
      <ElegirFechaHora value={cuandoEs} onChange={setCuandoEs} aria-label="Fecha y hora" />
      <div className="flex justify-end gap-2">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => setEditando(false)}
        >
          Cancelar
        </Button>
        <Button type="submit" size="sm" disabled={guardando || !texto.trim()}>
          {guardando ? 'Guardando…' : 'Guardar'}
        </Button>
      </div>
    </form>
  );
}
