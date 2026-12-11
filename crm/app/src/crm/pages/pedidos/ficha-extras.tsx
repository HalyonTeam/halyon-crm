/**
 * Ficha del pedido (Maxi, 12/10): confirmar
 * para cuándo está con botones rápidos (le llega el aviso al cliente) y el
 * historial de todo lo que pasó, con quién lo hizo y cuándo.
 */
import { useEffect, useState } from 'react';
import { Check, Clock, X } from '@/components/iconos';
import { Button } from '@/components/ui/button';
import { ElegirHora } from '@/components/halyon/fecha';
import { NOMBRE_ESTADO, NOMBRE_PAGO, TERMINADO } from '@/crm/lib/pedidos';
import { pedidosApi, type ApiPedido, type EstadoPedido, type EventoPedido } from '@/lib/crm-api';
import { cuando, hora } from '@/lib/formato';
import { cn } from '@/lib/utils';
import { contarAviso } from './aviso';

const RAPIDOS = [
  { min: 20, nombre: 'En 20 min' },
  { min: 30, nombre: 'En 30 min' },
  { min: 45, nombre: 'En 45 min' },
  { min: 60, nombre: 'En 1 h' },
];

/** La hora de hoy elegida ("21:30") como fecha; si ya pasó, la de mañana. */
export function horaElegida(hhmm: string, ahora = new Date()): Date | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm);
  if (!m) return null;
  const f = new Date(ahora);
  f.setHours(Number(m[1]), Number(m[2]), 0, 0);
  if (f.getTime() < ahora.getTime() - 5 * 60_000) f.setDate(f.getDate() + 1);
  return f;
}

/** Redondea a los 5 minutos de arriba (las 21:07 pasan a 21:10). */
export function enMinutos(min: number, ahora = new Date()): Date {
  const f = new Date(ahora.getTime() + min * 60_000);
  f.setSeconds(0, 0);
  f.setMinutes(Math.ceil(f.getMinutes() / 5) * 5);
  return f;
}

/** "¿Para cuándo?": botones rápidos y otra hora. Al elegir, se guarda y le avisa al cliente. */
export function HorarioDelPedido({ p, soloLectura, onCambio }: { p: ApiPedido; soloLectura: boolean; onCambio: (p: ApiPedido) => void }) {
  const [otra, setOtra] = useState(false);
  const [valor, setValor] = useState('');
  const [guardando, setGuardando] = useState(false);
  const verbo = p.entrega === 'envio' ? 'Llega' : p.entrega === 'mesa' ? 'Sale' : 'Listo';
  const avisado = p.avisos?.horario?.para === p.para_cuando ? p.avisos?.horario : null;

  async function elegir(f: Date | null) {
    if (!f) return;
    setGuardando(true);
    try {
      const r = await pedidosApi.horario(p.id, f.toISOString());
      onCambio(r.pedido);
      setOtra(false);
      contarAviso(`${verbo} ${cuando(f.toISOString())}`, r.aviso);
    } catch (e) {
      contarAviso((e as Error).message, null);
    } finally {
      setGuardando(false);
    }
  }

  if (TERMINADO(p.estado) || soloLectura) {
    return p.para_cuando ? (
      <p className="flex items-center gap-2 text-sm">
        <Clock className="size-4 text-ink-soft" /> Para {cuando(p.para_cuando)}
      </p>
    ) : null;
  }
  return (
    <div className="flex flex-col gap-2" data-horario-pedido>
      <p className="flex items-center gap-2 text-sm">
        <Clock className="size-4 text-ink-soft" />
        {p.para_cuando ? (
          <>
            <span className="font-medium">
              {verbo} {cuando(p.para_cuando)}
            </span>
            {avisado && <span className="text-2sm text-ink-soft">· {avisado.enviado ? 'le avisamos' : 'no le llegó el aviso'}</span>}
          </>
        ) : (
          <span className="text-ink-soft">¿Para cuándo está? Elegilo y le avisamos al cliente.</span>
        )}
      </p>
      <div className="flex flex-wrap gap-1.5">
        {RAPIDOS.map((r) => (
          <Button key={r.min} variant="outline" size="sm" disabled={guardando} onClick={() => elegir(enMinutos(r.min))} data-horario-rapido={r.min}>
            {r.nombre}
          </Button>
        ))}
        {otra ? (
          <form
            className="flex items-center gap-1.5"
            onSubmit={(e) => {
              e.preventDefault();
              void elegir(horaElegida(valor));
            }}
          >
            <ElegirHora value={valor} onChange={setValor} paso={15} desde="00:00" hasta="23:45" className="h-8 w-28 lg:h-7" aria-label="Hora" />
            <Button type="submit" size="sm" disabled={guardando || !horaElegida(valor)}>
              Listo
            </Button>
          </form>
        ) : (
          <Button variant="ghost" size="sm" disabled={guardando} onClick={() => setOtra(true)}>
            Otra hora
          </Button>
        )}
      </div>
    </div>
  );
}

type Paso = { at: string; texto: string; quien?: string | null; tono: 'ok' | 'mal' | 'neutro' };

const NOMBRE_AVISO: Record<string, string> = {
  confirmado: 'Confirmado',
  preparando: 'En preparación',
  listo_retiro: 'Listo para retirar',
  listo_envio: 'Listo para salir',
  en_camino: 'En camino',
  entregado: 'Entregado',
  cancelado: 'Cancelado',
};

/** Arma los pasos: cómo entró, los cambios de estado y de horario, y los avisos al cliente. */
export function pasosDelPedido(p: ApiPedido, eventos: EventoPedido[]): Paso[] {
  const quienTomo = p.tomado_por === 'agente' ? 'lo tomó el agente' : p.tomado_por === 'web' ? 'lo hizo desde la web' : p.tomado_por === 'pipo' ? 'lo cargó Pipo' : null;
  const pasos: Paso[] = [{ at: p.created_at, texto: `Entró el pedido${quienTomo ? ` · ${quienTomo}` : ''}`, quien: eventos.find((e) => e.tipo === 'pedido')?.autor_nombre, tono: 'neutro' }];
  for (const e of eventos) {
    if (e.tipo === 'pedido_estado' && e.detalle.a) {
      const a = e.detalle.a as EstadoPedido;
      pasos.push({ at: e.created_at, texto: `${NOMBRE_ESTADO[a] ?? a}${e.detalle.cobrado ? ` · cobrado con ${NOMBRE_PAGO[e.detalle.cobrado].toLowerCase()}` : ''}`, quien: e.autor_nombre, tono: a === 'cancelado' ? 'mal' : 'neutro' });
    } else if (e.tipo === 'pedido_horario' && e.detalle.a) {
      pasos.push({ at: e.created_at, texto: `Horario: ${cuando(e.detalle.a)}`, quien: e.autor_nombre, tono: 'neutro' });
    }
  }
  // Los avisos al cliente (el último de cada tipo, con si llegó)
  for (const [k, a] of Object.entries(p.avisos ?? {})) {
    if (!a?.at) continue;
    const que = k === 'horario' ? 'del horario' : k === 'comprobante' ? 'Comprobante' : `de “${NOMBRE_AVISO[k] ?? k}”`;
    const texto = k === 'comprobante' ? `Comprobante: ${a.enviado ? 'le llegó por WhatsApp' : 'no salió'}` : `Aviso ${que}: ${a.enviado ? 'le llegó por WhatsApp' : 'no salió'}`;
    pasos.push({ at: a.at, texto, tono: a.enviado ? 'ok' : 'mal' });
  }
  return pasos.sort((x, y) => new Date(x.at).getTime() - new Date(y.at).getTime());
}

/** El historial del pedido, de arriba (lo primero) hacia abajo (lo último). */
export function HistorialDelPedido({ p }: { p: ApiPedido }) {
  const [eventos, setEventos] = useState<EventoPedido[]>([]);
  useEffect(() => {
    let vivo = true;
    pedidosApi
      .historial(p.id)
      .then((e) => vivo && setEventos(e))
      .catch(() => vivo && setEventos([]));
    return () => {
      vivo = false;
    };
    // Se vuelve a leer cuando el pedido cambia (estado, horario, avisos)
  }, [p.id, p.updated_at]);
  const pasos = pasosDelPedido(p, eventos);
  return (
    <ol className="flex flex-col" data-historial-pedido>
      {pasos.map((x, i) => (
        <li key={`${x.at}-${i}`} className="relative flex gap-3 pb-3 last:pb-0">
          {i < pasos.length - 1 && <span className="absolute top-4 bottom-0 left-[5px] w-px bg-line" aria-hidden="true" />}
          <span className={cn('mt-1.5 flex size-[11px] shrink-0 items-center justify-center rounded-full', x.tono === 'ok' ? 'bg-verde' : x.tono === 'mal' ? 'bg-ambar' : 'bg-ink/30')} aria-hidden="true">
            {x.tono === 'ok' ? <Check className="size-2 text-white" /> : x.tono === 'mal' ? <X className="size-2 text-white" /> : null}
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="text-sm">{x.texto}</span>
            <span className="text-2xs text-ink-soft tabular-nums">
              {new Date(x.at).toDateString() === new Date().toDateString() ? hora(x.at) : cuando(x.at)}
              {x.quien ? ` · ${x.quien}` : ''}
            </span>
          </span>
        </li>
      ))}
    </ol>
  );
}
