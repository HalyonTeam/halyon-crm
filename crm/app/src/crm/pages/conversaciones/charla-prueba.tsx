/**
 * "Nueva charla de prueba" (empresas demo): solo para Halyon (Super Admin o
 * soporte) y solo si la empresa tiene cuentas de prueba. Abre una charla con
 * un cliente inventado: el primer mensaje entra como si lo mandara el cliente,
 * por el mismo camino que uno real. La API lo valida (no es solo la pantalla).
 */
import { useEffect, useState } from 'react';
import { FlaskConical } from '@/components/iconos';
import { toast } from 'sonner';
import { conversacionesApi, type CuentaDePrueba } from '@/lib/crm-api';
import { useWorkspace } from '@/crm/hooks/use-workspace';
import { ejemploCliente } from '@/crm/lib/pipo-rubro';
import { tipoDe } from '@/crm/lib/turnos-tipo';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';

/** Las cuentas de prueba de la empresa (vacío si no es Halyon o si no hay). */
export function useCuentasDePrueba(): CuentaDePrueba[] {
  const { workspace } = useWorkspace();
  const [cuentas, setCuentas] = useState<CuentaDePrueba[]>([]);
  useEffect(() => {
    let vivo = true;
    conversacionesApi
      .cuentasDePrueba()
      .then((c) => vivo && setCuentas(c))
      .catch(() => vivo && setCuentas([]));
    return () => {
      vivo = false;
    };
  }, [workspace?.id]);
  return cuentas;
}

export function BotonCharlaDePrueba({ onAbrir, className }: { onAbrir: (conversacion: string) => void; className?: string }) {
  const cuentas = useCuentasDePrueba();
  const { workspace } = useWorkspace();
  const [abierto, setAbierto] = useState(false);
  const [cuenta, setCuenta] = useState('');
  const [nombre, setNombre] = useState('');
  const [texto, setTexto] = useState('');
  const [creando, setCreando] = useState(false);
  if (!cuentas.length) return null;
  const elegida = cuentas.find((c) => c.id === cuenta) ?? cuentas[0]!;
  const ejemplo = ejemploCliente({ plantillas: workspace?.plantillas, tipo: tipoDe(workspace) });

  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setAbierto(true)} className={cn('border-azul/40 text-azul', className)} data-nueva-charla-prueba>
        <FlaskConical /> Charla de prueba
      </Button>
      <Dialog open={abierto} onOpenChange={setAbierto}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-lg">Nueva charla de prueba</DialogTitle>
            <DialogDescription className="text-2sm text-ink-soft">
              Con un cliente inventado. Lo que escribas acá entra como si te lo mandara por el chat; lo que respondas queda en la charla y no le llega a nadie.
            </DialogDescription>
          </DialogHeader>
          <form
            className="flex flex-col gap-3"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!texto.trim() || creando) return;
              setCreando(true);
              try {
                const id = await conversacionesApi.nuevaDePrueba({ cuenta_id: elegida.id, ...(nombre.trim() ? { nombre: nombre.trim() } : {}), texto: texto.trim() });
                setAbierto(false);
                setNombre('');
                setTexto('');
                onAbrir(id);
              } catch (err) {
                toast.error((err as Error).message);
              } finally {
                setCreando(false);
              }
            }}
          >
            {cuentas.length > 1 && (
              <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Por dónde escribe">
                {cuentas.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    role="radio"
                    aria-checked={c.id === elegida.id}
                    onClick={() => setCuenta(c.id)}
                    className={cn(
                      'inline-flex h-8 items-center rounded-full border px-3 text-2sm font-medium transition-colors lg:h-7',
                      c.id === elegida.id ? 'border-azul bg-azul-bg text-azul' : 'border-line text-ink-soft hover:text-ink',
                    )}
                  >
                    {c.nombre}
                  </button>
                ))}
              </div>
            )}
            <Input value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Nombre del cliente (si lo dejás vacío, se inventa)" aria-label="Nombre del cliente" maxLength={80} />
            <Textarea value={texto} onChange={(e) => setTexto(e.target.value)} placeholder={`Lo que escribe el cliente. ${ejemplo}`} aria-label="Primer mensaje del cliente" rows={4} autoFocus />
            <div className="flex justify-end">
              <Button type="submit" disabled={!texto.trim() || creando}>
                {creando ? 'Creando…' : 'Crear la charla'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
