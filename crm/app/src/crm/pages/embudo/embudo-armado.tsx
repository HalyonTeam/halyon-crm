/**
 * CV-143 (HeyBrisa, captura 13): la primera vez que alguien entra al Embudo,
 * una ventana cuenta que Pipo lo armó a partir del negocio: las etapas, lo que
 * se guarda de cada cliente y que se puede cambiar cuando quiera. "Ajustar
 * etapas" (dueños y administradores) o "Ver mi embudo". Se muestra una vez
 * por persona y empresa (en este navegador).
 */
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Sparkles } from '@/components/iconos';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { PIPO } from '@/components/halyon/pipo';
import { useWorkspace } from '@/crm/hooks/use-workspace';
import { etapasDe } from '@/crm/lib/embudo';
import { useTextos } from '@/crm/lib/rubro';
import { cn } from '@/lib/utils';

const clave = (ws: string, yo: string) => `halyon:embudo-armado:${ws}:${yo}`;

function yaLaVio(k: string) {
  try {
    return localStorage.getItem(k) === '1';
  } catch {
    return true;
  }
}

/** El color del punto de cada etapa: de gris a tinta, verde la ganada y rojo la perdida. */
function punto(tipo: string, i: number, total: number) {
  if (tipo === 'ganada') return 'bg-verde';
  if (tipo === 'perdida') return 'bg-rojo';
  const paso = total > 1 ? i / (total - 1) : 1;
  return paso < 0.34 ? 'bg-ink-faint' : paso < 0.67 ? 'bg-ink-soft' : 'bg-tinta';
}

export function EmbudoArmado() {
  const { workspace, role, me } = useWorkspace();
  const t = useTextos();
  const navigate = useNavigate();
  const [abierta, setAbierta] = useState(false);
  const k = workspace?.id && me?.id ? clave(workspace.id, me.id) : null;

  useEffect(() => {
    if (k && !yaLaVio(k)) setAbierta(true);
  }, [k]);

  function cerrar() {
    setAbierta(false);
    try {
      if (k) localStorage.setItem(k, '1');
    } catch {
      /* sin guardar: se vuelve a mostrar la próxima vez */
    }
  }

  if (!workspace) return null;
  const etapas = etapasDe(workspace);
  const abiertas = etapas.filter((e) => e.tipo === 'abierta');
  const datos = [...(workspace.embudo?.campos ?? []).map((c) => c.nombre), ...(workspace.embudo?.necesidades?.length ? ['Qué necesita'] : [])];
  const gestion = role === 'owner' || role === 'admin';
  const para = workspace.negocio?.descripcion?.trim();

  return (
    <Dialog open={abierta} onOpenChange={(v) => !v && cerrar()}>
      <DialogContent className="gap-0 p-0 sm:max-w-lg" data-embudo-armado>
        <div className="flex flex-col gap-4 px-6 pt-6 pb-5">
          <span className="inline-flex items-center gap-1.5 self-start rounded-full bg-caja-2 px-2.5 py-1 text-2xs font-medium text-ink-soft">
            <Sparkles className="size-3.5" /> {para ? `Hecho para ${para.length > 40 ? `${para.slice(0, 40)}…` : para}` : 'Hecho para tu negocio'}
          </span>
          <div>
            <DialogTitle className="text-xl leading-tight font-semibold tracking-[-0.02em]">
              {PIPO} armó este {t.embudo.toLowerCase()}
              <br />a partir de tu negocio
            </DialogTitle>
            <DialogDescription className="mt-1.5 text-2sm text-ink-soft">
              Por acá pasa cada {t.oportunidad}, de la primera charla al cierre. Lo dejamos listo para vos y tu equipo.
            </DialogDescription>
          </div>
          <div className="rounded-xl border border-borde-suave bg-caja p-4">
            <ol className="relative flex flex-col gap-2.5">
              {etapas.map((e, i) => (
                <li key={e.id} className="flex items-center gap-3 text-sm">
                  <span className={cn('size-2.5 shrink-0 rounded-full', punto(e.tipo, abiertas.indexOf(e), abiertas.length))} aria-hidden="true" />
                  <span className={cn(e.tipo !== 'abierta' && 'text-ink-soft')}>{e.nombre}</span>
                  {i === 0 && <span className="text-2xs text-ink-faint">donde entra cada consulta</span>}
                </li>
              ))}
            </ol>
            {datos.length > 0 && (
              <div className="mt-4 border-t border-line-soft pt-3">
                <p className="text-2xs text-ink-faint">Lo que vas a guardar de cada cliente</p>
                <p className="mt-1 text-2sm">{datos.join(' · ')}</p>
              </div>
            )}
          </div>
          <p className="text-2xs text-ink-soft">Nada es definitivo: cambiá nombres, sumá o sacá etapas cuando quieras.</p>
        </div>
        <footer className="flex justify-end gap-2 border-t border-line-soft px-6 py-4">
          {gestion && (
            <Button
              variant="outline"
              onClick={() => {
                cerrar();
                navigate('/crm/embudo/configurar');
              }}
            >
              Ajustar etapas
            </Button>
          )}
          <Button onClick={cerrar} data-ver-mi-embudo>
            Ver mi {t.embudo.toLowerCase()}
          </Button>
        </footer>
      </DialogContent>
    </Dialog>
  );
}
