/**
 * Super Admin → Sistema (CV-217, 13/10): qué IA contesta primero. Si la
 * principal falla (saturada, caída o sin clave), contesta la otra sola y llega
 * un aviso. Claude no se puede elegir hasta que tenga su clave en el servidor.
 */
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { superApi, type EstadoIAs } from '@/lib/crm-api';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Bloque } from './comun';

const IAS: { id: EstadoIAs['principal']; nombre: string }[] = [
  { id: 'openai', nombre: 'OpenAI' },
  { id: 'anthropic', nombre: 'Claude' },
];

export function AjusteIAPrincipal() {
  const [d, setD] = useState<EstadoIAs | null>(null);
  const [error, setError] = useState(false);
  const [guardando, setGuardando] = useState<string | null>(null);
  useEffect(() => {
    superApi
      .ia()
      .then(setD)
      .catch(() => setError(true));
  }, []);

  async function elegir(id: EstadoIAs['principal']) {
    setGuardando(id);
    try {
      setD(await superApi.cambiarIA(id));
      toast.success(`Ahora contesta primero ${id === 'anthropic' ? 'Claude' : 'OpenAI'}`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setGuardando(null);
    }
  }

  if (error) return null;
  if (!d) return <Skeleton className="h-36 w-full rounded-xl" />;
  return (
    <Bloque titulo="Inteligencia artificial" ayuda="Contesta la principal. Si falla, contesta la otra sola y te llega un aviso.">
      <ul className="flex flex-col divide-y divide-line-soft">
        {IAS.map((ia) => {
          const datos = d[ia.id];
          const principal = d.principal === ia.id;
          return (
            <li key={ia.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
              <span className={cn('size-2.5 shrink-0 rounded-full', datos.conectada ? 'bg-verde' : 'bg-line-strong')} aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium">
                  {ia.nombre}
                  {principal && <span className="ml-2 rounded-full bg-ink px-2 py-0.5 text-2xs font-medium text-white">Principal</span>}
                </span>
                <span className="block text-2sm text-ink-soft">
                  {!datos.conectada ? 'Falta su clave en el servidor.' : principal ? `Contesta primero (${datos.modelo}).` : `De respaldo (${datos.modelo}).`}
                </span>
              </span>
              {!principal && (
                <Button size="sm" variant="outline" disabled={!datos.conectada || guardando !== null} onClick={() => void elegir(ia.id)}>
                  {guardando === ia.id ? 'Cambiando…' : 'Usar como principal'}
                </Button>
              )}
            </li>
          );
        })}
      </ul>
    </Bloque>
  );
}
