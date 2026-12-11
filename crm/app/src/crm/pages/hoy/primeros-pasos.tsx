/**
 * "Primeros pasos" de una empresa nueva: lo que le falta configurar, en
 * orden, con un toque para ir a cada cosa. Se puede ocultar (queda guardado
 * en este navegador).
 *
 * CV-155 (11/10, Maxi): en Hoy va como tarjeta chica al lado de "Tu agenda"
 * (TarjetaPasos). PrimerosPasos (la de arriba) queda para el Hoy de siempre.
 *
 * Con `compacto` (la empresa ya tiene movimiento, EXP-01) ocupa una sola
 * línea con el paso que sigue, y se despliega para ver todos. Si el que sigue
 * es conectar WhatsApp, se ve en ámbar: sin eso no entran charlas.
 */
import { useEffect, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  TriangleAlert,
  X,
} from '@/components/iconos';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { useWorkspace } from '@/crm/hooks/use-workspace';
import type { DatosHoy } from '@/lib/crm-api';
import { cn } from '@/lib/utils';
import { Panel } from '@/components/halyon/piezas';

const clave = (ws: string) => `halyon-pasos-ocultos:${ws}`;

function leerOculto(ws: string) {
  try {
    return localStorage.getItem(clave(ws)) === '1';
  } catch {
    return false;
  }
}

function guardarOculto(ws: string) {
  try {
    localStorage.setItem(clave(ws), '1');
  } catch {
    /* sin localStorage: se oculta hasta recargar */
  }
}

/** Anillo de avance con "3/6" adentro. */
function Anillo({ hechos, total }: { hechos: number; total: number }) {
  const r = 15;
  const largo = 2 * Math.PI * r;
  return (
    <span
      className="relative flex size-10 shrink-0 items-center justify-center"
      aria-hidden="true"
    >
      <svg viewBox="0 0 36 36" className="absolute inset-0 -rotate-90">
        <circle
          cx="18"
          cy="18"
          r={r}
          fill="none"
          strokeWidth="3.5"
          className="stroke-paper-3"
        />
        <circle
          cx="18"
          cy="18"
          r={r}
          fill="none"
          strokeWidth="3.5"
          strokeLinecap="round"
          className="stroke-verde transition-[stroke-dashoffset] duration-(--dur-media) ease-out"
          strokeDasharray={largo}
          strokeDashoffset={largo * (1 - hechos / total)}
        />
      </svg>
      <span className="text-2xs font-semibold tabular-nums">
        {hechos}/{total}
      </span>
    </span>
  );
}

export function PrimerosPasos({
  datos,
  workspaceId,
  compacto = false,
}: {
  datos: NonNullable<DatosHoy['primeros_pasos']>;
  workspaceId: string;
  compacto?: boolean;
}) {
  const [oculto, setOculto] = useState(() => leerOculto(workspaceId));
  const [abierto, setAbierto] = useState(false);
  if (oculto) return null;
  const pct = Math.round((datos.hechos / datos.total) * 100);
  const sigue = datos.pasos.find((p) => !p.hecho);
  const sinWhatsApp = sigue?.id === 'whatsapp';
  const ocultar = (
    <button
      type="button"
      onClick={() => {
        guardarOculto(workspaceId);
        setOculto(true);
      }}
      className="flex size-9 shrink-0 items-center justify-center rounded-md text-ink-soft hover:bg-paper-2 hover:text-ink lg:size-8"
      aria-label="Ocultar primeros pasos"
      title="Ocultar"
    >
      <X className="size-4" />
    </button>
  );

  if (compacto && !abierto) {
    return (
      <Panel
        className={cn(
          'flex items-center gap-3 px-3 py-2.5 sm:px-4',
          sinWhatsApp && 'border-ambar/40 bg-ambar-bg',
        )}
      >
        <Anillo hechos={datos.hechos} total={datos.total} />
        <div className="min-w-0 flex-1">
          <p className="text-2xs text-ink-soft">
            {sinWhatsApp ? (
              <span className="inline-flex items-center gap-1 font-medium text-ambar">
                <TriangleAlert className="size-3.5" /> Sin WhatsApp no entran
                charlas
              </span>
            ) : (
              <>
                Primeros pasos<span className="hidden sm:inline"> · el que sigue</span>
              </>
            )}
          </p>
          {sigue && (
            <Link
              to={sigue.link}
              className="flex items-center gap-1 text-sm font-medium hover:underline"
            >
              {/* Tanda 2: en el celular entra en dos renglones (antes se cortaba) */}
              <span className="line-clamp-2 sm:truncate">{sigue.titulo}</span>
              <ChevronRight className="size-4 shrink-0 text-ink-faint" />
            </Link>
          )}
        </div>
        <button
          type="button"
          onClick={() => setAbierto(true)}
          className="flex h-9 shrink-0 items-center gap-1 rounded-md px-2.5 text-2sm font-medium text-ink-soft hover:bg-paper-2 hover:text-ink lg:h-8"
          aria-expanded={false}
        >
          <span className="hidden sm:inline">Ver todos</span>
          <ChevronDown className="size-4" />
          <span className="sr-only sm:hidden">
            Ver todos los primeros pasos
          </span>
        </button>
        {ocultar}
      </Panel>
    );
  }

  return (
    <Panel className="overflow-hidden">
      <div className="flex items-start gap-3 px-5 pt-4 pb-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-semibold">Primeros pasos</h2>
          <p className="text-2sm text-ink-soft">
            {datos.hechos} de {datos.total} listos. Con esto el CRM trabaja para
            vos.
          </p>
        </div>
        {compacto && (
          <button
            type="button"
            onClick={() => setAbierto(false)}
            className="flex size-9 shrink-0 items-center justify-center rounded-md text-ink-soft hover:bg-paper-2 hover:text-ink lg:size-8"
            aria-label="Achicar primeros pasos"
            aria-expanded
            title="Achicar"
          >
            <ChevronDown className="size-4 rotate-180" />
          </button>
        )}
        {ocultar}
      </div>
      <div className="mx-5 mb-2 h-1.5 overflow-hidden rounded-full bg-paper-3">
        <div
          className="barra-avance h-full w-full rounded-full bg-verde"
          style={{ transform: `translateX(-${100 - pct}%)` }}
        />
      </div>
      <ListaPasos pasos={datos.pasos} />
    </Panel>
  );
}

/** La lista de pasos, con lo hecho tachado y un toque para ir a lo que falta. */
function ListaPasos({ pasos, onIr }: { pasos: NonNullable<DatosHoy['primeros_pasos']>['pasos']; onIr?: () => void }) {
  return (
    <ol className="divide-y divide-line-soft">
      {pasos.map((p) => (
        <li key={p.id}>
          <Link
            to={p.link}
            onClick={onIr}
            className={cn(
              'flex items-center gap-3 px-5 py-3 transition-colors hover:bg-paper-2/60',
              p.hecho && 'text-ink-soft',
            )}
          >
            <span
              className={cn(
                'flex size-6 shrink-0 items-center justify-center rounded-full border',
                p.hecho
                  ? 'border-verde bg-verde text-white'
                  : 'border-line-strong',
              )}
              aria-hidden="true"
            >
              {p.hecho && <Check className="size-3.5" />}
            </span>
            <span className="min-w-0 flex-1">
              <span
                className={cn(
                  'block text-sm font-medium',
                  p.hecho && 'line-through decoration-ink-faint',
                )}
              >
                {p.titulo}
              </span>
              {!p.hecho && (
                <span className="block text-2xs text-ink-soft">
                  {p.ayuda}
                </span>
              )}
            </span>
            {!p.hecho && (
              <ChevronRight className="size-4 shrink-0 text-ink-faint" />
            )}
            <span className="sr-only">{p.hecho ? 'Hecho' : 'Pendiente'}</span>
          </Link>
        </li>
      ))}
    </ol>
  );
}

/**
 * CV-155 (Maxi, 11/10): la tarjeta chica de Hoy, en la columna de "Tu agenda"
 * (o donde cada rubro tiene sus tarjetas del costado). El anillo con el paso
 * que sigue, su ayuda y "Empezar"; "Ver todos" despliega la lista entera y la
 * cruz la cierra (igual que la de arriba, queda guardado en este navegador).
 * Si ya está todo hecho o no hay pasos (vendedores, empresas viejas), no se ve.
 */
export function TarjetaPasos({ datos, className }: { datos: DatosHoy['primeros_pasos'] | undefined; className?: string }) {
  const { workspace } = useWorkspace();
  const ws = workspace?.id ?? '';
  const [oculto, setOculto] = useState(() => leerOculto(ws));
  const [todos, setTodos] = useState(false);
  useEffect(() => setOculto(leerOculto(ws)), [ws]);
  if (!datos || !ws || oculto || datos.hechos >= datos.total) return null;
  const sigue = datos.pasos.find((p) => !p.hecho);
  if (!sigue) return null;
  const sinWhatsApp = sigue.id === 'whatsapp';
  return (
    <section aria-label="Primeros pasos" data-pasos-hoy className={cn('rounded-2xl border border-borde-suave bg-panel shadow-apoyado', sinWhatsApp && 'border-ambar/40', className)}>
      <div className="flex items-center gap-3 px-4 pt-3.5">
        <Anillo hechos={datos.hechos} total={datos.total} />
        <div className="min-w-0 flex-1">
          <p className="text-2sm font-semibold">Primeros pasos</p>
          <p className="text-2xs text-ink-soft">
            {datos.hechos} de {datos.total} listos
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            guardarOculto(ws);
            setOculto(true);
          }}
          className="flex size-8 shrink-0 items-center justify-center rounded-full text-ink-soft hover:bg-paper-2 hover:text-ink"
          aria-label="Cerrar primeros pasos"
          title="Cerrar"
        >
          <X className="size-4" />
        </button>
      </div>
      {todos ? (
        <div className="mt-2 border-t border-line-soft">
          <ListaPasos pasos={datos.pasos} />
        </div>
      ) : (
        <div className="px-4 pt-3">
          <p className={cn('text-sm font-medium', sinWhatsApp && 'text-ambar')}>{sigue.titulo}</p>
          <p className="mt-0.5 text-2xs text-ink-soft">{sigue.ayuda}</p>
        </div>
      )}
      <div className="flex items-center justify-between gap-2 px-3 py-3">
        <Button size="sm" variant="ghost" onClick={() => setTodos((v) => !v)} aria-expanded={todos}>
          {todos ? 'Ver menos' : 'Ver todos'}
          <ChevronDown className={cn('size-4 transition-transform', todos && 'rotate-180')} />
        </Button>
        {!todos && (
          <Button size="sm" variant="secondary" asChild>
            <Link to={sigue.link}>Empezar</Link>
          </Button>
        )}
      </div>
    </section>
  );
}
