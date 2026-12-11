/**
 * CV-170 · etapa 3: lo de la caja que usa el POS: la ventana para cobrar (con
 * la forma de pago) y el cierre del día por forma de pago. No es una caja
 * fiscal: no hace facturas. (La caja vieja al lado del tablero la reemplazó el
 * POS, CV-192.)
 */
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Segmentado } from '@/components/halyon/pestanas';
import { Banknote, Receipt } from '@/components/iconos';
import { CLASE_CAMPO } from '@/components/halyon/ventana-crear';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { NOMBRE_PAGO } from '@/crm/lib/pedidos';
import { pedidosApi, type CierreCaja, type FormaDePago } from '@/lib/crm-api';
import { monto } from '@/lib/formato';
import { cn } from '@/lib/utils';

export function Cobrar({ open, onOpenChange, total, moneda, pagos, onCobrar }: { open: boolean; onOpenChange: (v: boolean) => void; total: number; moneda: string; pagos: FormaDePago[]; onCobrar: (f: FormaDePago) => Promise<void> }) {
  const [forma, setForma] = useState<FormaDePago>(pagos[0] ?? 'efectivo');
  const [recibido, setRecibido] = useState('');
  const [cobrando, setCobrando] = useState(false);
  useEffect(() => {
    if (open) {
      setForma(pagos[0] ?? 'efectivo');
      setRecibido('');
    }
  }, [open, pagos]);
  const vuelto = Number(recibido.replace(/\./g, '').replace(',', '.')) - total;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex flex-col gap-0 overflow-hidden p-0 sm:max-w-md" data-ventana-cobrar>
        <header className="flex items-center gap-2 border-b border-line-soft px-5 py-3.5 pe-12">
          <span className="flex size-7 items-center justify-center rounded-lg bg-paper-2 text-ink-soft">
            <Banknote className="size-4" />
          </span>
          <DialogTitle className="text-base font-semibold">Cobrar {monto(total, moneda)}</DialogTitle>
          <DialogDescription className="sr-only">Elegí cómo paga.</DialogDescription>
        </header>
        <div className="flex flex-col gap-4 px-5 py-5">
          <Segmentado etiqueta="Cómo paga" ancho actual={forma} onCambio={setForma} opciones={pagos.map((f) => ({ id: f, nombre: NOMBRE_PAGO[f] }))} />
          {forma === 'efectivo' && (
            <label className="flex flex-col gap-1.5">
              <span className="text-2sm font-medium">Con cuánto paga (opcional)</span>
              <span className="flex gap-2">
                <input value={recibido} onChange={(e) => setRecibido(e.target.value.replace(/[^\d.,]/g, ''))} inputMode="decimal" placeholder={String(total)} className={cn(CLASE_CAMPO, 'tabular-nums')} autoFocus />
                {/* Un toque y paga justo */}
                <Button type="button" variant="outline" className="h-10 shrink-0" onClick={() => setRecibido(String(total))} data-pago-justo>
                  Justo
                </Button>
              </span>
              {recibido && Number.isFinite(vuelto) && <span className={cn('text-sm font-medium tabular-nums', vuelto < 0 ? 'text-rojo' : 'text-verde')}>{vuelto < 0 ? `Faltan ${monto(-vuelto, moneda)}` : `Vuelto: ${monto(vuelto, moneda)}`}</span>}
            </label>
          )}
        </div>
        <footer className="flex items-center gap-2 border-t border-line-soft px-5 py-3.5">
          <Button variant="ghost" className="ms-auto" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button
            disabled={cobrando}
            onClick={async () => {
              setCobrando(true);
              try {
                await onCobrar(forma);
                onOpenChange(false);
              } catch {
                /* el error ya se mostró: la ventana queda abierta para reintentar */
              } finally {
                setCobrando(false);
              }
            }}
            data-confirmar-cobro
          >
            {cobrando ? 'Cobrando…' : 'Cobrado'}
          </Button>
        </footer>
      </DialogContent>
    </Dialog>
  );
}

export function Cierre({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const [c, setC] = useState<CierreCaja | null>(null);
  useEffect(() => {
    if (!open) return;
    setC(null);
    pedidosApi
      .cierre()
      .then(setC)
      .catch((e) => toast.error((e as Error).message));
  }, [open]);
  const filas: [string, number][] = c ? (Object.entries(c.por_forma) as [string, number][]).filter(([, v]) => v > 0) : [];
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex flex-col gap-0 overflow-hidden p-0 sm:max-w-md" data-cierre-caja>
        <header className="flex items-center gap-2 border-b border-line-soft px-5 py-3.5 pe-12">
          <span className="flex size-7 items-center justify-center rounded-lg bg-paper-2 text-ink-soft">
            <Receipt className="size-4" />
          </span>
          {/* CV-213: "Cierre del día" no se entendía: es lo que entró hoy, para contar la caja al cerrar */}
          <DialogTitle className="text-base font-semibold">Cobrado hoy</DialogTitle>
          <DialogDescription className="sr-only">Lo cobrado hoy por forma de pago.</DialogDescription>
        </header>
        <div className="flex flex-col gap-4 px-5 py-5">
          {!c ? (
            <Skeleton className="h-32 w-full" />
          ) : (
            <>
              <p className="text-3xl font-semibold tracking-tight tabular-nums">{monto(c.cobrado, c.moneda)}</p>
              <p className="-mt-3 text-2sm text-ink-soft">{c.ventas === 1 ? '1 venta cobrada hoy' : `${c.ventas} ventas cobradas hoy`}</p>
              <dl className="flex flex-col divide-y divide-line-soft rounded-xl border border-borde-suave bg-panel">
                {filas.length ? (
                  filas.map(([f, v]) => (
                    <div key={f} className="flex justify-between px-4 py-2.5 text-sm">
                      <dt>{f === 'sin_anotar' ? 'Sin anotar' : NOMBRE_PAGO[f as FormaDePago]}</dt>
                      <dd className="font-medium tabular-nums">{monto(v, c.moneda)}</dd>
                    </div>
                  ))
                ) : (
                  <p className="px-4 py-3 text-2sm text-ink-soft">Todavía no se cobró nada hoy.</p>
                )}
              </dl>
              {/* CV-189: la cuenta corriente, aparte de lo cobrado */}
              {(c.a_cuenta?.cantidad ?? 0) > 0 && (
                <p className="text-2sm text-ink-soft" data-cierre-a-cuenta>
                  {c.a_cuenta!.cantidad === 1 ? 'Una venta' : `${c.a_cuenta!.cantidad} ventas`} a cuenta corriente: {monto(c.a_cuenta!.total, c.moneda)} (se cobran en la cuenta de cada cliente).
                </p>
              )}
              {(c.pagos_de_cuentas?.cantidad ?? 0) > 0 && (
                <p className="text-2sm text-ink-soft" data-cierre-pagos-cuentas>
                  Incluye {monto(c.pagos_de_cuentas!.total, c.moneda)} de {c.pagos_de_cuentas!.cantidad === 1 ? 'un pago' : `${c.pagos_de_cuentas!.cantidad} pagos`} de cuentas corrientes.
                </p>
              )}
              {c.entregados_sin_cobrar.cantidad > 0 && (
                <p className="text-2sm text-ambar">
                  {c.entregados_sin_cobrar.cantidad === 1 ? 'Un pedido entregado' : `${c.entregados_sin_cobrar.cantidad} pedidos entregados`} sin marcar como cobrado ({monto(c.entregados_sin_cobrar.total, c.moneda)}).
                </p>
              )}
              <p className="text-2xs text-ink-soft">Sirve para contar la caja al cerrar: lo que tiene que haber en efectivo y lo que entró por transferencia o tarjeta. No hace facturas ni reemplaza al controlador fiscal.</p>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
