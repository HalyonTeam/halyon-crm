/**
 * La barra de uso de la IA (IA1, Bloque 18 B): "Usaste X % de la IA incluida
 * este mes". La ve todo el equipo, sin dólares; los dólares solo los manda la
 * API a dueños y administradores (y solo ellos los ven acá).
 */
import { usd } from '@/lib/formato';

export type EstadoUsoIA = 'ok' | 'cerca' | 'tope' | 'apagada' | 'desconocido' | 'sin_tope';

export interface UsoIA {
  prendida: boolean;
  porcentaje: number | null;
  /** A24: se gastó algo, pero menos del 1 %. */
  menos_de_uno?: boolean;
  estado: EstadoUsoIA;
  /** Primer día del mes que viene ("2026-10-01"). */
  vuelve_el: string;
  creditos: { prendidos: boolean; saldo: number | null };
  /** Plan "Dueño" (B3): la empresa no tiene tope de IA (vale el general de Halyon). */
  sin_tope?: boolean;
  /** Solo para dueños y administradores (sin tope: tope null). */
  usd?: { gastado: number; tope: number | null; extra: number };
}

const fechaLarga = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('es-AR', { day: 'numeric', month: 'long' });

/** Los textos de la barra según quién mira. `gestion`: dueño o administrador. */
export function textosUsoIA(u: UsoIA, gestion: boolean) {
  if (u.sin_tope) {
    return {
      titulo: 'IA sin tope en tu plan',
      dolares: gestion && u.usd ? `${usd(u.usd.gastado)} usados este mes` : null,
      detalle: 'Tu plan no tiene un límite de IA por mes.',
    };
  }
  const vuelve = fechaLarga(u.vuelve_el);
  const titulo = u.porcentaje === null ? 'IA de este mes' : `Usaste ${u.porcentaje === 0 && u.menos_de_uno ? 'menos de 1' : u.porcentaje} % de la IA incluida este mes`;
  // Los dólares solo si la API los mandó y quien mira es de gestión (doble resguardo)
  const dolares = gestion && u.usd ? `${usd(u.usd.gastado)} de ${usd(u.usd.tope ?? 0)}${u.usd.extra > 0 ? ` (incluye ${usd(u.usd.extra)} extra de este mes)` : ''}` : null;
  const ampliar = gestion ? 'Si necesitás más, escribinos y lo ampliamos.' : 'Si necesitás más, pedíselo a quien administra el CRM.';
  const detalle =
    u.estado === 'tope'
      ? `Se terminó la IA incluida este mes: el agente y Pipo se pausan y el resto del CRM sigue andando. Vuelve el ${vuelve}. ${ampliar}`
      : u.estado === 'cerca'
        ? `Queda poco. Al llegar al 100 %, el agente y Pipo se pausan hasta el ${vuelve}; el resto del CRM sigue andando.`
        : `Al llegar al 100 %, el agente y Pipo se pausan hasta el mes que viene. El resto del CRM sigue andando.`;
  return { titulo, dolares, detalle };
}

/** Color de la barra. */
export const colorUsoIA = (e: EstadoUsoIA) => (e === 'tope' ? 'bg-rojo-punto' : e === 'cerca' ? 'bg-ambar' : 'bg-acento');

/** En el panel de Pipo la barra aparece solo cuando importa: cerca del tope o en el tope. */
export const mostrarEnPipo = (u: UsoIA | null) => !!u && u.prendida && (u.estado === 'cerca' || u.estado === 'tope');
