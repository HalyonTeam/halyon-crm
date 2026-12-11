/**
 * Aviso de la prueba de 14 días en Hoy (Bloque 8): cuántos días quedan del
 * plan completo y qué pasa después (sigue gratis, sin perder nada). Solo lo
 * ven dueños y administradores; en ámbar cuando quedan 3 días o menos.
 */
import { Clock, FlaskConical } from '@/components/iconos';
import { Link } from 'react-router-dom';
import type { PruebaPlan } from '@/lib/crm-api';
import { cn } from '@/lib/utils';
import { MARCA } from '@/lib/marca';

export function textoPrueba(p: PruebaPlan): string {
  if (p.dias <= 0) return `Hoy es el último día de tu prueba de ${p.plan}`;
  if (p.dias === 1) return `Tu prueba de ${p.plan} termina mañana`;
  return `Te quedan ${p.dias} días de prueba de ${p.plan}`;
}

export function AvisoPrueba({ prueba }: { prueba: PruebaPlan }) {
  const urgente = prueba.dias <= 3;
  return (
    <div
      data-aviso-prueba
      className={cn(
        'flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border px-4 py-3 text-2sm',
        urgente ? 'border-ambar/40 bg-ambar-bg text-ink' : 'border-line-soft bg-sheet text-ink',
      )}
    >
      <Clock className={cn('size-4 shrink-0', urgente ? 'text-ambar' : 'text-violeta')} aria-hidden="true" />
      <span className="font-medium">{textoPrueba(prueba)}.</span>
      <span className="text-ink-soft">Después seguís gratis con lo básico, sin perder nada de lo que cargaste.</span>
      <Link to="/crm/ajustes?seccion=cuenta&pestana=plan" className="ms-auto font-medium underline underline-offset-2">
        Ver mi plan
      </Link>
    </div>
  );
}

/** 06/10 (Maxi): la empresa está en la beta: todo abierto y gratis mientras dure. */
export function AvisoBeta() {
  return (
    <div data-aviso-beta className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl border border-borde-suave bg-panel shadow-apoyado px-4 py-3 text-2sm text-ink">
      <FlaskConical className="size-4 shrink-0 text-violeta" aria-hidden="true" />
      <span className="font-medium">Estás en la beta de {MARCA.nombre}.</span>
      <span className="text-ink-soft">Tenés todo abierto y gratis mientras dure. Cuando termine pasás al plan gratis sin perder nada.</span>
      <Link to="/crm/ajustes?seccion=cuenta&pestana=plan" className="ms-auto font-medium underline underline-offset-2">
        Ver mi plan
      </Link>
    </div>
  );
}
