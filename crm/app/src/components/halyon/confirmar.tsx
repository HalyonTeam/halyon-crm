/**
 * "¿Seguro?" en la misma pantalla (CV-19). En el navegador de Maxi `confirm()`
 * no existe, así que toda acción sensible pregunta con este cuadro propio.
 */
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';

export interface PedidoConfirmar {
  titulo: string;
  texto: ReactNode;
  /** Texto del botón que confirma ("Sí, hacerla soporte"). */
  si: string;
  /** Rojo para lo que saca o corta algo. */
  peligro?: boolean;
  onSi: () => void | Promise<void>;
}

export function ConfirmarAccion({ pedido, ocupado = false, onCerrar }: { pedido: PedidoConfirmar | null; ocupado?: boolean; onCerrar: () => void }) {
  return (
    <Dialog open={!!pedido} onOpenChange={(abierto) => !abierto && !ocupado && onCerrar()}>
      <DialogContent className="sm:max-w-[460px]" data-confirmar-accion>
        <DialogHeader>
          <DialogTitle>{pedido?.titulo}</DialogTitle>
          <DialogDescription className="text-sm leading-relaxed text-ink-soft">{pedido?.texto}</DialogDescription>
        </DialogHeader>
        <DialogFooter className="gap-2 sm:gap-2">
          <Button variant="outline" onClick={onCerrar} disabled={ocupado} data-confirmar-no>
            Cancelar
          </Button>
          <Button variant={pedido?.peligro ? 'destructive' : 'primary'} onClick={() => void pedido?.onSi()} disabled={ocupado} data-confirmar-si>
            {pedido?.si}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
