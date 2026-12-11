/**
 * CV-175 (12/10, decisión de Maxi): un solo embudo. En Configurar embudo se
 * elige si cada consulta nueva de WhatsApp, Instagram o Facebook entra sola a
 * la primera etapa (con su canal y el botón "Ver chat"). Apagado, entra solo
 * lo que carga una persona o arma el agente. Se guarda al tocarlo.
 */
import { useState } from 'react';
import { Switch } from '@/components/ui/switch';
import { EstadoGuardadoAviso, useGuardado } from '@/components/halyon/estado-guardado';
import { invalidateWorkspaceCache, useWorkspace } from '@/crm/hooks/use-workspace';
import { useTextos } from '@/crm/lib/rubro';
import { embudoApi } from '@/lib/crm-api';

export function EntradaAlEmbudo() {
  const { workspace, role } = useWorkspace();
  const t = useTextos();
  const gestion = role === 'owner' || role === 'admin';
  const [activo, setActivo] = useState(workspace?.embudo_auto?.activo ?? true);
  const [guardado, guardar] = useGuardado();

  async function cambiar(v: boolean) {
    setActivo(v);
    const r = await guardar('embudo-entrada', () => embudoApi.entrada(v));
    if (r) invalidateWorkspaceCache();
    else setActivo(!v);
  }

  return (
    <section className="flex max-w-3xl flex-col gap-3" data-embudo-entrada>
      <div className="flex items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">Consultas nuevas</h2>
          <p className="max-w-prose text-2sm text-ink-soft">Cómo llegan las {t.oportunidades.toLowerCase()} al {t.embudo.toLowerCase()}.</p>
        </div>
        <EstadoGuardadoAviso estado={guardado} />
      </div>
      <div className="overflow-hidden rounded-xl border border-line-soft bg-sheet">
        <label className="flex items-center justify-between gap-4 px-4 py-3.5 sm:px-5">
          <span>
            <span className="block text-sm font-medium">Cada consulta nueva entra sola</span>
            <span className="block text-2xs text-ink-soft">
              {activo
                ? `Cuando alguien te escribe por primera vez por WhatsApp, Instagram o Facebook, entra en la primera etapa con el canal y el botón "Ver chat".`
                : `Entra solo lo que cargás vos o arma el agente.`}
            </span>
          </span>
          <Switch checked={activo} disabled={!gestion} onCheckedChange={(v) => void cambiar(v)} aria-label="Cada consulta nueva entra sola" />
        </label>
      </div>
    </section>
  );
}
