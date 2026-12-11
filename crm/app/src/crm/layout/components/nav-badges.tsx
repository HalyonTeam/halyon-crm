import { useRef } from 'react';
import { useAlertas } from '@/crm/lib/alertas-store';
import { useEntrantes } from '@/crm/lib/entrantes-store';
import { useSinLeerPorCanal } from '@/crm/lib/unread-store';
import { useVeTurnos } from '@/crm/components/entrantes';
import { debeLatir } from '@/crm/lib/movimiento';
import { cn } from '@/lib/utils';

// T8: sin leer va en tinta (como el número de iOS: un color para "nuevo");
// el ámbar queda para "hay que hacer algo", el rojo para lo vencido y el
// verde para turnos que entraron.
type Tono = 'tinta' | 'ambar' | 'rojo' | 'verde';

/**
 * Número que acompaña a un ítem del menú (chats y mails sin leer, comentarios
 * nuevos, tareas vencidas y, en Turnos, Clases o Reservas, lo que entró y
 * nadie vio: T12, Bloque 15, más grande para que se note).
 */
export function useNavBadge(id: string): { n: number; tono: Tono; grande?: boolean; latido: number } | null {
  const { chats, correo } = useSinLeerPorCanal();
  const { vencidas } = useAlertas();
  const veTurnos = useVeTurnos();
  // 14/10: lo mismo que suma la sección "Novedades" (lo que entró y lo que el cliente canceló o movió)
  const { total, items, cambios } = useEntrantes(veTurnos && id === 'turnos');
  const entrantes = (total && items.length ? total : 0) + cambios.length;
  const b: { n: number; tono: Tono; grande?: boolean } | null =
    // A4: Chats cuenta los chats sin leer; los comentarios nuevos se ven en su pestaña
    id === 'conversaciones' && chats > 0
      ? { n: chats, tono: 'rojo' }
      : id === 'correo' && correo > 0
        ? { n: correo, tono: 'rojo' }
        : id === 'tareas' && vencidas.length > 0
          ? { n: vencidas.length, tono: 'rojo' }
          : id === 'turnos' && entrantes > 0
            ? { n: entrantes, tono: 'rojo' }
            : null;
  const latido = latidoDe(id, b?.n ?? 0);
  return b ? { ...b, latido } : null;
}

/*
 * B8: el número del menú late una vez cuando sube (entró algo nuevo). Se
 * recuerda por ítem y fuera del componente, porque de 0 a 1 el número recién
 * aparece (se monta de cero) y también tiene que latir. Los primeros segundos
 * de la app no cuentan: ahí los números llegan con la primera carga.
 */
const ANTES = new Map<string, number>();
const LATIDOS = new Map<string, number>();
const ARRANQUE = Date.now();
const SIN_LATIR_AL_ARRANCAR_MS = 4000;
function latidoDe(id: string, n: number): number {
  const antes = ANTES.get(id);
  if (debeLatir(antes, n, Date.now() - ARRANQUE < SIN_LATIR_AL_ARRANCAR_MS)) LATIDOS.set(id, (LATIDOS.get(id) ?? 0) + 1);
  ANTES.set(id, n);
  return LATIDOS.get(id) ?? 0;
}

/** Si alguno de esos ítems tiene número (para marcar "Más" en el celular). */
export function useAlgunBadge(ids: string[]): boolean {
  const { chats, correo } = useSinLeerPorCanal();
  const { vencidas } = useAlertas();
  const veTurnos = useVeTurnos();
  const { total: entrantes } = useEntrantes(veTurnos && ids.includes('turnos'));
  return ids.some((id) => (id === 'conversaciones' && chats > 0) || (id === 'correo' && correo > 0) || (id === 'tareas' && vencidas.length > 0) || (id === 'turnos' && entrantes > 0));
}

/**
 * B8: cuando el número sube (entró algo nuevo) late una vez, sin moverse de su
 * lugar (solo scale). Al bajar o al aparecer con la pantalla, queda quieto.
 */
function useLatido(n: number): number {
  const antes = useRef(n);
  const latidos = useRef(0);
  if (debeLatir(antes.current, n)) latidos.current += 1;
  antes.current = n;
  return latidos.current;
}

export function Contador({ n, tono = 'tinta', grande = false, latido: externo, className }: { n: number; tono?: Tono; grande?: boolean; latido?: number; className?: string }) {
  const propio = useLatido(n);
  const latido = externo ?? propio;
  return (
    <span
      // La clave cambia con cada latido: el navegador vuelve a correr la animación
      key={latido}
      data-contador={tono}
      data-latido={latido || undefined}
      className={cn(
        latido > 0 && 'animar-latido',
        'inline-flex items-center justify-center rounded-full font-semibold tabular-nums',
        grande ? 'h-6 min-w-6 px-1.5 text-[13px] leading-none shadow-[0_0_0_2px_var(--paper)]' : 'h-[18px] min-w-[18px] px-1.5 text-[11px] leading-none',
        // 04/10 (Maxi): todo contador de "tenés N para ver" va en rojo, siempre ("tinta" quedó como sinónimo)
        cn('text-white', tono === 'verde' ? 'bg-verde dark:text-paper' : tono === 'ambar' ? 'bg-ambar dark:text-paper' : 'bg-rojo-punto dark:text-paper'),
        className,
      )}
    >
      {n > 99 ? '99+' : n}
    </span>
  );
}
