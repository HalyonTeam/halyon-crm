/**
 * CV-170 · el tablero de pedidos: una columna por estado, como el embudo
 * (mismas columnas y tarjetas). Cada tarjeta trae el botón del paso que sigue
 * ("Confirmar", "Preparar", "Está listo", "Salió", "Entregado"); en la compu
 * también se arrastra. En el celular, las columnas son pastillas arriba.
 */
import { useMemo, useState } from 'react';
import { DndContext, DragOverlay, PointerSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { Vacio } from '@/components/halyon/piezas';
import { Clock, ShoppingBag, Store, Truck, UtensilsCrossed } from '@/components/iconos';
import { Button } from '@/components/ui/button';
import { atrasado, clienteDe, NOMBRE_ESTADO, resumenItems, siguiente, TERMINADO } from '@/crm/lib/pedidos';
import type { ApiPedido, EstadoPedido } from '@/lib/crm-api';
import { diaRelativo, diasDesdeHoy, hace, hora, monto } from '@/lib/formato';
import { useEsCompu } from '@/lib/pantalla';
import { cn } from '@/lib/utils';

function Contenido({ p }: { p: ApiPedido }) {
  const IconoEntrega = p.entrega === 'envio' ? Truck : p.entrega === 'mesa' ? UtensilsCrossed : Store;
  const tarde = atrasado(p);
  // CV-203: todas las tarjetas con el mismo alto (renglones fijos), para que entren muchas y se lean parejas
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <p className="flex items-baseline gap-2">
        <span className="shrink-0 text-2sm font-semibold text-ink-soft tabular-nums">#{p.numero}</span>
        <span className="min-w-0 flex-1 truncate text-sm font-semibold" title={clienteDe(p)}>{clienteDe(p)}</span>
        {/* Arriba a la derecha, lo que más importa: para cuándo está (o que se atrasó); si no tiene hora, cuándo entró */}
        {p.para_cuando ? (
          <span className={cn('inline-flex shrink-0 items-center gap-1 text-2xs tabular-nums', tarde ? 'font-semibold text-rojo' : 'text-ink-soft')} title={tarde ? 'Atrasado: era para esa hora' : 'Para esa hora'}>
            <Clock className="size-3.5" />
            {diasDesdeHoy(p.para_cuando) === 0 ? hora(p.para_cuando) : `${diaRelativo(p.para_cuando)} ${hora(p.para_cuando)}`}
          </span>
        ) : (
          <span className="shrink-0 text-2xs text-ink-faint tabular-nums">{hace(p.created_at)}</span>
        )}
      </p>
      <p className="line-clamp-2 min-h-[2lh] text-2sm text-ink-soft">{resumenItems(p.items)}</p>
      <p className="flex items-center gap-2.5 overflow-hidden text-2xs whitespace-nowrap text-ink-soft">
        <span className="text-sm font-semibold text-ink tabular-nums">{monto(p.total, p.moneda)}</span>
        {/* Solo el ícono (con su nombre al pasar el mouse): así entra la hora en las columnas angostas */}
        <span className="inline-flex shrink-0 items-center" title={p.entrega === 'envio' ? 'Envío' : p.entrega === 'mesa' ? 'Mesa' : 'Retira'}>
          <IconoEntrega className="size-4" />
          <span className="sr-only">{p.entrega === 'envio' ? 'Envío' : p.entrega === 'mesa' ? 'Mesa' : 'Retira'}</span>
        </span>
        {tarde && <span className="font-semibold text-rojo">Atrasado</span>}
        {p.pagado ? <span className="font-medium text-verde">Pagó</span> : null}
      </p>
      {p.estado === 'nuevo' && p.revisar_motivo && (
        <p className="truncate text-2xs text-ambar" title={p.revisar_motivo}>
          {p.revisar_motivo}
        </p>
      )}
    </div>
  );
}

function Tarjeta({ p, onAbrir, onMover, arrastrable, soloLectura }: { p: ApiPedido; onAbrir: () => void; onMover: (e: EstadoPedido) => void; arrastrable: boolean; soloLectura: boolean }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: p.id, disabled: !arrastrable });
  const sig = siguiente(p);
  return (
    <article
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      data-pedido={p.numero}
      // Como las tarjetas del embudo: apoyada (con relieve) y flotante al pasar el mouse; entra con un movimiento suave
      // CV-195: la manito avisa que se arrastra (como en el Embudo); al agarrarla, el puño
      className={cn('animar-entrada flex flex-col gap-2 rounded-xl border border-borde-suave bg-panel px-3 py-2.5 shadow-apoyado transition-[border-color,opacity,box-shadow] hover:border-borde-fuerte hover:shadow-flotante', arrastrable && 'cursor-grab active:cursor-grabbing', isDragging && 'opacity-40', p.estado === 'nuevo' && 'border-ambar-punto/60')}
    >
      <button type="button" onClick={onAbrir} className="cursor-[inherit] text-left focus-visible:outline-none" aria-label={`Abrir el pedido #${p.numero} de ${clienteDe(p)}`}>
        <Contenido p={p} />
      </button>
      {sig && !soloLectura && (
        <div onPointerDown={(e) => e.stopPropagation()}>
          <Button size="sm" variant={p.estado === 'nuevo' ? 'primary' : 'outline'} className="w-full" onClick={() => onMover(sig.estado)} data-avanzar={sig.estado}>
            {sig.accion}
          </Button>
        </div>
      )}
    </article>
  );
}

function Columna({ estado, nombre, cantidad, total, children, vacio }: { estado: EstadoPedido; nombre: string; cantidad: number; total: string | null; children: React.ReactNode; vacio: boolean }) {
  const { setNodeRef, isOver } = useDroppable({ id: estado });
  return (
    <section ref={setNodeRef} aria-label={nombre} data-columna-pedidos={estado} className="flex min-w-[212px] flex-1 basis-0 flex-col rounded-xl border border-borde-suave bg-caja p-2.5">
      <header className="px-1.5 pt-1 pb-3">
        <h2 className="flex items-baseline gap-2 font-titulo text-base font-bold">
          <span className="truncate">{nombre}</span>
          <span className="rounded-full bg-panel px-2 py-px font-sans text-2xs font-semibold text-tinta-2 tabular-nums shadow-apoyado">{cantidad}</span>
        </h2>
        <p className="text-2sm text-ink-soft tabular-nums">{total ?? ' '}</p>
      </header>
      <div className={cn('flex min-h-28 flex-1 flex-col gap-2 rounded-lg transition-colors', isOver && 'bg-acento-suave/60')}>
        {children}
        {vacio && <p className="px-1.5 py-6 text-center text-2sm text-ink-faint">Sin pedidos</p>}
      </div>
    </section>
  );
}

export function TableroPedidos({
  pedidos,
  columnas,
  soloLectura,
  onAbrir,
  onMover,
}: {
  pedidos: ApiPedido[];
  columnas: EstadoPedido[];
  soloLectura: boolean;
  onAbrir: (p: ApiPedido) => void;
  onMover: (p: ApiPedido, estado: EstadoPedido) => void;
}) {
  const esCompu = useEsCompu();
  const [arrastrando, setArrastrando] = useState<ApiPedido | null>(null);
  const [columnaMovil, setColumnaMovil] = useState<EstadoPedido | null>(null);
  const sensores = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 8 } }));

  const porEstado = useMemo(() => {
    const m = new Map<EstadoPedido, ApiPedido[]>();
    // Lo más viejo arriba (lo que hay que despachar primero); los entregados, al revés
    const orden = [...pedidos].sort((a, b) => (a.para_cuando ?? a.created_at).localeCompare(b.para_cuando ?? b.created_at));
    for (const p of orden) m.set(p.estado, [...(m.get(p.estado) ?? []), p]);
    m.set('entregado', (m.get('entregado') ?? []).reverse().slice(0, 30));
    return m;
  }, [pedidos]);

  function alSoltar(ev: DragEndEvent) {
    setArrastrando(null);
    const p = pedidos.find((x) => x.id === ev.active.id);
    const destino = ev.over?.id ? (String(ev.over.id) as EstadoPedido) : null;
    if (p && destino && destino !== p.estado) {
      if (destino === 'en_camino' && p.entrega !== 'envio') return;
      onMover(p, destino);
    }
  }

  const abiertos = pedidos.filter((p) => !TERMINADO(p.estado)).length;
  if (!pedidos.length) return null;
  const sumaDe = (xs: ApiPedido[]) => (xs.length ? monto(xs.reduce((s, p) => s + p.total, 0), xs[0]!.moneda) : null);
  const tarjeta = (p: ApiPedido) => <Tarjeta key={p.id} p={p} soloLectura={soloLectura} onAbrir={() => onAbrir(p)} onMover={(e) => onMover(p, e)} arrastrable={esCompu && !soloLectura} />;

  if (!esCompu) {
    const primeraConAlgo = columnas.find((c) => (porEstado.get(c)?.length ?? 0) > 0) ?? columnas[0]!;
    const actual = columnaMovil && columnas.includes(columnaMovil) ? columnaMovil : primeraConAlgo;
    const lista = porEstado.get(actual) ?? [];
    return (
      <div className="flex flex-col gap-3" data-tablero-pedidos>
        <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" role="tablist" aria-label="Estados">
          {columnas.map((c) => (
            <button key={c} type="button" role="tab" aria-selected={actual === c} onClick={() => setColumnaMovil(c)} className={cn('inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-2sm font-medium whitespace-nowrap transition-colors', actual === c ? 'pastilla-elegida' : 'bg-paper-2 text-ink-soft hover:text-ink')}>
              {NOMBRE_ESTADO[c]}
              <span className="font-normal tabular-nums opacity-70">{porEstado.get(c)?.length ?? 0}</span>
            </button>
          ))}
        </div>
        <div className="flex flex-col gap-3">
          {lista.map(tarjeta)}
          {!lista.length && <Vacio compacto icon={ShoppingBag} titulo={abiertos ? 'No hay pedidos en este estado' : 'No hay pedidos en curso'} />}
        </div>
      </div>
    );
  }

  return (
    <DndContext sensors={sensores} onDragStart={(ev) => setArrastrando(pedidos.find((p) => p.id === ev.active.id) ?? null)} onDragCancel={() => setArrastrando(null)} onDragEnd={alSoltar}>
      <div className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-2 lg:-mx-6 lg:px-6" data-tablero-pedidos>
        {columnas.map((c) => {
          const xs = porEstado.get(c) ?? [];
          return (
            <Columna key={c} estado={c} nombre={NOMBRE_ESTADO[c]} cantidad={xs.length} total={c === 'entregado' ? null : sumaDe(xs)} vacio={!xs.length}>
              {xs.map(tarjeta)}
            </Columna>
          );
        })}
      </div>
      <DragOverlay dropAnimation={null}>
        {arrastrando && (
          <div className="w-[248px] rotate-2 rounded-xl border border-line-strong bg-sheet px-3.5 py-3 shadow-pop">
            <Contenido p={arrastrando} />
          </div>
        )}
      </DragOverlay>
    </DndContext>
  );
}
