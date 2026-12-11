/**
 * Clases fijas y planes por semana (CL1, Bloque 17 bis): lo que comparten la
 * página pública, el CRM y las pruebas.
 */
import type { ContactoNegocio, PlanFijo } from '@/lib/crm-api';
import type { Moneda } from './monedas';

export const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
export const DIAS_CORTOS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
/** La semana empieza el lunes. */
export const ORDEN_SEMANA = [1, 2, 3, 4, 5, 6, 0];

export type Franja = 'manana' | 'tarde' | 'noche' | 'cualquiera';
export const FRANJAS: { valor: Franja; nombre: string; texto: string }[] = [
  { valor: 'manana', nombre: 'A la mañana', texto: 'a la mañana' },
  { valor: 'tarde', nombre: 'A la tarde', texto: 'a la tarde' },
  { valor: 'noche', nombre: 'A la noche', texto: 'a la noche' },
  { valor: 'cualquiera', nombre: 'Cualquier horario', texto: 'en cualquier horario' },
];

/** "3 veces por semana" / "1 vez por semana". */
export const vecesTexto = (n: number) => `${n} ${n === 1 ? 'vez' : 'veces'} por semana`;

/** Un horario elegido: la clase (slug o id), el día y la hora. */
export interface Eleccion {
  clave: string;
  dia: number;
  hora: string;
}

export const claveHorario = (clave: string, dia: number, hora: string) => `${clave}|${dia}|${hora}`;

/**
 * Toca un horario: si ya estaba, se saca; si no, se suma mientras no se pase
 * de las veces del plan (sin plan, sin tope). Devuelve la lista nueva.
 */
export function tocarHorario(elegidos: Eleccion[], h: Eleccion, veces: number | null): Eleccion[] {
  const k = claveHorario(h.clave, h.dia, h.hora);
  if (elegidos.some((e) => claveHorario(e.clave, e.dia, e.hora) === k)) return elegidos.filter((e) => claveHorario(e.clave, e.dia, e.hora) !== k);
  if (veces !== null && elegidos.length >= veces) {
    // Con el plan completo, el nuevo reemplaza al último elegido (así no hay que destildar primero)
    return [...elegidos.slice(0, veces - 1), h];
  }
  return [...elegidos, h];
}

/** ¿Se puede tocar ese horario? Sin lugar no (salvo que ya fuera suyo). */
export const sePuedeElegir = (lugares: number, yaEsSuyo = false) => lugares > 0 || yaEsSuyo;

/** El pedido que le llega al negocio cuando no encuentra horario. */
export function textoSinHorario({ plan, franja, nombre }: { plan: PlanFijo | null; franja: Franja; nombre?: string }): string {
  const f = FRANJAS.find((x) => x.valor === franja)?.texto ?? '';
  const que = plan ? `${plan.nombre.toLowerCase() === vecesTexto(plan.veces) ? vecesTexto(plan.veces) : `el plan ${plan.nombre} (${vecesTexto(plan.veces)})`}` : 'venir todas las semanas';
  return `Hola!${nombre ? ` Soy ${nombre.trim()}.` : ''} Quiero ${que} ${f} y no encuentro lugar. ¿Me ayudan?`.replace(/\s+/g, ' ');
}

/**
 * "Escribinos": el WhatsApp del negocio (nunca el de Halyon) con el pedido
 * escrito; si no tiene, su teléfono; si tampoco, su mail. null si no hay nada.
 */
export function linkEscribinos(c: ContactoNegocio | null | undefined, texto: string): { href: string; por: 'whatsapp' | 'telefono' | 'mail' } | null {
  if (!c) return null;
  if (c.whatsapp) return { href: `https://wa.me/${c.whatsapp.replace(/\D/g, '')}?text=${encodeURIComponent(texto)}`, por: 'whatsapp' };
  if (c.telefono) return { href: `tel:${c.telefono.replace(/[^\d+]/g, '')}`, por: 'telefono' };
  if (c.mail) return { href: `mailto:${c.mail}?subject=${encodeURIComponent('Clases fijas')}&body=${encodeURIComponent(texto)}`, por: 'mail' };
  return null;
}

/** Precio informativo del plan ("$ 32.000 · Por mes"). */
export function precioDelPlan(p: Pick<PlanFijo, 'precio' | 'moneda' | 'detalle'>, monto: (n: number, m: Moneda) => string): string | null {
  const partes = [p.precio ? monto(p.precio, p.moneda ?? 'ARS') : null, p.detalle || null].filter(Boolean);
  return partes.length ? partes.join(' · ') : null;
}
