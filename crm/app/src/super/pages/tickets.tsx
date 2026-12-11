/**
 * Super Admin → Tickets (CV-171): los pedidos de ayuda de las empresas.
 * Primero los que esperan respuesta. Se responde acá (y se puede dar por
 * resuelto); a quien lo abrió le llega el aviso y el mail.
 */
import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { ArrowLeft } from '@/components/iconos';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Vacio } from '@/components/halyon/piezas';
import { CLASE_CAMPO } from '@/components/halyon/ventana-crear';
import { EstadoDeTicket, HiloTicket } from '@/crm/pages/ajustes/ayuda-tickets';
import { superTicketsApi, type EstadoTicket, type MensajeTicket, type Ticket } from '@/lib/crm-api';
import { hace } from '@/lib/formato';
import { cn } from '@/lib/utils';
import { Pastillas, Titulo } from './comun';

const empresaDe = (t: Ticket) => t.empresa?.commercial_name || t.empresa?.name || 'Empresa';

function Detalle({ id, onVolver, onCambio }: { id: string; onVolver: () => void; onCambio: () => void }) {
  const [datos, setDatos] = useState<{ ticket: Ticket; mensajes: MensajeTicket[] } | null>(null);
  const [texto, setTexto] = useState('');
  const [enviando, setEnviando] = useState(false);
  useEffect(() => {
    superTicketsApi
      .ver(id)
      .then((r) => setDatos({ ticket: r.ticket, mensajes: r.mensajes }))
      .catch((e) => toast.error((e as Error).message));
  }, [id]);

  async function responder(resolver: boolean) {
    setEnviando(true);
    try {
      const r = await superTicketsApi.responder(id, texto.trim(), resolver);
      setDatos((d) => (d ? { ticket: { ...d.ticket, estado: r.estado }, mensajes: r.mensajes } : d));
      setTexto('');
      toast.success(resolver ? 'Respondido y resuelto' : 'Respondido: le llega el aviso');
      onCambio();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setEnviando(false);
    }
  }
  async function cambiarEstado(estado: EstadoTicket) {
    try {
      await superTicketsApi.estado(id, estado);
      setDatos((d) => (d ? { ...d, ticket: { ...d.ticket, estado } } : d));
      onCambio();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <button type="button" onClick={onVolver} className="inline-flex items-center gap-1 self-start text-2sm font-medium text-ink-soft hover:text-ink">
        <ArrowLeft className="size-4" /> Tickets
      </button>
      {!datos ? (
        <Skeleton className="h-48 rounded-xl" />
      ) : (
        <>
          <div className="flex flex-wrap items-start gap-2">
            <div className="min-w-0 flex-1">
              <h2 className="text-xl font-semibold">
                <span className="text-ink-faint">#{datos.ticket.numero}</span> {datos.ticket.asunto}
              </h2>
              <p className="text-2sm text-ink-soft">
                <Link to={`/super/empresas/${datos.ticket.workspace_id}`} className="font-medium text-ink underline decoration-line-strong underline-offset-2">
                  {empresaDe(datos.ticket)}
                </Link>
                {datos.ticket.creado_nombre || datos.ticket.creado_email ? ` · ${datos.ticket.creado_nombre ?? ''}${datos.ticket.creado_email ? ` (${datos.ticket.creado_email})` : ''}` : ''}
                {datos.ticket.pantalla ? ` · desde ${datos.ticket.pantalla}` : ''}
              </p>
            </div>
            <EstadoDeTicket estado={datos.ticket.estado} lado="halyon" />
          </div>
          <div className="rounded-xl border border-line-soft bg-sheet p-4">
            <HiloTicket mensajes={datos.mensajes} lado="halyon" />
          </div>
          <textarea value={texto} onChange={(e) => setTexto(e.target.value)} rows={4} maxLength={5000} placeholder="Tu respuesta (le llega el aviso y el mail a quien lo abrió)" aria-label="Respuesta" className={cn(CLASE_CAMPO, 'h-auto py-2.5')} />
          <div className="flex flex-wrap items-center justify-end gap-2">
            {datos.ticket.estado === 'resuelto' ? (
              <Button variant="ghost" onClick={() => void cambiarEstado('abierto')}>
                Reabrir
              </Button>
            ) : (
              <Button variant="ghost" onClick={() => void cambiarEstado('resuelto')}>
                Marcar resuelto sin responder
              </Button>
            )}
            <Button variant="outline" disabled={!texto.trim() || enviando} onClick={() => void responder(true)}>
              Responder y resolver
            </Button>
            <Button disabled={!texto.trim() || enviando} onClick={() => void responder(false)}>
              {enviando ? 'Enviando…' : 'Responder'}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}

type Filtro = 'abierto' | 'respondido' | 'resuelto' | 'todos';

export function Tickets() {
  const [params, setParams] = useSearchParams();
  const abierto = params.get('ticket');
  const filtro = (['abierto', 'respondido', 'resuelto', 'todos'].includes(params.get('estado') ?? '') ? params.get('estado') : 'abierto') as Filtro;
  const [datos, setDatos] = useState<{ tickets: Ticket[]; abiertos: number } | null>(null);
  const cargar = useCallback(() => {
    superTicketsApi
      .lista(filtro === 'todos' ? null : filtro)
      .then((r) => setDatos({ tickets: r.tickets, abiertos: r.abiertos }))
      .catch((e) => toast.error((e as Error).message));
  }, [filtro]);
  useEffect(cargar, [cargar]);
  const cambiar = (c: Record<string, string | null>) => {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(c)) {
      if (v) p.set(k, v);
      else p.delete(k);
    }
    setParams(p, { replace: true });
  };

  if (abierto) return <Detalle id={abierto} onVolver={() => cambiar({ ticket: null })} onCambio={cargar} />;

  return (
    <div className="flex flex-col gap-5">
      <Titulo bajada="Los pedidos de ayuda de las empresas. Primero, los que esperan respuesta.">Tickets</Titulo>
      <Pastillas
        etiqueta="Filtrar tickets"
        actual={filtro}
        onCambio={(v) => cambiar({ estado: v === 'abierto' ? null : v })}
        opciones={[
          { id: 'abierto', nombre: 'Por responder', n: datos?.abiertos, tono: 'rojo' },
          { id: 'respondido', nombre: 'Respondidos' },
          { id: 'resuelto', nombre: 'Resueltos' },
          { id: 'todos', nombre: 'Todos' },
        ]}
      />
      {!datos ? (
        <Skeleton className="h-40 rounded-xl" />
      ) : datos.tickets.length === 0 ? (
        <Vacio titulo={filtro === 'abierto' ? 'No hay tickets por responder' : 'No hay tickets acá'} />
      ) : (
        <ul className="divide-y divide-line-soft overflow-hidden rounded-xl border border-line-soft bg-sheet">
          {datos.tickets.map((t) => (
            <li key={t.id}>
              <button type="button" onClick={() => cambiar({ ticket: t.id })} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-paper/60" data-fila-ticket={t.id}>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">
                    <span className="text-ink-faint">#{t.numero}</span> {t.asunto}
                  </span>
                  <span className="block truncate text-2xs text-ink-soft">
                    {empresaDe(t)}
                    {t.creado_nombre ? ` · ${t.creado_nombre}` : ''} · {hace(t.updated_at)}
                  </span>
                </span>
                <EstadoDeTicket estado={t.estado} lado="halyon" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Cuántos tickets esperan respuesta (el número del menú). */
export async function ticketsPorResponder(): Promise<number> {
  try {
    return (await superTicketsApi.lista('abierto')).abiertos;
  } catch {
    return 0;
  }
}
