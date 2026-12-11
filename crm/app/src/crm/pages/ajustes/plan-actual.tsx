/**
 * Tu plan (versión libre): el plan de la empresa, las personas, los canales y
 * la IA del mes. La versión libre no trae cobros: el plan lo asigna quien
 * administra la instalación desde Super Admin, y para cambiarlo se le escribe.
 */
import type { CanalesPlan, PlanEmpresa, PruebaPlan } from '@/lib/crm-api';
import { BarraUsoIA } from '@/crm/components/uso-ia';
import type { UsoIA } from '@/crm/lib/uso-ia';
import { MARCA } from '@/lib/marca';

export type DatosMiPlan = {
  plan: PlanEmpresa | null;
  usuarios: { usados: number; incluidos: number | null };
  ia: { prendida: boolean };
  /** La prueba del plan completo, si está en curso, y si ya terminó. */
  prueba?: PruebaPlan | null;
  prueba_vencida?: boolean;
};

const fechaCorta = (f: string) => new Date(f).toLocaleDateString('es-AR', { day: 'numeric', month: 'long' });

const resumenCanales = (c: CanalesPlan | null | undefined, extras: number) => {
  if (!c) return null;
  const partes = [c.whatsapp ? `${c.whatsapp} WhatsApp` : null, c.instagram ? `${c.instagram} Instagram` : null, c.facebook ? `${c.facebook} Facebook` : null].filter(Boolean);
  if (typeof c.total === 'number' && c.total > 0) return `${c.total} ${c.total === 1 ? 'canal' : 'canales'} a elección${extras ? ` + ${extras} extra` : ''}`;
  if (c.total === 0 || !partes.length) return extras ? `${extras} extra` : 'Sin canales';
  return partes.join(', ') + (extras ? ` + ${extras} extra` : '');
};

function lineaDelPlan(datos: DatosMiPlan): string | null {
  if (datos.prueba) {
    const p = datos.prueba;
    const quedan = p.dias <= 0 ? 'hoy es el último día' : p.dias === 1 ? 'queda 1 día' : `quedan ${p.dias} días`;
    return `Lo probás hasta el ${fechaCorta(p.hasta)} (${quedan}). Después pasás a ${p.vuelve_a}, con todo lo que cargaste intacto.`;
  }
  if (datos.prueba_vencida) return 'Tu prueba del plan completo terminó y tus datos siguen intactos.';
  return null;
}

export function PlanActual({ datos, uso }: { datos: DatosMiPlan; uso: UsoIA | null }) {
  const plan = datos.plan;
  const canales = plan?.ilimitado ? 'Sin tope' : resumenCanales(plan?.canales, plan?.extras?.cuentas ?? 0);
  const { usados, incluidos } = datos.usuarios;
  const linea = lineaDelPlan(datos);

  return (
    <section className="flex flex-col gap-5 rounded-2xl border border-borde-suave bg-panel p-5 shadow-apoyado sm:p-6" aria-label="Tu plan actual" data-plan-actual>
      <div className="min-w-0">
        <p className="text-3xl font-semibold tracking-tight text-ink">{plan?.nombre ?? 'Sin plan'}</p>
        {linea && <p className="mt-1.5 max-w-prose text-2sm leading-relaxed text-ink-soft tabular-nums">{linea}</p>}
      </div>

      <dl className="grid gap-x-8 gap-y-5 border-y border-line-soft py-5 sm:grid-cols-[auto_auto_minmax(0,1fr)]">
        <div className="flex flex-col gap-1">
          <dt className="text-2xs font-medium text-ink-soft">Personas</dt>
          <dd className="text-lg font-semibold tabular-nums">
            {usados}
            {incluidos != null && <span className="font-normal text-ink-soft"> de {incluidos}</span>}
          </dd>
        </div>
        {canales && (
          <div className="flex flex-col gap-1">
            <dt className="text-2xs font-medium text-ink-soft">Canales</dt>
            <dd className="text-base font-medium">{canales}</dd>
          </div>
        )}
        <div className="flex flex-col gap-1 sm:min-w-56">
          <dt className="sr-only">IA</dt>
          <dd>{datos.ia.prendida && uso ? <BarraUsoIA uso={uso} gestion={false} /> : <p className="text-2sm text-ink-soft">{datos.ia.prendida ? 'IA incluida' : 'Sin IA en este plan'}</p>}</dd>
        </div>
      </dl>

      <p className="max-w-prose text-2sm text-ink-soft" data-cambiar-plan>
        Para cambiar de plan, escribile a quien administra {MARCA.nombre}:{' '}
        <a className="font-medium text-ink underline underline-offset-2" href={`mailto:${MARCA.soporte}`}>
          {MARCA.soporte}
        </a>
        .
      </p>
    </section>
  );
}
