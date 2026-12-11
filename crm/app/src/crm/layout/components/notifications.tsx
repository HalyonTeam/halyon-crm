import { useEffect, useState } from 'react';
import { useAlertas } from '@/crm/lib/alertas-store';
import {
  limpiarAvisos,
  marcarAvisosLeidos,
  refrescarAvisos,
  useAvisos,
  verAvisos,
} from '@/crm/lib/avisos-store';
import { toast } from 'sonner';
import { useSinLeerPorCanal } from '@/crm/lib/unread-store';
import {
  Bell,
  CalendarCheck,
  CalendarClock,
  CheckSquare,
  Hand,
  Mail,
  MessagesSquare,
  Plug,
  Settings,
  X,
} from '@/components/iconos';
import { Link } from 'react-router-dom';
import { agruparAvisos, type AvisoAgrupado } from '@/crm/lib/agrupar-avisos';
import { hace, plural } from '@/lib/formato';
import { cn } from '@/lib/utils';
import { useEsCompu } from '@/lib/pantalla';
import { Button } from '@/components/ui/button';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';

type Tono = 'rojo' | 'ambar' | 'neutro';

function Fila({
  to,
  icon: Icon,
  tono,
  titulo,
  detalle,
  cuando,
  nuevo,
  veces = 1,
  onClick,
}: {
  onClick?: () => void;
  to: string;
  icon: typeof Bell;
  tono: Tono;
  titulo: string;
  detalle?: string | null;
  cuando?: string;
  nuevo?: boolean;
  /** A8: cuántas veces llegó el mismo aviso ("×4"). */
  veces?: number;
}) {
  const color = {
    rojo: 'text-rojo',
    ambar: 'text-ambar',
    neutro: 'text-ink-soft',
  }[tono];
  return (
    <Link
      to={to}
      onClick={onClick}
      className="flex items-start gap-3 rounded-md px-3 py-2.5 transition-colors hover:bg-paper-2"
    >
      <Icon className={cn('mt-0.5 size-4 shrink-0', color)} />
      <span className="min-w-0 flex-1">
        <span
          className={cn(
            'block text-2sm',
            nuevo ? 'font-semibold' : 'font-medium',
          )}
        >
          {titulo}
          {veces > 1 && (
            <span
              className="ml-1.5 text-2xs font-medium text-ink-soft tabular-nums"
              aria-label={`${veces} veces`}
            >
              ×{veces}
            </span>
          )}
        </span>
        {detalle && (
          <span className="block truncate text-2xs text-ink-soft">
            {detalle}
          </span>
        )}
      </span>
      {cuando && (
        <span className="shrink-0 pt-0.5 text-2xs text-ink-soft">{cuando}</span>
      )}
    </Link>
  );
}

const ICONO: Record<string, { icon: typeof Bell; tono: Tono }> = {
  derivada: { icon: Hand, tono: 'ambar' },
  reunion: { icon: CalendarCheck, tono: 'neutro' },
  whatsapp: { icon: Plug, tono: 'neutro' },
};

function FilaAviso({ a }: { a: AvisoAgrupado }) {
  const i = ICONO[a.tipo] ?? { icon: Bell, tono: 'neutro' as Tono };
  return (
    <Fila
      onClick={() => marcarAvisosLeidos()}
      to={a.link || '/crm/hoy'}
      icon={i.icon}
      tono={i.tono}
      titulo={a.titulo}
      detalle={a.cuerpo}
      cuando={hace(a.created_at)}
      nuevo={!a.leida_at}
      veces={a.veces}
    />
  );
}

/** Campana: avisos del equipo, charlas sin leer y tareas que vencen. */
export function Notifications({ className }: { className?: string }) {
  // A4: el mismo número de chats que el menú; el correo, aparte
  const { chats: sinLeer, correo } = useSinLeerPorCanal();
  const { vencidas, paraHoy } = useAlertas();
  const { avisos, sinLeer: avisosNuevos } = useAvisos();
  // CV-141 (referencia HeyBrisa): pestañas Todas / Sin leer
  const [pestana, setPestana] = useState<'todas' | 'sin-leer'>('todas');
  const esCompu = useEsCompu();
  const pendientes = sinLeer + correo + vencidas.length + paraHoy.length;
  const punto = avisosNuevos > 0 || sinLeer > 0 || correo > 0 || vencidas.length > 0;
  const soloNuevos = pestana === 'sin-leer';
  const agrupados = agruparAvisos(avisos).filter((a) => !soloNuevos || !a.leida_at);
  const verHoy = paraHoy.length > 0 && !soloNuevos;
  const hayFilas = sinLeer > 0 || correo > 0 || vencidas.length > 0 || verHoy || agrupados.length > 0;

  // CV-181: se cierra con la X, con la rueda de configuración y al tocar cualquier aviso
  const [abierta, setAbierta] = useState(false);
  const cambiar = (v: boolean) => {
    setAbierta(v);
    if (!v) marcarAvisosLeidos();
  };

  return (
    <Popover open={abierta} onOpenChange={cambiar}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className={cn('relative', className)}
          aria-label={
            punto ? `Avisos: ${avisosNuevos + pendientes} sin ver` : 'Avisos'
          }
        >
          <Bell className="size-[18px]" />
          {punto && (
            <span className="absolute top-1.5 right-1.5 size-2 rounded-full bg-rojo-punto ring-2 ring-background" />
          )}
        </Button>
      </PopoverTrigger>
      {/* 12/10 (Maxi, celular): con margen contra los bordes (se salía por la izquierda) y más bajo */}
      <PopoverContent
        align="end"
        collisionPadding={12}
        sideOffset={8}
        className="w-[min(360px,calc(100vw-24px))] overflow-hidden rounded-2xl p-0"
        onClickCapture={(e) => {
          if ((e.target as HTMLElement).closest('a[href]')) cambiar(false);
        }}
      >
        <AlMostrar />
        <div className="flex items-center justify-between gap-2 px-4 pt-3.5">
          <span className="text-base font-semibold">Avisos</span>
          <div className="flex items-center gap-0.5">
            <Link
              to="/crm/ajustes?seccion=notificaciones"
              aria-label="Configurar los avisos"
              title="Configurar los avisos"
              className="flex size-8 items-center justify-center rounded-full text-ink-soft transition-colors hover:bg-paper-2 hover:text-ink"
              data-configurar-avisos
            >
              <Settings className="size-4" />
            </Link>
            <button
              type="button"
              onClick={() => cambiar(false)}
              aria-label="Cerrar los avisos"
              title="Cerrar"
              className="flex size-8 items-center justify-center rounded-full text-ink-soft transition-colors hover:bg-paper-2 hover:text-ink"
              data-cerrar-avisos
            >
              <X className="size-4" />
            </button>
          </div>
        </div>
        <div className="flex items-center justify-between gap-2 border-b border-line-soft px-4 pt-2 pb-3">
          <div className="inline-flex h-8 items-center gap-0.5 rounded-full bg-caja-2 p-0.5" role="tablist" aria-label="Qué avisos ver">
            {(
              [
                ['todas', 'Todas'],
                ['sin-leer', 'Sin leer'],
              ] as const
            ).map(([id, nombre]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={pestana === id}
                onClick={() => setPestana(id)}
                className={cn(
                  'inline-flex h-7 items-center rounded-full px-3 text-2sm font-medium transition-[color,background-color,box-shadow] duration-150',
                  pestana === id ? 'segmento-elegido' : 'text-ink-soft hover:text-ink',
                )}
              >
                {nombre}
              </button>
            ))}
          </div>
          {/* CV-34: saca los que ya viste, para que no se acumulen */}
          {avisos.some((a) => a.leida_at) && (
            <button
              type="button"
              onClick={() => limpiarAvisos().catch(() => toast.error('No se pudo limpiar. Probá de nuevo.'))}
              className="rounded-full px-2 py-1 text-2xs font-medium text-ink-soft hover:bg-paper-2 hover:text-ink"
              data-limpiar-avisos
            >
              Limpiar los vistos
            </button>
          )}
        </div>
        {!hayFilas ? (
          <div className="flex flex-col items-center gap-2 px-6 py-8 text-center" data-avisos-vacio>
            <span className="flex size-11 items-center justify-center rounded-full bg-paper-2 text-ink-soft">
              <Bell className="size-5" />
            </span>
            <p className="text-sm font-semibold">{soloNuevos ? 'Leíste todo' : 'Sin avisos todavía'}</p>
            <p className="max-w-[260px] text-2sm text-ink-soft">
              Acá te avisamos cuando te escriba un cliente, venza una tarea o el agente necesite ayuda.
            </p>
          </div>
        ) : (
          <div className="flex max-h-[min(65vh,560px)] flex-col overflow-y-auto overscroll-contain p-1.5 max-lg:max-h-[48dvh]">
            {sinLeer > 0 && (
              <Fila
                to="/crm/chats?filtro=sin-leer"
                icon={MessagesSquare}
                tono="ambar"
                titulo={plural(sinLeer, 'chat sin leer', 'chats sin leer')}
                detalle="Abrir Chats"
                nuevo
              />
            )}
            {correo > 0 && (
              <Fila to="/crm/correo?carpeta=sin-leer" icon={Mail} tono="ambar" titulo={plural(correo, 'mail sin leer', 'mails sin leer')} detalle="Abrir Correo" nuevo />
            )}
            {vencidas.length > 0 && (
              <Fila
                to="/crm/tareas?filtro=vencidas"
                icon={CheckSquare}
                tono="rojo"
                titulo={plural(
                  vencidas.length,
                  'tarea vencida',
                  'tareas vencidas',
                )}
                detalle={
                  vencidas[0]!.title +
                  (vencidas.length > 1 ? ` y ${vencidas.length - 1} más` : '')
                }
                nuevo
              />
            )}
            {verHoy && (
              <Fila
                to="/crm/tareas?filtro=hoy"
                icon={CalendarClock}
                tono="ambar"
                titulo={plural(
                  paraHoy.length,
                  'tarea para hoy',
                  'tareas para hoy',
                )}
                detalle={paraHoy[0]!.title}
              />
            )}
            {agrupados.length > 0 && pendientes > 0 && (
              <div className="mx-3 my-1 border-t border-line-soft" />
            )}
            {agrupados.slice(0, esCompu ? 12 : 8).map((a) => (
              <FilaAviso key={a.id} a={a} />
            ))}
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}

/** Al abrir la campana se refrescan los avisos. */
function AlMostrar() {
  useEffect(() => {
    // CV-34: lo que se ve al abrir queda visto (aunque después se navegue sin cerrar)
    refrescarAvisos().then(verAvisos);
  }, []);
  return null;
}
