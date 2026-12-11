/**
 * CV-159 (11/10, decisiones de Maxi): el dueño borra su empresa para siempre.
 * Escribe el nombre para confirmar; con un plan pago vivo, primero lo da de
 * baja. Se borra a los 30 días: hasta entonces la empresa sigue andando y el
 * borrado se cancela desde acá o desde el cartel de arriba.
 */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { TriangleAlert } from '@/components/iconos';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { invalidateWorkspaceCache, useWorkspace } from '@/crm/hooks/use-workspace';
import { ApiError, workspaceApi } from '@/lib/crm-api';
import { MARCA } from '@/lib/marca';
import { Bloque } from './piezas';

const fechaLarga = (iso: string) => new Intl.DateTimeFormat('es-AR', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(iso));

/** Cancelar el borrado (desde Configuración o desde el cartel). */
export async function cancelarBorrado(refrescar: () => void) {
  try {
    await workspaceApi.cancelarBorrado();
    invalidateWorkspaceCache();
    refrescar();
    toast.success('Listo: la empresa no se borra.');
  } catch (err) {
    toast.error((err as Error).message);
  }
}

export function BorrarEmpresa() {
  const { workspace, role, refresh } = useWorkspace();
  const [abierto, setAbierto] = useState(false);
  const [nombre, setNombre] = useState('');
  const [entiendo, setEntiendo] = useState(false);
  const [haciendo, setHaciendo] = useState(false);
  const [error, setError] = useState<{ texto: string; plan?: boolean } | null>(null);
  if (role !== 'owner' || !workspace) return null;
  const nombreEmpresa = workspace.commercial_name || workspace.name;
  const borrado = workspace.borrado;

  async function pedir() {
    setHaciendo(true);
    setError(null);
    try {
      await workspaceApi.pedirBorrado(nombre);
      invalidateWorkspaceCache();
      refresh();
      setAbierto(false);
      toast.success('Listo: la empresa se borra en 30 días. Te mandamos un mail.');
    } catch (err) {
      const e = err as ApiError & { code?: string };
      setError({ texto: e.message, plan: e.code === 'plan_activo' || /plan/i.test(e.message) });
    } finally {
      setHaciendo(false);
    }
  }

  return (
    <Bloque titulo="Borrar la empresa" ayuda={`Borra ${nombreEmpresa} de ${MARCA.nombreCorto} para siempre: contactos, charlas, turnos, archivos y el equipo.`}>
      {borrado ? (
        <div className="flex flex-col gap-3 rounded-xl border border-rojo/30 bg-rojo-bg px-4 py-3" data-borrado-programado>
          <p className="flex items-start gap-2 text-sm text-rojo">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" /> Se borra el {fechaLarga(borrado.borrar_desde)}. Hasta ese día la podés seguir usando.
          </p>
          <Button variant="outline" className="self-start" onClick={() => void cancelarBorrado(refresh)} data-cancelar-borrado>
            Cancelar el borrado
          </Button>
        </div>
      ) : (
        <Button variant="outline" className="self-start text-rojo" onClick={() => { setNombre(''); setEntiendo(false); setError(null); setAbierto(true); }} data-borrar-empresa>
          Borrar la empresa para siempre
        </Button>
      )}

      <Dialog open={abierto} onOpenChange={setAbierto}>
        <DialogContent className="sm:max-w-md">
          <DialogTitle className="text-lg">¿Borrar {nombreEmpresa} para siempre?</DialogTitle>
          <DialogDescription className="text-sm text-ink-soft">
            Se borra todo: contactos, charlas, oportunidades, turnos, archivos y el equipo. No se puede recuperar. Tenés 30 días para arrepentirte; mientras tanto la empresa sigue andando.
          </DialogDescription>
          <label className="mt-2 flex flex-col gap-1.5 text-2sm">
            <span>
              Para confirmar, escribí <strong className="font-semibold">{nombreEmpresa}</strong>
            </span>
            <Input value={nombre} onChange={(e) => setNombre(e.target.value)} autoComplete="off" aria-label="Nombre de la empresa" data-confirmar-nombre />
          </label>
          <label className="flex items-start gap-2 text-2sm text-ink-soft">
            <input type="checkbox" checked={entiendo} onChange={(e) => setEntiendo(e.target.checked)} className="mt-0.5" />
            Entiendo que, pasados los 30 días, no hay forma de recuperar nada.
          </label>
          {error && (
            <p role="alert" className="rounded-md bg-rojo-bg px-3 py-2 text-2sm text-rojo">
              {error.texto}{' '}
              {error.plan && (
                <Link to="/crm/ajustes?seccion=cuenta&pestana=plan" className="font-medium underline" onClick={() => setAbierto(false)}>
                  Ir a mi plan
                </Link>
              )}
            </p>
          )}
          <div className="mt-2 flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setAbierto(false)}>
              No, volver
            </Button>
            <Button variant="destructive" disabled={haciendo || !entiendo || nombre.trim().toLowerCase() !== nombreEmpresa.trim().toLowerCase()} onClick={() => void pedir()} data-confirmar-borrado>
              {haciendo ? 'Un momento…' : 'Borrar en 30 días'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </Bloque>
  );
}

/** El cartel de arriba mientras el borrado está programado (el dueño lo puede cancelar). */
export function CartelBorrado() {
  const { workspace, role, refresh } = useWorkspace();
  const borrado = workspace?.borrado;
  if (!borrado) return null;
  return (
    <div role="status" className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 bg-rojo-bg px-4 py-2 text-center text-2sm text-rojo" data-cartel-borrado>
      <span>
        <strong className="font-semibold">{workspace?.commercial_name || workspace?.name}</strong> se borra el {fechaLarga(borrado.borrar_desde)}.
      </span>
      {role === 'owner' && (
        <button type="button" onClick={() => void cancelarBorrado(refresh)} className="font-semibold underline underline-offset-2">
          Cancelar el borrado
        </button>
      )}
    </div>
  );
}
