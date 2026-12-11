/** Mi cuenta → Plan (P22): el plan de la empresa, las personas y la IA del mes. Solo dueños. */
import { useCallback, useEffect, useState } from 'react';
import { miPlanApi } from '@/lib/crm-api';
import { useUsoIA } from '@/crm/components/uso-ia';
import { PlanActual } from './plan-actual';

type Datos = Awaited<ReturnType<typeof miPlanApi>>;

export function MiPlan() {
  const [d, setD] = useState<Datos | null>(null);
  const uso = useUsoIA();
  const cargar = useCallback(
    () =>
      miPlanApi()
        .then(setD)
        .catch(() => setD(null)),
    [],
  );
  useEffect(() => {
    cargar();
  }, [cargar]);
  if (!d) return null;
  return (
    // Tanda 2 (10/10): sin la caja de afuera; el resumen del plan es su propia caja y las tarjetas
    // de los planes van sueltas debajo (nada de tarjeta en tarjeta)
    <section className="flex flex-col gap-4" aria-labelledby="titulo-tu-plan">
      <div>
        <h2 id="titulo-tu-plan" className="text-lg font-semibold">Tu plan</h2>
        {!d.plan && <p className="mt-1 max-w-prose text-2sm text-ink-soft">Todavía no tenés un plan asignado. Si tenés dudas, escribinos.</p>}
      </div>
      <PlanActual datos={d} uso={uso} />
    </section>
  );
}
