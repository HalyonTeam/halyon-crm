import { Check, ChevronRight, type LucideIcon } from '@/components/iconos';
import { Link } from 'react-router-dom';
import { cn } from '@/lib/utils';

/** Superficie blanca donde se trabaja (una por bloque). CV-110: radio 18, borde finito y apoyada con sombra suave. */
export function Panel({ children, className, as: As = 'section', ...resto }: { children: React.ReactNode; className?: string; as?: 'section' | 'div' | 'article' } & Omit<React.HTMLAttributes<HTMLElement>, 'className' | 'children'>) {
  return (
    <As {...resto} className={cn('rounded-xl border border-borde-suave bg-panel shadow-apoyado', className)}>
      {children}
    </As>
  );
}

/** Título de un bloque con acción opcional a la derecha. */
export function Seccion({
  titulo,
  cantidad,
  accion,
  children,
  className,
  caja,
}: {
  titulo: string;
  cantidad?: number;
  accion?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  /** CV-116: el contenido en una tarjeta que se estira hasta el alto de la fila (grillas parejas). "lista" con aire adentro; "tabla" pegada al borde. */
  caja?: 'lista' | 'tabla';
}) {
  return (
    <section className={cn('flex flex-col', className)}>
      <div className="flex min-h-9 items-center justify-between gap-2">
        <h2 className="font-titulo text-lg font-bold tracking-[-0.01em]">
          {titulo}
          {cantidad !== undefined && cantidad > 0 && <span className="ms-1.5 font-sans font-medium text-tinta-3 tabular-nums">{cantidad}</span>}
        </h2>
        {accion}
      </div>
      {caja ? (
        <Panel as="div" className={cn('mt-2 flex flex-1 flex-col', caja === 'lista' ? 'gap-2.5 p-4' : 'overflow-x-auto')}>
          {children}
        </Panel>
      ) : (
        children
      )}
    </section>
  );
}

/** Estado vacío que dice qué hacer. */
export function Vacio({
  icon: Icon,
  titulo,
  texto,
  accion,
  className,
  compacto = false,
}: {
  icon?: LucideIcon;
  titulo: string;
  texto?: string;
  accion?: React.ReactNode;
  className?: string;
  compacto?: boolean;
}) {
  return (
    <div className={cn('flex flex-col items-start gap-1.5', compacto ? 'py-3' : 'py-8', className)}>
      {/* CV-110: el ícono en una baldosa neutra, como en las referencias */}
      {Icon && (
        <span className="mb-1.5 flex size-11 items-center justify-center rounded-lg border border-borde bg-panel text-tinta-2 shadow-apoyado">
          <Icon className="size-5" />
        </span>
      )}
      <p className="font-titulo text-base font-bold">{titulo}</p>
      {texto && <p className="max-w-prose text-2sm text-ink-soft">{texto}</p>}
      {accion && <div className="mt-2">{accion}</div>}
    </div>
  );
}

/** Etiqueta chica de estado (etapa, canal, etc.). Sin mayúsculas. */
export function Chip({ children, className, tono = 'neutro' }: { children: React.ReactNode; className?: string; tono?: 'neutro' | 'verde' | 'ambar' | 'rojo' | 'violeta' | 'azul' }) {
  const tonos = {
    neutro: 'bg-gris-bg text-gris-estado',
    verde: 'bg-verde-bg text-verde',
    ambar: 'bg-ambar-bg text-ambar',
    rojo: 'bg-rojo-bg text-rojo',
    violeta: 'bg-violeta-bg text-violeta-estado',
    azul: 'bg-azul-bg text-azul',
  };
  return (
    <span className={cn('inline-flex h-6 items-center gap-1.5 rounded-full px-2.5 text-2xs font-semibold whitespace-nowrap', tonos[tono], className)}>
      {children}
    </span>
  );
}

/** Fila de dato: ícono, etiqueta y valor (con link opcional). */
export function Dato({ icon: Icon, etiqueta, children, href }: { icon: LucideIcon; etiqueta: string; children: React.ReactNode; href?: string | null }) {
  const valor = href ? (
    <a href={href} target="_blank" rel="noopener noreferrer" className="truncate underline decoration-line-strong underline-offset-2 hover:decoration-ink">
      {children}
    </a>
  ) : (
    <span className="truncate">{children}</span>
  );
  return (
    <div className="flex min-h-10 items-center gap-3 py-1.5">
      <Icon className="size-4 shrink-0 text-ink-faint" strokeWidth={1.8} aria-hidden="true" />
      <div className="flex min-w-0 flex-1 flex-col leading-tight">
        <span className="text-2xs text-ink-soft">{etiqueta}</span>
        <span className="flex min-w-0 text-sm">{valor}</span>
      </div>
    </div>
  );
}

/**
 * Título de página de la casa (04/10): "Buen día, Carla" chico arriba, el
 * título a 26 px y la fecha (o el resumen) debajo. Acciones a la derecha.
 */
export function Encabezado({
  antes,
  titulo,
  despues,
  acciones,
  className,
}: {
  antes?: React.ReactNode;
  titulo: React.ReactNode;
  despues?: React.ReactNode;
  acciones?: React.ReactNode;
  className?: string;
}) {
  return (
    <header className={cn('flex flex-wrap items-end justify-between gap-x-6 gap-y-3 border-b border-line pb-5', className)}>
      <div className="min-w-0">
        {antes && <p className="text-sm text-ink-soft sm:text-base">{antes}</p>}
        <h1 className="sr-only">{titulo}</h1>
        {despues && <p className="text-lg font-medium leading-snug tracking-[-0.02em] text-ink sm:text-xl">{despues}</p>}
      </div>
      {acciones && <div className="flex items-center gap-3">{acciones}</div>}
    </header>
  );
}

/** Tonos de las baldosas de ícono (CV-110): fondo pastel y el ícono en el color del estado. */
export const TONO_BALDOSA = {
  neutro: 'border border-borde bg-panel text-tinta-2',
  verde: 'bg-verde-bg text-verde',
  azul: 'bg-azul-bg text-azul',
  ambar: 'bg-ambar-bg text-ambar-icono',
  rojo: 'bg-rojo-bg text-rojo',
  violeta: 'bg-violeta-bg text-violeta-estado',
} as const;

/** Un ícono en una baldosa redondeada (Today's Schedule, Taskify). */
export function Baldosa({ icon: Icon, tono = 'neutro', tamano = 'md', redonda = false, className }: { icon: LucideIcon; tono?: keyof typeof TONO_BALDOSA; tamano?: 'sm' | 'md' | 'lg'; redonda?: boolean; className?: string }) {
  const medidas = { sm: 'size-7 rounded-[8px] [&_svg]:size-4', md: 'size-9 rounded-[11px] [&_svg]:size-[18px]', lg: 'size-11 rounded-lg [&_svg]:size-5' }[tamano];
  return (
    <span className={cn('flex shrink-0 items-center justify-center', medidas, redonda && 'rounded-full', TONO_BALDOSA[tono], className)} aria-hidden="true">
      <Icon />
    </span>
  );
}

/**
 * Un número de resumen. CV-110 (estilo nuevo, como las tarjetas de Taskify):
 * cada cifra en su tarjeta blanca apoyada, con una baldosa de ícono si la hay,
 * el número grande y qué es debajo.
 */
export function Cifra({ valor, etiqueta, etiquetaCorta, ayuda, icono, tono = 'neutro', plana = false, className }: { valor: React.ReactNode; etiqueta: React.ReactNode; /** Tanda 2: lo que dice cuando la tarjeta queda angosta (si no, la etiqueta en hasta dos renglones). */ etiquetaCorta?: React.ReactNode; ayuda?: React.ReactNode; icono?: LucideIcon; tono?: keyof typeof TONO_BALDOSA; /** Adentro de un panel: sin su propia tarjeta (nada de tarjeta en tarjeta). */ plana?: boolean; className?: string }) {
  // Tanda 2 (10/10): la tarjeta se acomoda a su ancho (container query), no al de la pantalla.
  // Angosta: la baldosa arriba, el número más chico y la etiqueta corta.
  return (
    <div className={cn('@container min-w-0', !plana && 'rounded-xl border border-borde-suave bg-panel shadow-apoyado', className)}>
      <div className={cn('flex min-w-0 flex-col items-start gap-2.5 @min-[13rem]:flex-row @min-[13rem]:items-center @min-[13rem]:gap-3 @min-[15rem]:gap-3.5', !plana && 'p-3.5 @min-[13rem]:p-4')}>
        {icono && <Baldosa icon={icono} tono={tono} tamano="lg" />}
        <div className="flex min-w-0 flex-col">
          <span className="text-xl font-semibold whitespace-nowrap tabular-nums @min-[15rem]:text-cifra">{valor}</span>
          <span className="flex min-w-0 items-center gap-1 text-2sm text-tinta-2">
            {etiquetaCorta ? (
              <>
                <span className="truncate @min-[16rem]:hidden">{etiquetaCorta}</span>
                <span className="hidden truncate @min-[16rem]:inline">{etiqueta}</span>
              </>
            ) : (
              <span className="line-clamp-2">{etiqueta}</span>
            )}
            {ayuda && <span className="shrink-0">{ayuda}</span>}
          </span>
        </div>
      </div>
    </div>
  );
}

/** Varias cifras: en tarjetas, de a dos en el celular y en fila pareja en la compu. */
export function Cifras({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn('grid grid-cols-2 gap-3 sm:grid-cols-[repeat(auto-fit,minmax(170px,1fr))]', className)}>{children}</div>;
}

/** "Cómo va" algo que vive: un punto de 8 px con el color y el texto en gris. */
export function Estado({ tono, children, className }: { tono: 'verde' | 'ambar' | 'rojo' | 'gris' | 'violeta'; children: React.ReactNode; className?: string }) {
  const punto = { verde: 'bg-verde-punto', ambar: 'bg-ambar-punto', rojo: 'bg-rojo-punto', gris: 'bg-gris-punto', violeta: 'bg-violeta-punto' }[tono];
  const texto = { verde: 'text-verde', ambar: 'text-ambar', rojo: 'text-rojo', gris: 'text-ink-soft', violeta: 'text-violeta' }[tono];
  return (
    <span className={cn('inline-flex items-center gap-1.5 text-2sm font-medium whitespace-nowrap', texto, className)}>
      <span className={cn('size-2 shrink-0 rounded-full', punto)} aria-hidden="true" />
      {children}
    </span>
  );
}

export type Aviso = {
  /** rojo: algo urgente o atrasado; ámbar: algo para hacer */
  tono: 'rojo' | 'ambar';
  texto: React.ReactNode;
  to?: string;
  onClick?: () => void;
};

/**
 * La tira de avisos única (04/10, Maxi): siempre la misma tira blanca, con un
 * punto rojo o ámbar por aviso y su flecha, separados por líneas. Si no hay
 * nada, una línea suave "Estás al día". Nada de franjas ámbar o verdes de
 * fondo. `extra` es un dato neutro al final (por ejemplo, el próximo turno).
 */
export function TiraDeAvisos({ titulo, ...props }: { titulo?: React.ReactNode } & React.ComponentProps<typeof Tira>) {
  // Tanda 2 (10/10): en el celular, cada bloque de Hoy lleva su título
  if (!titulo) return <Tira {...props} />;
  return (
    <section className="flex flex-col gap-3">
      <h2 className="font-titulo text-titulo font-bold lg:sr-only">{titulo}</h2>
      <Tira {...props} />
    </section>
  );
}

function Tira({ avisos, extra, alDia = 'Estás al día', className }: { avisos: Aviso[]; extra?: React.ReactNode; alDia?: React.ReactNode; className?: string }) {
  if (avisos.length === 0 && !extra) {
    return (
      <p className={cn('flex h-10 items-center gap-2 rounded-xl px-4 text-sm text-ink-soft ring-1 ring-line-soft ring-inset', className)}>
        <Check className="size-4 text-verde" aria-hidden="true" />
        {alDia}
      </p>
    );
  }
  const items = avisos.length + (extra ? 1 : 0);
  return (
    <nav
      aria-label="Avisos"
      className={cn(
        'grid overflow-hidden rounded-xl bg-panel shadow-apoyado ring-1 ring-borde-suave',
        // en el celular, dos avisos van en dos mitades; más, uno debajo del otro
        items === 2 ? 'grid-cols-2 divide-x divide-line-soft' : 'grid-cols-1 divide-y divide-line-soft',
        'sm:auto-cols-fr sm:grid-flow-col sm:grid-cols-none sm:divide-x sm:divide-y-0',
        className,
      )}
    >
      {avisos.map((a, i) => {
        const cuerpo = (
          <>
            <span className={cn('size-2.5 shrink-0 rounded-full', a.tono === 'rojo' ? 'bg-rojo-punto' : 'bg-ambar-punto')} aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate sm:flex-none">{a.texto}</span>
            <ChevronRight className="-ms-0.5 size-4 shrink-0 text-ink-soft transition-transform duration-150 group-hover:translate-x-0.5" aria-hidden="true" />
          </>
        );
        const clase = cn('group flex h-11 min-w-0 items-center gap-2.5 px-4 text-sm font-medium text-ink transition-colors hover:bg-caja sm:gap-3 sm:px-5', items === 2 && 'max-sm:gap-1.5 max-sm:px-3 max-sm:text-2sm max-sm:[&_svg]:size-3.5 max-sm:[&>span:first-child]:size-2');
        return a.to ? (
          <Link key={i} to={a.to} className={clase}>
            {cuerpo}
          </Link>
        ) : (
          <button key={i} type="button" onClick={a.onClick} className={cn(clase, 'text-left')}>
            {cuerpo}
          </button>
        );
      })}
      {extra && <div className="flex h-11 min-w-0 items-center gap-2.5 px-4 text-sm text-ink-soft sm:px-5">{extra}</div>}
    </nav>
  );
}
