/**
 * Modo soporte (B2): el cartel fijo arriba mientras Halyon trabaja dentro de
 * una empresa ("Estás en X como soporte · Salir") y el diálogo que pide
 * confirmar lo que le llega a sus clientes. La API valida todo igual: esto es
 * para que quede claro en la pantalla.
 */
import { useEffect, useRef, useState } from 'react';
import { LifeBuoy, Send } from '@/components/iconos';
import { useWorkspace } from '@/crm/hooks/use-workspace';
import { cambiarDeEmpresa, useMisEmpresas } from './mis-empresas';
import { cambiarSoporte, registrarConfirmadorSoporte, soporteActivo, soporteApi } from '@/lib/crm-api';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';

/**
 * Sale del modo soporte (queda en la auditoría) y vuelve a donde entró: la
 * ficha de la empresa en Super Admin, o el panel de soporte (CV-19).
 */
export async function salirDelSoporte() {
  const actual = soporteActivo();
  cambiarSoporte(null);
  if (actual) await soporteApi.salir(actual.id).catch(() => {});
  window.location.assign(actual?.volver ?? (actual ? `/super/empresas/${actual.id}` : '/super/empresas'));
}

export function BarraSoporte() {
  const { soporte, soporteDemo, workspace } = useWorkspace();
  const [saliendo, setSaliendo] = useState(false);
  const activo = soporteActivo();
  // CV-178: si también es parte de esta empresa (Halyon Team), puede pasar a su cuenta
  const mias = useMisEmpresas({ enSoporte: true });
  const mia = activo ? mias?.empresas.find((e) => e.id === activo.id) : null;
  if (!soporte && !activo) return null;
  const nombre = workspace?.commercial_name || workspace?.name || activo?.nombre;
  return (
    <div role="status" data-barra-soporte className="fixed inset-x-0 top-0 z-[60] flex h-9 items-center justify-center gap-2 bg-ambar px-3 text-2sm font-medium text-white sm:gap-3 sm:px-4">
      <LifeBuoy className="size-4 shrink-0" />
      <span className="min-w-0 truncate">
        Estás en <span className="font-semibold">{nombre}</span> {soporteDemo ? 'como su dueño (demo)' : 'como soporte'}
      </span>
      <span aria-hidden className="opacity-70">
        ·
      </span>
      <button
        type="button"
        disabled={saliendo}
        data-salir-soporte
        onClick={() => {
          setSaliendo(true);
          void salirDelSoporte();
        }}
        className="shrink-0 rounded-md bg-white/20 px-2 py-0.5 hover:bg-white/30 disabled:opacity-60"
      >
        Salir
      </button>
      {mia && (
        <button type="button" data-soporte-a-mi-cuenta onClick={() => cambiarDeEmpresa(mia.id)} className="shrink-0 rounded-md bg-white px-2 py-0.5 text-ambar hover:bg-white/90">
          Entrar con mi cuenta
        </button>
      )}
    </div>
  );
}

/**
 * Diálogo propio para "¿Seguro que lo mandás vos?" (se registra en crm-api
 * mientras está el cartel). Devuelve la respuesta a quien pidió.
 */
export function ConfirmarSoporte() {
  const [pedido, setPedido] = useState<{ mensaje: string } | null>(null);
  const responder = useRef<((v: boolean) => void) | null>(null);

  useEffect(() => {
    if (!soporteActivo()) return;
    registrarConfirmadorSoporte(
      (mensaje) =>
        new Promise<boolean>((resolve) => {
          responder.current?.(false);
          responder.current = resolve;
          setPedido({ mensaje });
        }),
    );
    return () => registrarConfirmadorSoporte(null);
  }, []);

  const cerrar = (v: boolean) => {
    responder.current?.(v);
    responder.current = null;
    setPedido(null);
  };

  return (
    <Dialog open={!!pedido} onOpenChange={(abierto) => !abierto && cerrar(false)}>
      <DialogContent className="sm:max-w-[440px]" data-confirmar-soporte>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <LifeBuoy className="size-5 text-ambar" /> Estás como soporte
          </DialogTitle>
          <DialogDescription>{pedido?.mensaje}</DialogDescription>
        </DialogHeader>
        <p className="text-2sm text-ink-soft">Queda registrado a tu nombre, como hecho por soporte.</p>
        <DialogFooter className="gap-2 sm:gap-2">
          <Button variant="outline" onClick={() => cerrar(false)} data-soporte-cancelar>
            No, cancelar
          </Button>
          <Button onClick={() => cerrar(true)} data-soporte-confirmar>
            <Send /> Sí, hacerlo igual
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
