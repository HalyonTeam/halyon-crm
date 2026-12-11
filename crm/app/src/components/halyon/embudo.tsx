import { etapaPorId, SEMAFORO, type Etapa } from '@/crm/lib/embudo';
import type { Semaforo } from '@/lib/crm-api';
import { cn } from '@/lib/utils';
import { Chip } from './piezas';

export function SemaforoPunto({ valor, className }: { valor: Semaforo | null | undefined; className?: string }) {
  // T19: que no sea solo color: se nombra al pasar el mouse y en el lector de pantalla
  if (!valor) return <span role="img" title="Sin semáforo" className={cn('size-2.5 shrink-0 rounded-full border border-line-strong', className)} aria-label="Sin semáforo" />;
  return <span role="img" title={`Semáforo: ${SEMAFORO[valor].corto}`} className={cn('size-2.5 shrink-0 rounded-full', SEMAFORO[valor].punto, className)} aria-label={`Semáforo: ${SEMAFORO[valor].corto}`} />;
}

export function SemaforoChip({ valor }: { valor: Semaforo | null | undefined }) {
  if (!valor) return null;
  const tono = valor === 'verde' ? 'verde' : valor === 'amarillo' ? 'ambar' : 'rojo';
  return (
    <Chip tono={tono}>
      <SemaforoPunto valor={valor} className="size-2" />
      {SEMAFORO[valor].corto}
    </Chip>
  );
}

export function EtapaChip({ etapa, etapas }: { etapa: string; etapas?: Etapa[] }) {
  const e = etapaPorId(etapa, etapas);
  const tono = e.tipo === 'ganada' ? 'verde' : e.tipo === 'perdida' ? 'rojo' : 'neutro';
  return <Chip tono={tono}>{e.nombre}</Chip>;
}
