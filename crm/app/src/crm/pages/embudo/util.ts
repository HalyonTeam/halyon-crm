import type { Etapa } from '@/crm/lib/embudo';
import { diasFrio } from '@/crm/lib/embudo';
import type { ApiLead } from '@/lib/crm-api';

const DIA = 86_400_000;

/** Días en la etapa y si ya se enfrió (pasó más tiempo del que permite la etapa). */
export function frio(l: ApiLead, e: Etapa) {
  const desde = new Date(l.etapa_cambiada_at ?? l.created_at).getTime();
  const tocada = new Date(l.updated_at ?? l.created_at).getTime();
  const dias = Math.floor((Date.now() - desde) / DIA);
  const quieta = Math.floor((Date.now() - tocada) / DIA);
  return {
    dias,
    frio: e.tipo === 'abierta' && dias > diasFrio(e) && quieta > diasFrio(e),
  };
}

/** Estado del próximo paso: atrasado, falta o al día. */
export function estadoPaso(l: ApiLead): 'atrasado' | 'falta' | 'ok' {
  if (!l.proxima_accion) return 'falta';
  if (
    l.proxima_accion_at &&
    new Date(l.proxima_accion_at).getTime() < Date.now()
  )
    return 'atrasado';
  return 'ok';
}

/** Monto en pesos (los dólares se pasan con la cotización). */
export function enPesos(
  l: Pick<ApiLead, 'monto' | 'moneda'>,
  dolar: number | null,
): number {
  if (l.monto == null) return 0;
  if (l.moneda === 'USD') return dolar ? Number(l.monto) * dolar : 0;
  return Number(l.monto);
}

/** Orden dentro de una etapa: primero lo atrasado, después por fecha del próximo paso. */
export function ordenar(a: ApiLead, b: ApiLead) {
  const pa = estadoPaso(a);
  const pb = estadoPaso(b);
  const peso = { atrasado: 0, falta: 1, ok: 2 } as const;
  if (peso[pa] !== peso[pb]) return peso[pa] - peso[pb];
  const fa = a.proxima_accion_at
    ? new Date(a.proxima_accion_at).getTime()
    : Infinity;
  const fb = b.proxima_accion_at
    ? new Date(b.proxima_accion_at).getTime()
    : Infinity;
  if (fa !== fb) return fa - fb;
  return new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime();
}

export const MOTIVOS_DESCARTE = [
  'No le interesa por ahora',
  'Ya tiene web o proveedor',
  'Le pareció caro',
  'No respondió más',
  'No encaja con lo que hacemos',
];
