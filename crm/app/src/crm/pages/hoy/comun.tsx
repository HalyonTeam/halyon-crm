/**
 * Piezas comunes del Hoy rediseñado (04/10, maquetas de Maxi): el encabezado
 * ("Buen día, Carla" · Hoy · la fecha), la caja de Pipo con su carita y una
 * acción, y el título de un bloque con su "Ver todos ›".
 */
import { ChevronRight, EllipsisVertical } from '@/components/iconos';
import { Link } from 'react-router-dom';
import { ClimaDeHoy } from './clima';
import { Segmentado } from '@/components/halyon/pestanas';
import { PIPO, PipoPose, type PosePipo } from '@/components/halyon/pipo';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { setAsistenteAbierto } from '@/crm/lib/asistente-store';
import { diaLargo } from '@/lib/formato';
import { cn } from '@/lib/utils';
import { saludoDeLaHora } from './saludo';

/** "Lunes 5 de octubre", como en las maquetas (con mayúscula y sin coma). */
export function fechaDeHoy(d: Date = new Date()): string {
  const t = diaLargo(d).replace(',', '');
  return t.charAt(0).toUpperCase() + t.slice(1);
}

export function EncabezadoHoy({
  nombre,
  todo,
  onTodo,
  conAlcance,
  accion,
  className,
}: {
  nombre: string;
  todo: boolean;
  onTodo: (v: boolean) => void;
  /** "Lo mío / Todo el equipo": solo si hay equipo (A15) */
  conAlcance: boolean;
  /** El botón principal del rubro (+ Turno, + Clase, + Reserva) */
  accion?: React.ReactNode;
  className?: string;
}) {
  return (
    <header className={cn('flex flex-col gap-4 pb-2 lg:pb-0', className)}>
      <h1 className="sr-only">Hoy</h1>
      <div className="flex items-center gap-3 sm:gap-5">
        <div className="flex min-w-12 shrink-0 flex-col items-center border-r border-line pe-3 sm:min-w-20 sm:pe-5" aria-hidden="true">
          <span className="text-[2.75rem] leading-none font-semibold tracking-[-0.03em] text-violeta tabular-nums sm:text-[3.25rem]">{new Date().getDate()}</span>
          <span className="mt-1.5 text-2xs text-ink-soft">{new Date().toLocaleDateString('es-AR', { month: 'short' })}</span>
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-2xs text-ink-soft sm:text-2sm">{fechaDeHoy()}</p>
          <p className="mt-1 font-titulo text-[1.5rem] leading-tight font-bold tracking-[-0.02em] sm:text-[2rem]">{saludoDeLaHora()}{nombre ? `, ${nombre}` : ''}</p>
        </div>
        <div className="shrink-0"><ClimaDeHoy /></div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {conAlcance && <Segmentado etiqueta="Qué mostrar" opciones={[{ id: 'mio', nombre: 'Lo mío' }, { id: 'equipo', nombre: 'Todo el equipo' }]} actual={todo ? 'equipo' : 'mio'} onCambio={(v) => onTodo(v === 'equipo')} className="[&>button]:px-2.5 sm:[&>button]:px-3.5" />}
          {accion}
        </div>
      </div>
    </header>
  );
}

/** El título de un bloque ("Próximos turnos") con su link a la derecha ("Ver todos ›"). */
export function TituloBloque({ titulo, detalle, link, textoLink = 'Ver todos', grande = false, className }: { titulo: React.ReactNode; detalle?: React.ReactNode; link?: string; textoLink?: string; grande?: boolean; className?: string }) {
  return (
    <div className={cn('flex items-start justify-between gap-3', className)}>
      <div className="min-w-0">
        <h2 className={cn('font-titulo font-bold tracking-[-0.01em]', grande ? 'text-titulo' : 'text-lg')}>{titulo}</h2>
        {detalle && <p className="mt-0.5 text-sm text-ink-soft">{detalle}</p>}
      </div>
      {link && (
        <Link to={link} className="mt-1 inline-flex shrink-0 items-center gap-1 text-2sm text-ink-soft transition-colors hover:text-ink">
          {textoLink} <ChevronRight className="size-4" aria-hidden="true" />
        </Link>
      )}
    </div>
  );
}

/** La caja de Pipo: Pipo en una pose (señalando el botón, por defecto), una pregunta, una línea y una sola acción. */
export function CajaPipo({
  titulo,
  texto,
  accion = `Preguntale a ${PIPO}`,
  principal = false,
  botonAlLado = false,
  pose = 'senala',
  className,
}: {
  titulo: string;
  texto: string;
  accion?: string;
  principal?: boolean;
  /** El botón a la derecha (maqueta de turnos en el celular) en vez de debajo */
  botonAlLado?: boolean;
  /** Maxi (11/10): una pose distinta de la carita, para que no se repita el mismo Pipo */
  pose?: PosePipo;
  className?: string;
}) {
  const boton = (
    <Button size="sm" variant={principal ? 'primary' : 'pipo'} className={cn(!botonAlLado && 'mt-2', 'shrink-0')} onClick={() => setAsistenteAbierto(true)}>
      {accion}
    </Button>
  );
  return (
    <section className={cn('flex items-center gap-4 rounded-2xl border border-borde-suave bg-panel shadow-apoyado p-4 sm:p-5', className)} aria-label={PIPO}>
      <PipoPose pose={pose} className="size-16 sm:size-[72px]" />
      <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
        <p className="text-sm font-semibold text-balance">{titulo}</p>
        <p className="text-2sm text-ink-soft">{texto}</p>
        {!botonAlLado && boton}
      </div>
      {botonAlLado && boton}
    </section>
  );
}

type Opcion = { texto: string; to: string } | { texto: string; accion: () => void };
export type OpcionMas = Opcion | null | false;

/** El ⋮ de cada fila abre un menú de opciones (04/10, Maxi: antes llevaba directo a una pantalla). */
export function Mas({ etiqueta, opciones }: { etiqueta: string; opciones: OpcionMas[] }) {
  const lista = opciones.filter((o): o is Opcion => !!o);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={etiqueta} className="shrink-0 text-ink-soft">
          <EllipsisVertical className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        {lista.map((o) =>
          'to' in o ? (
            <DropdownMenuItem key={o.texto} asChild>
              <Link to={o.to}>{o.texto}</Link>
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem key={o.texto} onSelect={o.accion}>
              {o.texto}
            </DropdownMenuItem>
          ),
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
