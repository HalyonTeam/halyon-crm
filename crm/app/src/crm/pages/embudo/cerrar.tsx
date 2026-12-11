import { useEffect, useState } from 'react';
import { useWorkspace } from '@/crm/hooks/use-workspace';
import type { Etapa } from '@/crm/lib/embudo';
import { useTextos } from '@/crm/lib/rubro';
import type { ApiLead } from '@/lib/crm-api';
import { leerNumero } from '@/lib/formato';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Eleccion } from '@/components/halyon/eleccion';
import { MOTIVOS_DESCARTE } from './util';
import type { Moneda } from '@/lib/monedas';
import { OPCIONES_MONEDA } from '@/lib/monedas';

export interface Cierre {
  motivo?: string;
  monto?: number | null;
  moneda?: Moneda;
  crearProyecto?: boolean;
}

/** Al ganar pide el monto (y ofrece crear el proyecto); al descartar, el motivo. */
export function CerrarDialog({
  lead,
  etapa,
  conProyectos,
  onConfirmar,
  onCancelar,
}: {
  lead: ApiLead | null;
  etapa: Etapa | null;
  conProyectos: boolean;
  onConfirmar: (c: Cierre) => Promise<void>;
  onCancelar: () => void;
}) {
  const textos = useTextos();
  // Sin permiso de montos (P49) no se pregunta por cuánto se cerró
  const { permisos, workspace } = useWorkspace();
  const [motivo, setMotivo] = useState('');
  const [otro, setOtro] = useState('');
  const [monto, setMonto] = useState('');
  const [moneda, setMoneda] = useState<Moneda>('ARS');
  const [proyecto, setProyecto] = useState(true);
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    if (!lead) return;
    setMotivo('');
    setOtro('');
    setMonto(lead.monto != null ? String(lead.monto) : '');
    setMoneda(lead.moneda ?? workspace?.moneda ?? 'ARS');
    setProyecto(true);
  }, [lead]);

  if (!lead || !etapa) return null;
  const ganada = etapa.tipo === 'ganada';
  const motivoFinal = motivo === 'otro' ? otro.trim() : motivo;
  const listo = ganada || !!motivoFinal;

  return (
    <Dialog open onOpenChange={(v) => !v && onCancelar()}>
      <DialogContent className="max-w-md" aria-labelledby={undefined}>
        <DialogTitle className="text-lg font-semibold">
          {ganada
            ? `¡Bien ahí! Se cerró la ${textos.venta}`
            : `Descartar la ${textos.oportunidad}`}
        </DialogTitle>
        <DialogDescription className="-mt-1 text-2sm text-ink-soft">
          {lead.title}
        </DialogDescription>
        <form
          className="mt-4 flex flex-col gap-4"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!listo) return;
            setGuardando(true);
            const n = monto.trim() ? leerNumero(monto) : null;
            await onConfirmar(
              ganada
                ? {
                    ...(permisos.montos
                      ? { monto: Number.isFinite(n) ? n : null, moneda }
                      : {}),
                    crearProyecto: conProyectos && proyecto,
                  }
                : { motivo: motivoFinal },
            );
            setGuardando(false);
          }}
        >
          {ganada ? (
            <>
              {permisos.montos && (
              <label className="flex flex-col gap-1.5">
                <span className="text-2sm font-medium">
                  ¿Por cuánto se cerró?
                </span>
                <div className="flex gap-2">
                  <Eleccion
                    valor={moneda}
                    onCambio={(v) => v && setMoneda(v)}
                    etiqueta="Moneda"
                    className="w-[84px] shrink-0"
                    opciones={OPCIONES_MONEDA}
                  />
                  <Input
                    inputMode="decimal"
                    value={monto}
                    onChange={(e) => setMonto(e.target.value)}
                    placeholder="Ej: 850000"
                    autoFocus
                  />
                </div>
              </label>
              )}
              {conProyectos && (
                <label className="flex items-center gap-2.5 text-sm">
                  <input
                    type="checkbox"
                    checked={proyecto}
                    onChange={(e) => setProyecto(e.target.checked)}
                    className="size-4 accent-[var(--ink)]"
                  />
                  Crear el {textos.proyecto} para seguir la entrega
                </label>
              )}
            </>
          ) : (
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1.5 text-2sm font-medium">
                ¿Por qué se descarta?
              </legend>
              <div className="flex flex-wrap gap-1.5">
                {[...MOTIVOS_DESCARTE, 'otro'].map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setMotivo(m)}
                    aria-pressed={motivo === m}
                    className={cn(
                      'inline-flex h-8 items-center rounded-full px-3 text-2sm font-medium transition-colors lg:h-7',
                      motivo === m
                        ? 'pastilla-elegida'
                        : 'bg-paper-2 text-ink-soft hover:text-ink',
                    )}
                  >
                    {m === 'otro' ? 'Otro motivo' : m}
                  </button>
                ))}
              </div>
              {motivo === 'otro' && (
                <Textarea
                  autoFocus
                  rows={2}
                  value={otro}
                  onChange={(e) => setOtro(e.target.value)}
                  placeholder="Contalo en una frase"
                />
              )}
              <p className="text-2xs text-ink-soft">
                Sirve para ver qué objeciones aparecen más. Si vuelve a
                escribir, la podés reabrir.
              </p>
            </fieldset>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onCancelar}>
              Cancelar
            </Button>
            <Button
              type="submit"
              disabled={!listo || guardando}
              variant={ganada ? 'primary' : 'destructive'}
            >
              {guardando
                ? 'Guardando…'
                : ganada
                  ? 'Marcar como ganada'
                  : 'Descartar'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
