/**
 * CV-171 (11/10, Maxi): Configuración → Ayuda. El cliente cuenta el problema
 * en un ticket y ve en qué está (Esperando a Halyon, Te respondimos,
 * Resuelto). Halyon lo atiende en Super Admin → Tickets. El mail de ayuda
 * sigue a mano, abajo.
 */
import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { ArrowLeft, LifeBuoy, Plus } from '@/components/iconos';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Vacio } from '@/components/halyon/piezas';
import { CLASE_CAMPO } from '@/components/halyon/ventana-crear';
import { useLinkAyuda } from '@/crm/layout/components/user-menu';
import { ticketsApi, type EstadoTicket, type MensajeTicket, type Ticket } from '@/lib/crm-api';
import { cuando, hace } from '@/lib/formato';
import { MARCA } from '@/lib/marca';
import { cn } from '@/lib/utils';

export const ESTADO_TICKET: Record<EstadoTicket, { cliente: string; halyon: string; clase: string }> = {
  abierto: { cliente: `Esperando a ${MARCA.nombreCorto}`, halyon: 'Por responder', clase: 'bg-ambar-bg text-ambar' },
  respondido: { cliente: 'Te respondimos', halyon: 'Respondido', clase: 'bg-violeta-bg text-violeta' },
  resuelto: { cliente: 'Resuelto', halyon: 'Resuelto', clase: 'bg-verde-bg text-verde' },
};

export function EstadoDeTicket({ estado, lado }: { estado: EstadoTicket; lado: 'cliente' | 'halyon' }) {
  const e = ESTADO_TICKET[estado];
  return <span className={cn('inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-2xs font-semibold', e.clase)}>{e[lado]}</span>;
}

/** Lo que se escribieron, como una charla: lo propio a la derecha. */
export function HiloTicket({ mensajes, lado }: { mensajes: MensajeTicket[]; lado: 'cliente' | 'halyon' }) {
  return (
    <ol className="flex flex-col gap-3">
      {mensajes.map((m) => {
        const propio = m.de === lado;
        return (
          <li key={m.id} className={cn('flex max-w-[85%] flex-col gap-1', propio ? 'self-end items-end' : 'self-start')}>
            <span className="text-2xs text-ink-faint">
              {m.de === 'halyon' ? `Equipo de ${MARCA.nombreCorto}` : m.autor_nombre || 'Cliente'} · {cuando(m.created_at)}
            </span>
            <p className={cn('rounded-2xl px-3.5 py-2.5 text-sm whitespace-pre-wrap', propio ? 'bg-tinta text-panel' : 'bg-caja-2 text-ink')}>{m.texto}</p>
          </li>
        );
      })}
    </ol>
  );
}

function Detalle({ id, onVolver, onCambio }: { id: string; onVolver: () => void; onCambio: () => void }) {
  const [datos, setDatos] = useState<{ ticket: Ticket; mensajes: MensajeTicket[] } | null>(null);
  const [texto, setTexto] = useState('');
  const [enviando, setEnviando] = useState(false);
  useEffect(() => {
    ticketsApi
      .ver(id)
      .then((r) => setDatos({ ticket: r.ticket, mensajes: r.mensajes }))
      .catch((e) => toast.error((e as Error).message));
  }, [id]);

  async function responder() {
    if (!texto.trim()) return;
    setEnviando(true);
    try {
      const r = await ticketsApi.responder(id, texto.trim());
      setDatos((d) => (d ? { ticket: { ...d.ticket, estado: r.estado }, mensajes: r.mensajes } : d));
      setTexto('');
      onCambio();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setEnviando(false);
    }
  }
  async function resolver() {
    try {
      const r = await ticketsApi.resuelto(id);
      setDatos((d) => (d ? { ...d, ticket: { ...d.ticket, estado: r.estado } } : d));
      toast.success('Listo, lo marcamos como resuelto');
      onCambio();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  return (
    <div className="flex flex-col gap-4" data-ticket={id}>
      <button type="button" onClick={onVolver} className="inline-flex items-center gap-1 self-start text-2sm font-medium text-ink-soft hover:text-ink">
        <ArrowLeft className="size-4" /> Tus tickets
      </button>
      {!datos ? (
        <Skeleton className="h-48 rounded-xl" />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="min-w-0 flex-1 text-lg font-semibold">
              <span className="text-ink-faint">#{datos.ticket.numero}</span> {datos.ticket.asunto}
            </h3>
            <EstadoDeTicket estado={datos.ticket.estado} lado="cliente" />
          </div>
          <div className="rounded-xl border border-line-soft bg-sheet p-4">
            <HiloTicket mensajes={datos.mensajes} lado="cliente" />
          </div>
          <div className="flex flex-col gap-2">
            <textarea value={texto} onChange={(e) => setTexto(e.target.value)} rows={3} maxLength={5000} placeholder={datos.ticket.estado === 'resuelto' ? 'Si volvió a pasar, contalo acá y lo reabrimos' : 'Sumá lo que quieras contarnos'} aria-label="Tu respuesta" className={cn(CLASE_CAMPO, 'h-auto py-2.5')} />
            <div className="flex flex-wrap items-center justify-end gap-2">
              {datos.ticket.estado !== 'resuelto' && (
                <Button variant="ghost" onClick={() => void resolver()}>
                  Ya está resuelto
                </Button>
              )}
              <Button disabled={!texto.trim() || enviando} onClick={() => void responder()}>
                {enviando ? 'Enviando…' : 'Enviar'}
              </Button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function Nuevo({ pantalla, onListo, onCancelar }: { pantalla: string | null; onListo: (t: Ticket) => void; onCancelar: () => void }) {
  const [asunto, setAsunto] = useState('');
  const [texto, setTexto] = useState('');
  const [enviando, setEnviando] = useState(false);
  const listo = asunto.trim().length >= 3 && texto.trim().length >= 3;
  async function enviar() {
    setEnviando(true);
    try {
      const t = await ticketsApi.nuevo({ asunto: asunto.trim(), texto: texto.trim(), pantalla });
      toast.success(`Recibimos tu ticket #${t.numero}. Te avisamos cuando te respondamos.`);
      onListo(t);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setEnviando(false);
    }
  }
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-line-soft bg-sheet p-4" data-ticket-nuevo>
      <label className="flex flex-col gap-1.5">
        <span className="text-2sm font-medium">Qué pasa, en pocas palabras</span>
        <input value={asunto} onChange={(e) => setAsunto(e.target.value)} maxLength={140} placeholder="Ej: No me llegan los mensajes de WhatsApp" className={CLASE_CAMPO} />
      </label>
      <label className="flex flex-col gap-1.5">
        <span className="text-2sm font-medium">Contanos más</span>
        <textarea value={texto} onChange={(e) => setTexto(e.target.value)} rows={5} maxLength={5000} placeholder="Desde cuándo pasa, en qué pantalla y qué estabas haciendo" className={cn(CLASE_CAMPO, 'h-auto py-2.5')} />
      </label>
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onCancelar}>
          Cancelar
        </Button>
        <Button disabled={!listo || enviando} onClick={() => void enviar()}>
          {enviando ? 'Enviando…' : 'Enviar ticket'}
        </Button>
      </div>
    </div>
  );
}

export function AyudaTickets() {
  const [params, setParams] = useSearchParams();
  const abierto = params.get('ticket');
  const [tickets, setTickets] = useState<Ticket[] | null>(null);
  const [nuevo, setNuevo] = useState(false);
  const linkMail = useLinkAyuda();
  const cargar = useCallback(() => {
    ticketsApi
      .lista()
      .then(setTickets)
      .catch((e) => toast.error((e as Error).message));
  }, []);
  useEffect(cargar, [cargar]);
  const abrir = (id: string | null) => {
    const p = new URLSearchParams(params);
    if (id) p.set('ticket', id);
    else p.delete('ticket');
    setParams(p, { replace: true });
  };

  if (abierto) return <Detalle id={abierto} onVolver={() => abrir(null)} onCambio={cargar} />;

  return (
    <div className="flex max-w-3xl flex-col gap-4" data-ayuda-tickets>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <p className="max-w-prose text-2sm text-ink-soft">Contanos el problema y te respondemos acá. Te avisamos cuando haya una respuesta.</p>
        {!nuevo && (
          <Button onClick={() => setNuevo(true)}>
            <Plus /> Nuevo ticket
          </Button>
        )}
      </div>
      {nuevo && (
        <Nuevo
          pantalla={params.get('desde')?.slice(0, 200) ?? null}
          onCancelar={() => setNuevo(false)}
          onListo={(t) => {
            setNuevo(false);
            cargar();
            abrir(t.id);
          }}
        />
      )}
      {!tickets ? (
        <Skeleton className="h-32 rounded-xl" />
      ) : tickets.length === 0 ? (
        !nuevo && <Vacio titulo="No abriste ningún ticket" texto="Si algo no anda o tenés una duda, abrí uno y lo vemos." />
      ) : (
        <ul className="divide-y divide-line-soft overflow-hidden rounded-xl border border-line-soft bg-sheet">
          {tickets.map((t) => (
            <li key={t.id}>
              <button type="button" onClick={() => abrir(t.id)} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-paper/60" data-fila-ticket={t.id}>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">
                    <span className="text-ink-faint">#{t.numero}</span> {t.asunto}
                  </span>
                  <span className="block text-2xs text-ink-soft">
                    {t.creado_nombre ? `${t.creado_nombre} · ` : ''}actualizado {hace(t.updated_at)}
                  </span>
                </span>
                <EstadoDeTicket estado={t.estado} lado="cliente" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="flex items-center gap-1.5 text-2xs text-ink-soft">
        <LifeBuoy className="size-3.5" /> ¿Preferís el mail?{' '}
        <a href={linkMail} className="font-medium text-ink underline decoration-line-strong underline-offset-2">
          Escribinos
        </a>
      </p>
    </div>
  );
}
