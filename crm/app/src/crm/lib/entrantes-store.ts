import { useEffect, useState } from 'react';
import { entrantesApi, type CambioDeTurno, type Entrante } from '@/lib/crm-api';
import { alCambiar, respaldo } from '@/lib/tiempo-real';

/**
 * Lo que entra en Turnos, Clases o Reservas (T11/T12, Bloque 15): los turnos,
 * anotados y reservas que llegaron por la página o el agente y nadie del equipo
 * vio todavía. Antes aparecían recién al recargar (la pantalla de Turnos se
 * actualizaba cada 60 s y nada más avisaba). Ahora hay una sola consulta
 * chica cada 10 s para toda la app (se pausa con la pestaña oculta): el
 * número del menú, el aviso que aparece y "Entró recién" en Hoy salen de acá.
 * Cuando entra algo nuevo, las pantallas de Turnos se recargan solas
 * (evento "halyon:entro").
 */

export interface EstadoEntrantes {
  total: number;
  items: Entrante[];
  /** CV-13: lo que el cliente canceló o movió y esta persona no vio. */
  cambios: CambioDeTurno[];
  /** created_at del último que entró (para saber si hay algo nuevo). */
  ultimo: string | null;
  cargado: boolean;
}

export const INTERVALO_ENTRANTES_MS = 10_000;
export const EVENTO_ENTRO = 'halyon:entro';

let estado: EstadoEntrantes = { total: 0, items: [], cambios: [], ultimo: null, cargado: false };
let timer: ReturnType<typeof setInterval> | null = null;
const subs = new Set<(e: EstadoEntrantes) => void>();
const oyentesNuevos = new Set<(nuevos: Entrante[]) => void>();

/**
 * Los que entraron desde la última vez (por fecha de entrada). En la primera
 * carga no se anuncia nada (eso ya estaba); si la última vez no había nada
 * sin ver, todo lo que aparece es nuevo. Puro, para las pruebas.
 */
export function nuevosDesde(antes: string | null, items: Entrante[], primeraCarga = false): Entrante[] {
  if (primeraCarga) return [];
  if (!antes) return items;
  return items.filter((x) => x.entro > antes);
}

function publicar(e: EstadoEntrantes) {
  estado = e;
  subs.forEach((s) => s(estado));
}

export async function refrescarEntrantes() {
  try {
    const r = await entrantesApi.nuevos();
    const previo = estado;
    const nuevos = nuevosDesde(previo.ultimo, r.items, !previo.cargado);
    // El "último" nunca retrocede: marcar visto no hace que se vuelvan a anunciar
    const ultimo = previo.ultimo && (!r.ultimo || previo.ultimo > r.ultimo) ? previo.ultimo : r.ultimo;
    publicar({ total: r.total, items: r.items, cambios: r.cambios ?? [], ultimo, cargado: true });
    if (nuevos.length) {
      oyentesNuevos.forEach((o) => o(nuevos));
      window.dispatchEvent(new CustomEvent(EVENTO_ENTRO, { detail: nuevos }));
    }
  } catch {
    /* se reintenta en la próxima vuelta */
  }
}

/** Marca como visto (uno, varios o todo). Se descuenta enseguida en la pantalla. */
export async function marcarVisto(ids?: string[]) {
  const quedan = ids ? estado.items.filter((x) => !ids.includes(x.id)) : [];
  // "Listo, ya los vi" (sin ids) también da por vistos los cambios (CV-13)
  const cambios = ids ? undefined : estado.cambios.map((x) => x.id);
  publicar({ ...estado, items: quedan, cambios: ids ? estado.cambios : [], total: ids ? Math.max(0, estado.total - (estado.items.length - quedan.length)) : 0 });
  await entrantesApi.visto(ids, cambios).catch(() => {});
  refrescarEntrantes();
}

/** CV-13: un cambio (cancelado o movido) visto en Hoy; también queda leído en la campana. */
export async function marcarCambioVisto(id: string) {
  publicar({ ...estado, cambios: estado.cambios.filter((x) => x.id !== id) });
  await entrantesApi.visto(undefined, [id], true).catch(() => {});
}

const alVolver = () => document.visibilityState === 'visible' && refrescarEntrantes();

function empezar() {
  if (timer) return;
  refrescarEntrantes();
  const toca = respaldo();
  timer = setInterval(() => document.visibilityState !== 'hidden' && toca() && refrescarEntrantes(), INTERVALO_ENTRANTES_MS);
  document.addEventListener('visibilitychange', alVolver);
}

function parar() {
  if (!timer) return;
  clearInterval(timer);
  timer = null;
  document.removeEventListener('visibilitychange', alVolver);
  estado = { total: 0, items: [], cambios: [], ultimo: null, cargado: false };
}

/** El estado compartido. activo: si la persona ve Turnos (si no, no se consulta nada). */
export function useEntrantes(activo = true): EstadoEntrantes {
  const [e, setE] = useState(estado);
  useEffect(() => {
    if (!activo) return;
    subs.add(setE);
    empezar();
    setE(estado);
    return () => {
      subs.delete(setE);
      if (subs.size === 0 && oyentesNuevos.size === 0) parar();
    };
  }, [activo]);
  return activo ? e : { total: 0, items: [], cambios: [], ultimo: null, cargado: false };
}

/** Avisa cada vez que entra algo nuevo (para el cartelito). */
export function useAlEntrar(fn: (nuevos: Entrante[]) => void, activo = true) {
  useEffect(() => {
    if (!activo) return;
    oyentesNuevos.add(fn);
    empezar();
    return () => {
      oyentesNuevos.delete(fn);
      if (subs.size === 0 && oyentesNuevos.size === 0) parar();
    };
  }, [fn, activo]);
}

/** Recarga una pantalla cuando entra algo (Turnos, Clases, Reservas, Hoy). */
export function useRecargarAlEntrar(recargar: () => void) {
  useEffect(() => {
    const f = () => recargar();
    window.addEventListener(EVENTO_ENTRO, f);
    return () => window.removeEventListener(EVENTO_ENTRO, f);
  }, [recargar]);
}

/** A dónde lleva cada cosa que entró. */
export function linkDe(x: Pick<Entrante, 'id' | 'tipo' | 'inicio'>): string {
  // CL1: un pedido de clases fijas se abre en "Alumnos fijos"
  if (x.tipo === 'fija' || !x.inicio) return `/crm/turnos?vista=fijos&fija=${x.id}`;
  const d = new Date(x.inicio);
  const dia = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return x.tipo === 'reserva' ? `/crm/turnos?dia=${dia}&reserva=${x.id}` : `/crm/turnos?dia=${dia}&turno=${x.id}`;
}

/** "Turno", "Se anotó a una clase", "Reserva" (para el cartel y las listas). */
export function queEntro(x: Pick<Entrante, 'tipo' | 'origen'>): string {
  const red = ({ whatsapp: 'WhatsApp', instagram: 'Instagram', facebook: 'Facebook' } as Record<string, string>)[x.origen ?? ''];
  const por = red ? ` por ${red}` : x.origen === 'web' ? ' por tu página' : '';
  if (x.tipo === 'fija') return `Pidió clases fijas${por}`;
  if (x.tipo === 'clase') return `Se anotó a una clase${por}`;
  if (x.tipo === 'reserva') return `Reserva nueva${por}`;
  return `Turno nuevo${por}`;
}

// CV-30: turnos y reservas que entran o cambian, al instante
alCambiar(['turnos', 'avisos'], () => timer && refrescarEntrantes());
