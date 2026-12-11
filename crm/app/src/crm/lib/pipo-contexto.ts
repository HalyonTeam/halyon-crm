/**
 * La charla o el mail abierto, para Pipo (P2, Bloque 17). Chats y Correo la
 * anotan acá al abrirla (y la sacan al cerrarla); el panel de Pipo la lee
 * para trabajar sobre ella y, con "Usar en la respuesta", deja el texto en el
 * cuadro para escribir de esa charla (nunca lo manda).
 */
import { useEffect, useState, type ReactNode } from 'react';

export interface CharlaParaPipo {
  id: string;
  nombre: string;
  /** whatsapp, instagram, facebook… o email (Correo). */
  canal: string;
  /** Deja el texto en el cuadro para escribir de esta charla (no lo manda). */
  usarRespuesta?: (texto: string) => void;
}

/** Una acción rápida que se pidió desde afuera del panel (el botón de la charla, el menú del cuadro). */
export type AccionRapida = 'contestar' | 'falta' | 'resumen' | 'al-dia';

let actual: CharlaParaPipo | null = null;
let pendiente: AccionRapida | null = null;
const subs = new Set<() => void>();
const avisar = () => subs.forEach((s) => s());

export function anotarCharla(c: CharlaParaPipo | null) {
  actual = c;
  avisar();
}

/** La charla (o el mail) que está abierta ahora, o null. */
export function usePipoCharla(): CharlaParaPipo | null {
  const [, setN] = useState(0);
  useEffect(() => {
    const s = () => setN((n) => n + 1);
    subs.add(s);
    return () => {
      subs.delete(s);
    };
  }, []);
  return actual;
}

/** Chats y Correo: anotan su charla mientras está abierta. */
export function useAnotarCharla(c: CharlaParaPipo | null) {
  const id = c?.id ?? null;
  const nombre = c?.nombre ?? '';
  const canal = c?.canal ?? '';
  const usar = c?.usarRespuesta;
  useEffect(() => {
    if (!id) return;
    anotarCharla({ id, nombre, canal, usarRespuesta: usar });
    return () => {
      if (actual?.id === id) anotarCharla(null);
    };
  }, [id, nombre, canal, usar]);
}

/** Pide una acción rápida para cuando el panel se abra (la toma una sola vez). */
export function pedirAccion(a: AccionRapida | null) {
  pendiente = a;
  avisar();
}
export function tomarAccionPendiente(): AccionRapida | null {
  const a = pendiente;
  pendiente = null;
  return a;
}

// ─── Datos nuevos de la charla abierta ──────────────────────────────────────
// La charla le pasa a la ventana de Pipo lo que encontró para guardar (el
// bloque para elegir y guardar), así Pipo lo muestra adentro y no en la charla.

let datos: ReactNode | null = null;

export function useAnotarDatosCharla(nodo: ReactNode | null) {
  useEffect(() => {
    datos = nodo;
    avisar();
  });
  useEffect(
    () => () => {
      datos = null;
      avisar();
    },
    [],
  );
}

/** Lo que la charla abierta tiene para guardar, o null. */
export function useDatosCharla(): ReactNode | null {
  usePipoCharla();
  return datos;
}
