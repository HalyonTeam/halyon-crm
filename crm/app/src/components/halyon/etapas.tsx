/**
 * CV-88 (06/10): piezas para configurar etapas (embudo y proyectos).
 *
 * - `CaminoEtapas`: el camino a la vista, como se recorre (puntos en una línea),
 *   y al final cómo termina (ganada o descartada). Cambia en vivo.
 * - `ListaEtapas`: la lista que se reordena arrastrando (o con el teclado). Cada
 *   fila se abre para editar el detalle; una abierta por vez.
 * - `TextoEnLinea`: un texto que se edita en el lugar (sin cajas hasta que se toca).
 * - `useGuardadoDiferido`: guarda solo, un rato después del último cambio.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
  type Modifier,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { ChevronDown, GripVertical } from '@/components/iconos';
import { cn } from '@/lib/utils';

/* ── El camino ─────────────────────────────────────────────── */

export interface PasoCamino {
  id: string;
  nombre: string;
}

/** Puntos en una línea con el nombre debajo; el final se abre en dos (ganada / descartada) o en uno (terminado). */
export function CaminoEtapas({
  pasos,
  finales,
  activo,
  onElegir,
  etiqueta,
}: {
  pasos: PasoCamino[];
  finales: { id: string; nombre: string; tono: 'verde' | 'rojo' | 'violeta' | 'neutro' }[];
  /** la etapa abierta en la lista (se marca en el camino) */
  activo?: string | null;
  onElegir?: (id: string) => void;
  etiqueta: string;
}) {
  return (
    // En el celular no se muestra: no entra entero y la lista de abajo ya cuenta el orden
    <nav aria-label={etiqueta} className="hidden sm:block">
      <ol className="flex items-start">
        {pasos.map((p, i) => (
          <li key={p.id} className="group/paso relative flex min-w-[5.5rem] flex-1 flex-col items-center gap-2">
            {/* La línea que une con el siguiente */}
            <span aria-hidden className="absolute top-[11px] left-1/2 h-px w-full bg-line" />
            <button
              type="button"
              onClick={() => onElegir?.(p.id)}
              className={cn(
                'relative z-10 flex size-6 items-center justify-center rounded-full border text-2xs font-semibold tabular-nums transition-[background-color,border-color,color,transform] duration-(--dur-rapida) ease-(--ease-salida) active:scale-[0.94]',
                activo === p.id ? 'border-primario bg-primario text-primario-texto' : 'border-line bg-sheet text-ink-soft hover:border-ink-faint hover:text-ink',
              )}
              aria-label={`Etapa ${i + 1}: ${p.nombre}`}
              aria-current={activo === p.id ? 'step' : undefined}
            >
              {i + 1}
            </button>
            <span
              className={cn(
                'max-w-[7rem] px-1 text-center text-2sm leading-tight text-balance transition-colors duration-(--dur-rapida)',
                activo === p.id ? 'font-medium text-ink' : 'text-ink-soft',
              )}
            >
              {p.nombre.trim() || 'Sin nombre'}
            </span>
          </li>
        ))}
        {/* El final: un nodo en la misma línea, con un punto por salida, y los nombres debajo */}
        <li className="relative flex min-w-[5.5rem] flex-1 flex-col items-center gap-2">
          <span className="relative z-10 flex h-6 items-center gap-1 rounded-full border border-line bg-sheet px-2">
            {finales.map((f) => (
              <span
                key={f.id}
                aria-hidden
                className={cn(
                  'size-2 rounded-full',
                  f.tono === 'verde' ? 'bg-verde' : f.tono === 'rojo' ? 'bg-rojo-punto' : f.tono === 'neutro' ? 'bg-ink-faint' : 'bg-acento',
                )}
              />
            ))}
          </span>
          <span className="flex flex-col items-center gap-0.5 px-1 text-center text-2sm leading-tight text-ink-soft">
            {finales.map((f) => (
              <span key={f.id} className="whitespace-nowrap">{f.nombre.trim() || 'Sin nombre'}</span>
            ))}
          </span>
        </li>
      </ol>
    </nav>
  );
}

/* ── Texto que se edita en el lugar ─────────────────────────── */

export function TextoEnLinea({
  valor,
  onCambio,
  etiqueta,
  placeholder,
  disabled,
  grande,
  maxLength = 60,
  className,
  ...resto
}: {
  valor: string;
  onCambio: (v: string) => void;
  etiqueta: string;
  placeholder?: string;
  disabled?: boolean;
  /** el nombre de la etapa: más presencia que el detalle */
  grande?: boolean;
  maxLength?: number;
  className?: string;
} & Record<`data-${string}`, string>) {
  return (
    <input
      {...resto}
      value={valor}
      onChange={(e) => onCambio(e.target.value)}
      aria-label={etiqueta}
      placeholder={placeholder}
      disabled={disabled}
      maxLength={maxLength}
      className={cn(
        // Sin caja hasta que se toca: se lee como texto, se edita como campo
        'w-full min-w-0 rounded-md border border-transparent bg-transparent px-2 text-ink outline-none placeholder:text-ink-faint',
        'transition-[border-color,background-color,box-shadow] duration-(--dur-rapida) ease-(--ease-salida)',
        'hover:border-line-soft focus:border-ring focus:bg-sheet focus:ring-[3px] focus:ring-ring/25 disabled:hover:border-transparent',
        grande ? 'h-9 text-[0.9375rem] font-medium lg:h-8' : 'h-8 text-2sm lg:h-7',
        className,
      )}
    />
  );
}

/* ── La lista que se ordena arrastrando ─────────────────────── */

/** Solo de arriba a abajo (sin sumar @dnd-kit/modifiers por una línea). */
const soloVertical: Modifier = ({ transform }) => ({ ...transform, x: 0 });

export function ListaEtapas<T extends { id: string }>({
  items,
  onOrdenar,
  abierta,
  onAbrir,
  fila,
  detalle,
  pie,
  editable,
  etiqueta,
}: {
  items: T[];
  onOrdenar: (items: T[]) => void;
  abierta: string | null;
  onAbrir: (id: string | null) => void;
  /** lo que se ve siempre (nombre y resumen) */
  fila: (item: T, i: number) => ReactNode;
  /** lo que aparece al abrirla */
  detalle: (item: T, i: number) => ReactNode;
  /** debajo de la última (Agregar etapa) */
  pie?: ReactNode;
  editable: boolean;
  etiqueta: string;
}) {
  const sensores = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  function alSoltar(e: DragEndEvent) {
    const { active, over } = e;
    if (!over || active.id === over.id) return;
    const de = items.findIndex((x) => x.id === active.id);
    const a = items.findIndex((x) => x.id === over.id);
    if (de < 0 || a < 0) return;
    onOrdenar(arrayMove(items, de, a));
  }
  return (
    <div className="overflow-hidden rounded-xl border border-line-soft bg-sheet">
      <DndContext
        sensors={sensores}
        collisionDetection={closestCenter}
        modifiers={[soloVertical]}
        onDragEnd={alSoltar}
        accessibility={{
          screenReaderInstructions: { draggable: 'Para mover una etapa: espacio para tomarla, flechas para moverla y espacio para soltarla.' },
        }}
      >
        <SortableContext items={items.map((x) => x.id)} strategy={verticalListSortingStrategy}>
          <ol aria-label={etiqueta} className="divide-y divide-line-soft">
            {items.map((item, i) => (
              <FilaEtapa
                key={item.id}
                id={item.id}
                numero={i + 1}
                abierta={abierta === item.id}
                onAbrir={() => onAbrir(abierta === item.id ? null : item.id)}
                editable={editable}
                detalle={detalle(item, i)}
              >
                {fila(item, i)}
              </FilaEtapa>
            ))}
          </ol>
        </SortableContext>
      </DndContext>
      {pie && <div className="border-t border-line-soft">{pie}</div>}
    </div>
  );
}

function FilaEtapa({
  id,
  numero,
  abierta,
  onAbrir,
  editable,
  detalle,
  children,
}: {
  id: string;
  numero: number;
  abierta: boolean;
  onAbrir: () => void;
  editable: boolean;
  detalle: ReactNode;
  children: ReactNode;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id, disabled: !editable });
  return (
    <li
      ref={setNodeRef}
      data-etapa={id}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn(
        'group/fila relative bg-sheet',
        isDragging && 'z-10 shadow-pop',
        abierta && 'bg-paper/60',
      )}
    >
      <div className="flex items-center gap-1 py-2 pr-2 pl-1 sm:gap-2 sm:pr-3">
        {editable ? (
          <button
            type="button"
            ref={setActivatorNodeRef}
            {...attributes}
            {...listeners}
            aria-label={`Mover la etapa ${numero}`}
            className="flex size-8 shrink-0 cursor-grab touch-none items-center justify-center rounded-md text-ink-faint transition-[opacity,color] duration-(--dur-rapida) hover:text-ink active:cursor-grabbing sm:opacity-0 sm:group-hover/fila:opacity-100 sm:focus-visible:opacity-100"
          >
            <GripVertical className="size-4" />
          </button>
        ) : (
          <span className="w-2" />
        )}
        <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-paper-2 text-2xs font-semibold text-ink-soft tabular-nums">
          {numero}
        </span>
        <div className="min-w-0 flex-1">{children}</div>
        <button
          type="button"
          onClick={onAbrir}
          aria-expanded={abierta}
          aria-label={abierta ? 'Cerrar el detalle' : 'Ver el detalle'}
          className="flex size-8 shrink-0 items-center justify-center rounded-md text-ink-soft transition-colors hover:bg-paper-2 hover:text-ink"
        >
          <ChevronDown className={cn('size-4 transition-transform duration-(--dur-media) ease-(--ease-salida)', abierta && 'rotate-180')} />
        </button>
      </div>
      {/* El detalle se despliega (alto con grid, sin medir) */}
      <div
        className={cn(
          'grid transition-[grid-template-rows,opacity] duration-(--dur-media) ease-(--ease-salida) motion-reduce:transition-none',
          abierta ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0',
        )}
      >
        <div className="min-h-0 overflow-hidden" inert={!abierta || undefined}>
          <div className="pt-1 pr-4 pb-4 pl-[3.25rem] sm:pr-5 sm:pl-[4.75rem]">{detalle}</div>
        </div>
      </div>
    </li>
  );
}

/* ── Guardar solo ───────────────────────────────────────────── */

/**
 * Llama a `guardar` un rato después del último cambio (o ya, con `ahora`).
 * Mientras escribe no guarda en cada letra.
 */
export function useGuardadoDiferido(guardar: () => void, espera = 700) {
  const ref = useRef(guardar);
  ref.current = guardar;
  const reloj = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [pendiente, setPendiente] = useState(false);
  useEffect(() => () => {
    if (reloj.current) clearTimeout(reloj.current);
  }, []);
  function programar() {
    setPendiente(true);
    if (reloj.current) clearTimeout(reloj.current);
    reloj.current = setTimeout(() => {
      setPendiente(false);
      ref.current();
    }, espera);
  }
  function ahora() {
    if (reloj.current) clearTimeout(reloj.current);
    setPendiente(false);
    ref.current();
  }
  return { programar, ahora, pendiente };
}

/** Un dato con su título arriba, para el detalle de una etapa. */
export function CampoDetalle({ titulo, ayuda, children }: { titulo: string; ayuda?: string; children: ReactNode }) {
  return (
    <label className="flex min-w-0 flex-col gap-1.5">
      <span className="text-2xs font-medium text-ink-soft">{titulo}</span>
      {children}
      {ayuda && <span className="text-2xs text-ink-faint">{ayuda}</span>}
    </label>
  );
}
