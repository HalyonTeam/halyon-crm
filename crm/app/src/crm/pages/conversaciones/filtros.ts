/**
 * Filtros de Chats (C1, Bloque 14): a la vista queda solo lo principal
 * (Todas · Sin leer · Mías); el canal, la cuenta y el resto de los filtros
 * van en "Filtros", y lo que esté elegido ahí se ve como un chip que se saca
 * con la ×, así siempre se sabe qué se está mirando.
 */
import type { CanalCharla, FiltroCharlas } from '@/lib/crm-api';

export const FILTROS: { id: FiltroCharlas; nombre: string; solo?: 'ventas' | 'turnos' }[] = [
  { id: 'abiertas', nombre: 'Todas' },
  { id: 'sin-leer', nombre: 'Sin leer' },
  { id: 'mias', nombre: 'Mías' },
  { id: 'sin-responder', nombre: 'Sin responder' },
  { id: 'sin-asignar', nombre: 'Sin asignar' },
  { id: 'derivadas', nombre: 'Piden una persona' },
  { id: 'con-oportunidad', nombre: 'Con oportunidad', solo: 'ventas' },
  { id: 'con-turno', nombre: 'Con turno', solo: 'turnos' },
  { id: 'archivadas', nombre: 'Archivadas' },
];

/** Los que quedan siempre a la vista. */
export const PRINCIPALES: FiltroCharlas[] = ['abiertas', 'sin-leer', 'mias'];

export const esPrincipal = (f: FiltroCharlas) => PRINCIPALES.includes(f);

/** Los filtros que corresponden a la empresa (con oportunidad solo si vende, con turno solo si da turnos). */
export function filtrosDeLaEmpresa(f: { ventas: boolean; turnos: boolean }) {
  return FILTROS.filter((x) => !x.solo || (x.solo === 'ventas' ? f.ventas : f.turnos));
}

export type ChipActivo = { clave: 'canal' | 'cuenta' | 'tema' | 'filtro'; texto: string };

/**
 * Lo elegido en "Filtros", como chips (en orden: canal, cuenta, tema, filtro).
 * Los principales no cuentan: esos ya se ven marcados en la fila de arriba.
 */
export function filtrosActivos(
  elegido: { filtro: FiltroCharlas; canal: CanalCharla | null; cuenta: string | null; tema?: string | null },
  nombres: { canal: (c: CanalCharla) => string | undefined; cuenta: (clave: string) => string | undefined; tema?: (t: string) => string | undefined },
): ChipActivo[] {
  const chips: ChipActivo[] = [];
  if (elegido.canal) chips.push({ clave: 'canal', texto: nombres.canal(elegido.canal) ?? elegido.canal });
  if (elegido.cuenta) chips.push({ clave: 'cuenta', texto: nombres.cuenta(elegido.cuenta) ?? 'Una cuenta' });
  // Bloque 16 bis: por tema (turnos, ventas o consulta)
  if (elegido.tema) chips.push({ clave: 'tema', texto: nombres.tema?.(elegido.tema) ?? elegido.tema });
  if (!esPrincipal(elegido.filtro)) chips.push({ clave: 'filtro', texto: FILTROS.find((x) => x.id === elegido.filtro)?.nombre ?? elegido.filtro });
  return chips;
}

/** Bloque 16 bis: el tema de una charla, solo si los agentes atienden más de un tema (si no, es ruido). */
export function temaVisible(tema: string | null | undefined, temas: { id: string; nombre: string }[]) {
  if (!tema || temas.length < 2) return null;
  return temas.find((t) => t.id === tema)?.nombre ?? null;
}

/**
 * A20 (04/10): la lista vacía invita a conectar WhatsApp si no está conectado,
 * con el filtro de WhatsApp o con "Todos los canales" (antes, solo con el de WhatsApp).
 */
export function invitarAConectarWhatsapp(x: { cantidad: number; canal: string | null; sinWhatsapp: boolean; busqueda: string }): boolean {
  return x.cantidad === 0 && x.sinWhatsapp && !x.busqueda.trim() && (x.canal === null || x.canal === 'whatsapp');
}
