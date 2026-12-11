/**
 * CV-170 · etapa 4: la pantalla de la cocina (/crm/cocina), para una tablet,
 * una tele o la compu.
 *
 * CV-221 (Maxi, 12/10 noche, eligió la opción A): comandas en fila, como en
 * las cocinas de verdad. Con muchos pedidos tiene que seguir siendo fácil:
 * - Tickets chicos, uno al lado del otro por orden de llegada (en una tablet
 *   entran 6 a 8 sin bajar). Arriba de cada uno, una franja de color según lo
 *   que lleva esperando: verde hasta 10 min, amarillo hasta 20, rojo después
 *   (o si se pasó la hora para la que era).
 * - Un botón por ticket: "Empezar" y después "Listo". Lo listo sale de la fila
 *   y queda en el Historial (las últimas 3 horas), por si hay que volver atrás.
 * - "Todo junto" (lo que hay que preparar sumando todos los pedidos) es un
 *   panel que se abre a un costado, no fijo arriba.
 * - Pantalla completa y un sonido cuando entra un pedido nuevo.
 * Pide solo lo de la cocina (pedidosApi.list({ cocina: true })), no la lista entera.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { ArrowLeft, Bell, BellOff, Check, History, Layers, Maximize, Minimize, Store, Truck, UtensilsCrossed } from '@/components/iconos';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { clienteDe } from '@/crm/lib/pedidos';
import { pedidosApi, type ApiPedido, type EstadoPedido } from '@/lib/crm-api';
import { diaRelativo, diasDesdeHoy, hora } from '@/lib/formato';
import { tituloDePagina } from '@/lib/marca';
import { useEsCompu } from '@/lib/pantalla';
import { useAlCambiar } from '@/lib/tiempo-real';
import { prenderSonido, sonar, sonidoPrendido } from '@/lib/sonidos';
import { cn } from '@/lib/utils';
import { contarAviso } from './aviso';

const minutos = (desde: string, ahora: number) => Math.max(0, Math.round((ahora - new Date(desde).getTime()) / 60_000));
const tiempo = (min: number) => (min < 1 ? 'recién' : min >= 60 ? `${Math.floor(min / 60)} h ${min % 60} min` : `${min} min`);

/** El color de la franja: verde, amarillo o rojo según lo que lleva (o si se pasó la hora para la que era). */
function tonoDe(p: ApiPedido, ahora: number): 'verde' | 'ambar' | 'rojo' {
  // Con hora: según lo que falta para esa hora (rojo si se pasó, amarillo en los últimos 15 min)
  if (p.para_cuando) {
    const falta = (new Date(p.para_cuando).getTime() - ahora) / 60_000;
    return falta < 0 ? 'rojo' : falta <= 15 ? 'ambar' : 'verde';
  }
  const espera = minutos(p.confirmado_at ?? p.created_at, ahora);
  return espera >= 20 ? 'rojo' : espera >= 10 ? 'ambar' : 'verde';
}
const FRANJA = { verde: 'bg-verde-punto', ambar: 'bg-ambar-punto', rojo: 'bg-rojo-punto' } as const;

function Ticket({ p, ahora, onMover }: { p: ApiPedido; ahora: number; onMover: (p: ApiPedido) => void }) {
  const espera = minutos(p.confirmado_at ?? p.created_at, ahora);
  const tono = tonoDe(p, ahora);
  const preparando = p.estado === 'preparando';
  const Icono = p.entrega === 'envio' ? Truck : p.entrega === 'mesa' ? UtensilsCrossed : Store;
  return (
    <article className={cn('animar-entrada flex flex-col overflow-hidden rounded-xl border bg-panel shadow-apoyado', preparando ? 'border-ink/25' : 'border-borde-suave')} data-comanda={p.numero} data-tono={tono}>
      <div className={cn('h-2 shrink-0', FRANJA[tono])} aria-hidden="true" />
      <div className="flex flex-1 flex-col gap-2 p-3">
        <header className="flex items-baseline justify-between gap-2">
          <span className="text-xl font-bold tabular-nums">#{p.numero}</span>
          <span className={cn('text-sm font-semibold tabular-nums', tono === 'rojo' ? 'text-rojo' : tono === 'ambar' ? 'text-ambar' : 'text-ink-soft')} title="Lo que lleva esperando">
            {tiempo(espera)}
          </span>
        </header>
        <p className="flex min-w-0 items-center gap-1.5 text-2sm text-ink-soft">
          <Icono className="size-4 shrink-0" />
          <span className="truncate">
            {p.entrega === 'mesa' ? (p.mesa?.name ?? 'Mesa') : p.entrega === 'envio' ? 'Envío' : 'Retira'} · {clienteDe(p)}
          </span>
        </p>
        {p.para_cuando && (
          <p className={cn('text-2sm font-semibold tabular-nums', tono === 'rojo' ? 'text-rojo' : 'text-ink')}>
            Para {diasDesdeHoy(p.para_cuando) === 0 ? 'las' : `${diaRelativo(p.para_cuando)},`} {hora(p.para_cuando)}
          </p>
        )}
        <ul className="flex flex-col gap-1 border-t border-line-soft pt-2">
          {p.items.map((i, k) => (
            <li key={k} className="text-base leading-snug">
              <span className="font-bold tabular-nums">{Number(i.cantidad).toLocaleString('es-AR')}×</span> {i.nombre}
              {(i.opciones?.length ?? 0) > 0 && <span className="block text-2sm text-ink-soft">{i.opciones!.map((o) => o.opcion).join(', ')}</span>}
              {i.nota && <span className="block text-2sm font-semibold text-ambar">{i.nota}</span>}
            </li>
          ))}
        </ul>
        {p.notas && <p className="rounded-md bg-ambar-bg px-2 py-1.5 text-2sm text-ambar">{p.notas}</p>}
        <Button size="lg" variant={preparando ? 'primary' : 'outline'} className="mt-auto h-11 w-full text-base" onClick={() => onMover(p)} data-cocina-avanzar>
          {preparando ? (
            <>
              <Check className="size-5" /> Listo
            </>
          ) : (
            'Empezar'
          )}
        </Button>
      </div>
    </article>
  );
}

export function CocinaPage() {
  const esCompu = useEsCompu();
  const [pedidos, setPedidos] = useState<ApiPedido[] | null>(null);
  const [ahora, setAhora] = useState(Date.now());
  const [conSonido, setConSonido] = useState(() => sonidoPrendido('comanda'));
  const [completa, setCompleta] = useState(false);
  const [panel, setPanel] = useState<'todo' | 'historial' | null>(null);
  const vistos = useRef<Set<string> | null>(null);
  const conSonidoRef = useRef(conSonido);
  conSonidoRef.current = conSonido;

  const cargar = useCallback(() => {
    pedidosApi
      .list({ cocina: true })
      .then((r) => {
        // Un pedido nuevo para empezar: suena (no la primera vez que se abre la pantalla)
        const nuevos = r.pedidos.filter((p) => p.estado === 'confirmado' && vistos.current && !vistos.current.has(p.id));
        if (nuevos.length && conSonidoRef.current) sonar('comanda');
        vistos.current = new Set(r.pedidos.map((p) => p.id));
        setPedidos(r.pedidos);
      })
      .catch((e) => toast.error((e as Error).message));
  }, []);

  useEffect(() => {
    document.title = tituloDePagina('Cocina');
    cargar();
    // El tiempo de cada ticket corre cada 30 s y, de respaldo, se vuelve a pedir (el aviso al instante es lo principal)
    const t = window.setInterval(() => {
      setAhora(Date.now());
      cargar();
    }, 30_000);
    const fs = () => setCompleta(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', fs);
    return () => {
      window.clearInterval(t);
      document.removeEventListener('fullscreenchange', fs);
    };
  }, [cargar]);
  useAlCambiar(['pedidos'], cargar);

  async function cambiar(p: ApiPedido, destino: EstadoPedido) {
    setPedidos((xs) => (xs ?? []).map((x) => (x.id === p.id ? { ...x, estado: destino, estado_cambiado_at: new Date().toISOString() } : x)));
    try {
      const r = await pedidosApi.estado(p.id, destino);
      if (destino === 'listo') contarAviso(`#${p.numero} listo`, r.aviso);
      cargar();
    } catch (e) {
      toast.error((e as Error).message);
      cargar();
    }
  }
  const avanzar = (p: ApiPedido) => cambiar(p, p.estado === 'preparando' ? 'listo' : 'preparando');

  function pantallaCompleta() {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen?.().catch(() => toast.error('El navegador no dejó usar la pantalla completa.'));
  }
  function alternarSonido() {
    const v = !conSonido;
    setConSonido(v);
    prenderSonido('comanda', v);
    if (v) sonar('comanda', { aunqueEsteApagado: true });
  }

  // La fila: lo que falta, por orden de llegada (lo que se está preparando, primero)
  const fila = useMemo(
    () =>
      (pedidos ?? [])
        .filter((p) => p.estado === 'confirmado' || p.estado === 'preparando')
        .sort((a, b) => (a.estado === b.estado ? (a.confirmado_at ?? a.created_at).localeCompare(b.confirmado_at ?? b.created_at) : a.estado === 'preparando' ? -1 : 1)),
    [pedidos],
  );
  const listos = useMemo(() => (pedidos ?? []).filter((p) => p.estado === 'listo').sort((a, b) => (b.estado_cambiado_at ?? '').localeCompare(a.estado_cambiado_at ?? '')), [pedidos]);
  const preparando = fila.filter((p) => p.estado === 'preparando').length;
  // Todo junto: cada producto (con sus opciones) sumado entre lo que falta preparar
  const todoJunto = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of fila)
      for (const i of p.items) {
        const k = `${i.nombre}${i.opciones?.length ? ` (${i.opciones.map((o) => o.opcion).join(', ')})` : ''}`;
        m.set(k, (m.get(k) ?? 0) + Number(i.cantidad));
      }
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [fila]);

  return (
    <div className="flex w-full flex-col gap-4 px-4 pt-4 pb-10 sm:px-6 lg:px-8 lg:pt-6" data-cocina>
      <h1 className="sr-only">Cocina</h1>
      {/* Arriba: cuántos hay y los botones (con texto, para que se entiendan) */}
      <div className="flex flex-wrap items-center gap-2">
        <p className="me-auto text-base font-semibold tabular-nums" data-cocina-resumen>
          {fila.length - preparando} por empezar <span className="text-ink-faint">·</span> {preparando} preparando
        </p>
        <Button variant="outline" onClick={() => setPanel('todo')} disabled={!todoJunto.length} data-cocina-todo-junto>
          <Layers className="size-4" /> Todo junto
        </Button>
        <Button variant="outline" onClick={() => setPanel('historial')} data-cocina-historial>
          <History className="size-4" /> Historial{listos.length ? ` (${listos.length})` : ''}
        </Button>
        <Button variant="outline" size={esCompu ? 'md' : 'icon'} onClick={alternarSonido} aria-label={conSonido ? 'Apagar el sonido' : 'Prender el sonido'} title={conSonido ? 'Suena cuando entra un pedido para preparar' : 'No suena cuando entra un pedido'} data-cocina-sonido>
          {conSonido ? <Bell className="size-4" /> : <BellOff className="size-4" />}
          {esCompu && (conSonido ? 'Sonido prendido' : 'Sonido apagado')}
        </Button>
        {esCompu && (
          <Button variant="outline" onClick={pantallaCompleta} title="Para dejarla en una tele o una tablet">
            {completa ? <Minimize className="size-4" /> : <Maximize className="size-4" />} {completa ? 'Salir de pantalla completa' : 'Pantalla completa'}
          </Button>
        )}
      </div>

      {/* Qué quiere decir cada color, una vez y chiquito */}
      <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-2xs text-ink-soft" aria-hidden="true">
        <span className="inline-flex items-center gap-1.5"><span className="h-2 w-5 rounded-full bg-verde-punto" /> hasta 10 min</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2 w-5 rounded-full bg-ambar-punto" /> hasta 20 min</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2 w-5 rounded-full bg-rojo-punto" /> más (con hora: se pasó)</span>
      </p>

      {pedidos === null ? null : fila.length ? (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(210px,1fr))] items-stretch gap-3" data-cocina-fila>
          {fila.map((p) => (
            <Ticket key={p.id} p={p} ahora={ahora} onMover={avanzar} />
          ))}
        </div>
      ) : (
        <p className="rounded-xl border border-dashed border-borde-suave py-14 text-center text-base text-ink-soft">No hay nada para preparar. Cuando entre un pedido, aparece acá{conSonido ? ' y suena' : ''}.</p>
      )}

      <Sheet open={!!panel} onOpenChange={(v) => !v && setPanel(null)}>
        <SheetContent side="right" className="w-full gap-0 overflow-y-auto p-0 sm:max-w-[400px]">
          <header className="border-b border-line-soft px-5 py-4 pe-12">
            <SheetTitle>{panel === 'historial' ? 'Historial' : 'Todo junto'}</SheetTitle>
            <SheetDescription className="text-2sm">{panel === 'historial' ? 'Lo que se marcó listo en las últimas 3 horas.' : 'Lo que hay que preparar, sumando todos los pedidos de la fila.'}</SheetDescription>
          </header>
          {panel === 'todo' ? (
            <ul className="flex flex-col divide-y divide-line-soft px-5" data-cocina-panel-todo>
              {todoJunto.map(([nombre, n]) => (
                <li key={nombre} className="flex items-baseline gap-3 py-3 text-lg">
                  <span className="w-10 shrink-0 text-right font-bold tabular-nums">{n.toLocaleString('es-AR')}×</span> {nombre}
                </li>
              ))}
            </ul>
          ) : listos.length ? (
            <ul className="flex flex-col divide-y divide-line-soft px-5" data-cocina-panel-historial>
              {listos.map((p) => (
                <li key={p.id} className="flex items-center gap-3 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-base font-semibold tabular-nums">
                      #{p.numero} <span className="font-normal text-ink-soft">· {clienteDe(p)}</span>
                    </p>
                    <p className="truncate text-2sm text-ink-soft">{p.items.map((i) => `${Number(i.cantidad)}× ${i.nombre}`).join(', ')}</p>
                    {p.estado_cambiado_at && <p className="text-2xs text-ink-faint tabular-nums">Listo a las {hora(p.estado_cambiado_at)}</p>}
                  </div>
                  <Button variant="outline" size="sm" onClick={() => void cambiar(p, 'preparando')} aria-label={`Volver el #${p.numero} a preparando`}>
                    <ArrowLeft className="size-4" /> Volver
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-5 py-10 text-center text-2sm text-ink-soft">Todavía no hay nada listo.</p>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}
