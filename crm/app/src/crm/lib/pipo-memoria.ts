/**
 * La charla con Pipo no se pierde al recargar (F3). Se guarda en el
 * navegador (sessionStorage: dura lo que la pestaña), por persona y empresa,
 * así otra persona u otra empresa en la misma compu no la ven. Si el
 * navegador no deja guardar, queda solo en memoria, como antes.
 */
import type { AccionAsistente, MensajeAsistente, PracticaPipo, PropuestaPipo } from '@/lib/crm-api';

/**
 * Un mensaje de la charla con Pipo. Bloque 17 (P3): lo que propone hacer
 * (propuestas) y cómo quedó cada una (confirmada o descartada), así al
 * recargar no se vuelve a ofrecer lo que ya se hizo.
 */
export type ItemPipo = MensajeAsistente & {
  /** Cuándo se dijo (CV-89: la hora va en cada burbuja). Las charlas viejas no la tienen. */
  hora?: string;
  acciones?: AccionAsistente[];
  propuestas?: PropuestaPipo[];
  estados?: Record<string, { estado: 'hecha' | 'descartada'; texto?: string; link?: string }>;
};

export interface MemoriaPipo {
  ayuda: ItemPipo[];
  practica: ItemPipo[];
  semilla: number;
  corregida: boolean;
  /** Qué se está practicando en el Laboratorio de Pipo (con más de un rubro). */
  practicaElegida?: PracticaPipo | null;
}

const PRACTICAS_VALIDAS = new Set(['ventas', 'inmobiliaria', 'servicios', 'clases', 'gastronomia']);

const PREFIJO = 'halyon:pipo-charla:';
/** Lo último de cada charla (lo que la API mira también es lo último). */
const MAXIMO = 40;

/** Lo más largo que se manda de cada mensaje (la API lee hasta 4000 caracteres). */
export const MAXIMO_TEXTO = 4000;

/**
 * Lo que se le manda a la API (AU-17): los últimos 40 mensajes, cada uno de
 * hasta 4000 caracteres. Antes se mandaba todo y, pasadas unas 20 preguntas o
 * con un adjunto largo, la API lo rechazaba y Pipo quedaba trabado.
 */
export function paraMandar(xs: ItemPipo[]): MensajeAsistente[] {
  return xs.slice(-MAXIMO).map(({ rol, texto }) => ({ rol, texto: texto.slice(0, MAXIMO_TEXTO) }));
}

export const memoriaVacia = (): MemoriaPipo => ({ ayuda: [], practica: [], semilla: 0, corregida: false, practicaElegida: null });

export function claveMemoria(empresa: string | null | undefined, persona: string | null | undefined): string | null {
  return empresa && persona ? `${PREFIJO}${empresa}:${persona}` : null;
}

type Almacen = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>;

function almacenDelNavegador(): Almacen | null {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage : null;
  } catch {
    return null;
  }
}

const esItem = (x: unknown): x is ItemPipo =>
  !!x && typeof x === 'object' && ((x as ItemPipo).rol === 'usuario' || (x as ItemPipo).rol === 'asistente') && typeof (x as ItemPipo).texto === 'string';

const items = (x: unknown): ItemPipo[] => (Array.isArray(x) ? x.filter(esItem).slice(-MAXIMO) : []);

/** Lee la charla guardada; si no hay o está rota, una vacía. */
export function leerMemoria(clave: string | null, almacen: Almacen | null = almacenDelNavegador()): MemoriaPipo {
  if (!clave || !almacen) return memoriaVacia();
  try {
    const crudo = almacen.getItem(clave);
    if (!crudo) return memoriaVacia();
    const d = JSON.parse(crudo) as Partial<MemoriaPipo>;
    return {
      ayuda: items(d.ayuda),
      practica: items(d.practica),
      semilla: Number.isInteger(d.semilla) ? Number(d.semilla) : 0,
      corregida: d.corregida === true,
      practicaElegida: typeof d.practicaElegida === 'string' && PRACTICAS_VALIDAS.has(d.practicaElegida) ? d.practicaElegida : null,
    };
  } catch {
    return memoriaVacia();
  }
}

export function guardarMemoria(clave: string | null, m: MemoriaPipo, almacen: Almacen | null = almacenDelNavegador()): void {
  if (!clave || !almacen) return;
  try {
    if (!m.ayuda.length && !m.practica.length) {
      almacen.removeItem(clave);
      return;
    }
    almacen.setItem(clave, JSON.stringify({ ...m, ayuda: m.ayuda.slice(-MAXIMO), practica: m.practica.slice(-MAXIMO) }));
  } catch {
    /* sin lugar o bloqueado: queda solo en memoria */
  }
}

/** Al salir de la cuenta se borran todas las charlas guardadas en esta pestaña. */
export function borrarMemorias(almacen: Almacen | null = almacenDelNavegador()): void {
  if (!almacen) return;
  try {
    const claves: string[] = [];
    for (let i = 0; i < almacen.length; i++) {
      const k = almacen.key(i);
      if (k?.startsWith(PREFIJO)) claves.push(k);
    }
    for (const k of claves) almacen.removeItem(k);
  } catch {
    /* nada */
  }
}
