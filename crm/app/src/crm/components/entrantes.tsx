/**
 * Lo que entra, a la vista (T11, T12 y T13, Bloque 15):
 *  - VigiaEntrantes: mientras la app está abierta, cuando entra un turno, un
 *    anotado o una reserva aparece un aviso con "Ver" (sin recargar).
 *  - NuevosSinVer: la lista de lo que entró y nadie vio, arriba de Turnos,
 *    Clases o Reservas, y "Entró recién" en Hoy.
 */
import { useCallback, useRef } from 'react';
import { ArrowRightLeft, BellRing, CalendarClock, GraduationCap, MessageCircle, MessageCircleOff, Repeat, UtensilsCrossed, XCircle } from '@/components/iconos';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import type { Entrante } from '@/lib/crm-api';
import { cuando, hace } from '@/lib/formato';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { useWorkspace } from '@/crm/hooks/use-workspace';
import { useTipoNegocio } from '@/crm/lib/turnos-tipo';
import { useWorkspaceFeatures } from '@/crm/hooks/use-workspace-features';
import { linkDe, marcarCambioVisto, marcarVisto, queEntro, useAlEntrar, useEntrantes } from '@/crm/lib/entrantes-store';

/** Si esta persona ve la sección de turnos (y entonces se consulta lo que entra). */
export function useVeTurnos(): boolean {
  const { accesos, loading } = useWorkspace();
  const f = useWorkspaceFeatures();
  return !loading && f.hasAppointments && accesos.turnos !== 'no';
}

const ICONO = { turno: CalendarClock, clase: GraduationCap, reserva: UtensilsCrossed, fija: Repeat } as const;

/** Cuándo es (un pedido de clases fijas no tiene un día: es todas las semanas). */
const cuandoEs = (x: Entrante) => (x.inicio ? cuando(x.inicio) : 'todas las semanas');

/** El aviso que aparece cuando entra algo, en cualquier pantalla. */
export function VigiaEntrantes() {
  const activo = useVeTurnos();
  const navegar = useNavigate();
  const alEntrar = useCallback(
    (nuevos: Entrante[]) => {
      for (const x of nuevos.slice(0, 3)) {
        toast(queEntro(x), {
          description: `${x.nombre} · ${x.que} · ${cuandoEs(x)}`,
          duration: 12_000,
          icon: <BellRing className="size-4" />,
          action: { label: 'Ver', onClick: () => navegar(linkDe(x)) },
        });
      }
      if (nuevos.length > 3) toast(`Y ${nuevos.length - 3} más`, { action: { label: 'Ver', onClick: () => navegar('/crm/turnos') } });
    },
    [navegar],
  );
  useAlEntrar(alEntrar, activo);
  return null;
}

/**
 * Lo que entró y nadie vio. En Turnos, Clases y Reservas va arriba; en Hoy,
 * como "Entró recién". Tocar "Ver" lo abre y lo marca visto.
 */
export function NuevosSinVer({ enHoy = false, className }: { enHoy?: boolean; className?: string }) {
  const activo = useVeTurnos();
  const { role, accesos } = useWorkspace();
  const puedeMarcar = role !== 'viewer' && accesos.turnos === 'editar';
  const { total, items, cambios } = useEntrantes(activo);
  const { textos: textosTurnos } = useTipoNegocio();
  const navegar = useNavigate();
  // B8: lo que entra mientras mirás aparece suave (la sección, si no estaba, y
  // cada turno nuevo). Lo que ya estaba al abrir la pantalla queda quieto.
  const vistos = useRef<Set<string> | null>(null);
  const estaba = useRef<boolean | null>(null);
  const seccionNueva = useRef(false);
  // CV-13: también lo que el cliente canceló o movió ("Novedades de turnos")
  const conNuevos = !!total && items.length > 0;
  const visible = activo && (conNuevos || cambios.length > 0);
  const cuenta = (conNuevos ? total : 0) + cambios.length;
  if (vistos.current === null) vistos.current = new Set(visible ? items.map((x) => x.id) : []);
  else if (visible && !estaba.current) {
    // La sección aparece (no estaba): entra ella entera, no cada renglón
    seccionNueva.current = true;
    for (const x of items) vistos.current.add(x.id);
  }
  estaba.current = visible;
  const yaVistos = vistos.current;
  const nuevos = new Set(items.filter((x) => !yaVistos.has(x.id)).map((x) => x.id));
  if (!visible) return null;
  return (
    <section className={cn('flex flex-col gap-2 rounded-xl border border-verde/30 bg-verde-bg px-4 py-3', seccionNueva.current && 'animar-entrada-arriba', className)} data-nuevos-sin-ver aria-live="polite">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-base font-semibold">
          <span className="grid size-7 place-items-center rounded-full bg-verde text-2sm font-bold text-white tabular-nums">{cuenta > 99 ? '99+' : cuenta}</span>
          {enHoy || cambios.length ? `Novedades de ${textosTurnos.varios}` : total === 1 ? 'Entró uno nuevo' : `Entraron ${total} nuevos`}
        </h2>
        {puedeMarcar && (
          <Button size="sm" variant="ghost" onClick={() => marcarVisto()} data-ya-los-vi>
            Listo, ya {cuenta === 1 ? 'lo vi' : 'los vi'}
          </Button>
        )}
      </div>
      <ul className="flex flex-col divide-y divide-verde/15">
        {cambios.slice(0, enHoy ? 4 : 6).map((c) => {
          const cancelo = /cancel/i.test(c.titulo);
          const Icono = cancelo ? XCircle : ArrowRightLeft;
          return (
            <li key={c.id} className="flex items-center gap-3 py-2" data-cambio-turno={cancelo ? 'cancelado' : 'movido'}>
              <Icono className={cn('size-4 shrink-0', cancelo ? 'text-rojo' : 'text-ambar')} strokeWidth={1.9} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{c.titulo}</p>
                <p className="truncate text-2xs text-ink-soft">
                  {c.cuerpo ? `${c.cuerpo} · ` : ''}
                  {hace(c.cuando)}
                </p>
              </div>
              <Button
                size="sm"
                variant="outline"
                className="shrink-0 bg-sheet"
                onClick={() => {
                  marcarCambioVisto(c.id);
                  if (c.link) navegar(c.link);
                }}
              >
                Ver
              </Button>
            </li>
          );
        })}
        {(conNuevos ? items : []).slice(0, enHoy ? 4 : 6).map((x) => {
          const Icono = ICONO[x.tipo];
          return (
            <li key={x.id} className={cn('flex items-center gap-3 py-2', nuevos.has(x.id) && 'animar-entrada-arriba')} data-entrante={x.id} data-entro-ahora={nuevos.has(x.id) || undefined}>
              <Icono className="size-4 shrink-0 text-verde" strokeWidth={1.9} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">
                  {x.nombre} <span className="font-normal text-ink-soft">· {x.que}</span>
                </p>
                <p className="truncate text-2xs text-ink-soft">
                  <span className="first-letter:uppercase">{cuandoEs(x)}</span> · {queEntro(x).toLowerCase()} {hace(x.entro)}
                  {x.aviso_fallo ? (
                    // AU-54: la confirmación automática no salió: se ve y se puede avisar a mano
                    <span className="ms-1 inline-flex items-center gap-0.5 text-rojo" title={x.aviso_fallo} data-aviso-fallo>
                      · <MessageCircleOff className="size-3" /> no le pudimos confirmar por WhatsApp
                    </span>
                  ) : x.whatsapp ? (
                    <span className="ms-1 inline-flex items-center gap-0.5 text-verde">
                      · <MessageCircle className="size-3" /> ya le confirmamos por WhatsApp
                    </span>
                  ) : x.escribio ? (
                    <span className="ms-1 inline-flex items-center gap-0.5 text-ambar" data-falta-confirmar>
                      · <MessageCircle className="size-3" /> escribió por WhatsApp: falta confirmarle
                    </span>
                  ) : null}
                </p>
              </div>
              <Button
                size="sm"
                variant="outline"
                className="shrink-0 bg-sheet"
                onClick={() => {
                  toast.dismiss();
                  if (puedeMarcar) marcarVisto([x.id]);
                  navegar(linkDe(x));
                }}
              >
                Ver
              </Button>
            </li>
          );
        })}
      </ul>
      {conNuevos && items.length < total && <p className="text-2xs text-ink-soft">Y {total - items.length} más.</p>}
    </section>
  );
}
