/**
 * Desde el turno, la clase o la reserva (T14 y T15, Bloque 15):
 *  - Guardar como cliente a quien reservó (si todavía no lo es), ver su ficha
 *    y escribirle por el chat del CRM.
 *  - Avisarle por WhatsApp la confirmación, un cambio o una cancelación. Si
 *    escribió en las últimas 24 horas sale como mensaje común; si no, con la
 *    plantilla aprobada; si tampoco hay, se explica y se ofrece copiarlo o
 *    abrirlo en WhatsApp.
 */
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Copy, MessageCircle, MessagesSquare, Send, UserPlus, UserRound } from '@/components/iconos';
import { toast } from 'sonner';
import { ApiError, entrantesApi, type TipoAviso, type VistaAviso } from '@/lib/crm-api';
import { copiarTexto } from '@/lib/copiar';
import { hace, linkWhatsapp } from '@/lib/formato';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { Chip } from '@/components/halyon/piezas';

const TITULO: Record<TipoAviso, string> = {
  confirmacion: 'Confirmarle por WhatsApp',
  cambio: 'Avisarle el cambio',
  cancelacion: 'Avisarle la cancelación',
};

/** El texto de ayuda según por dónde va a salir (pura, para las pruebas). */
export function porDondeSale(v: Pick<VistaAviso, 'ventana_abierta' | 'con_plantilla' | 'telefono'>): string {
  if (!v.telefono) return 'No tiene teléfono cargado: no hay a dónde mandarlo.';
  if (v.ventana_abierta) return 'Escribió en las últimas 24 horas: le llega como un mensaje común, y lo podés retocar.';
  if (v.con_plantilla) return 'Pasaron más de 24 horas de su último mensaje: sale con la plantilla aprobada (si la tenés). Si no, te lo decimos y lo podés copiar.';
  return 'Pasaron más de 24 horas de su último mensaje: WhatsApp solo deja escribirle con una plantilla aprobada.';
}

function DialogoAviso({ clase, id, tipo, onCerrar, onEnviado }: { clase: 'turno' | 'reserva'; id: string; tipo: TipoAviso | null; onCerrar: () => void; onEnviado: () => void }) {
  const [v, setV] = useState<VistaAviso | null>(null);
  const [texto, setTexto] = useState('');
  const [motivo, setMotivo] = useState<string | null>(null);
  const [mandando, setMandando] = useState(false);

  useEffect(() => {
    setV(null);
    setMotivo(null);
    if (!tipo) return;
    entrantesApi
      .verAviso(clase, id, tipo)
      .then((r) => {
        setV(r);
        setTexto(r.texto);
      })
      .catch((e) => {
        toast.error((e as Error).message);
        onCerrar();
      });
  }, [clase, id, tipo, onCerrar]);

  if (!tipo) return null;
  const wa = v?.telefono ? linkWhatsapp(v.telefono, texto) : null;

  return (
    <Dialog open onOpenChange={(o) => !o && onCerrar()}>
      <DialogContent className="max-w-md" data-dialogo-aviso>
        <DialogHeader>
          <DialogTitle className="text-lg">{TITULO[tipo]}</DialogTitle>
          <DialogDescription className="text-2sm text-ink-soft">{v ? porDondeSale(v) : 'Preparando el mensaje…'}</DialogDescription>
        </DialogHeader>
        {v && (
          <div className="flex flex-col gap-3">
            <Textarea rows={5} value={texto} onChange={(e) => setTexto(e.target.value)} disabled={!v.ventana_abierta} aria-label="Mensaje" data-texto-aviso />
            {motivo && (
              <div className="flex flex-col gap-2 rounded-lg bg-ambar-bg px-3 py-2 text-2sm" role="alert" data-aviso-no-salio>
                <p>{motivo}</p>
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" className="bg-sheet" onClick={() => copiarTexto(texto, 'Mensaje copiado')}>
                    <Copy /> Copiar el mensaje
                  </Button>
                  {wa && (
                    <Button variant="outline" className="bg-sheet" asChild>
                      <a href={wa} target="_blank" rel="noopener noreferrer">
                        <MessageCircle /> Abrir en WhatsApp
                      </a>
                    </Button>
                  )}
                </div>
              </div>
            )}
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={onCerrar}>
                {motivo ? 'Cerrar' : 'Cancelar'}
              </Button>
              {!motivo && (
                <Button
                  disabled={mandando || !texto.trim() || !v.telefono}
                  data-mandar-aviso
                  onClick={async () => {
                    setMandando(true);
                    try {
                      const r = await entrantesApi.avisar(clase, id, { tipo, ...(v.ventana_abierta && texto.trim() !== v.texto ? { texto: texto.trim() } : {}) });
                      toast.success(r.enviado === 'plantilla' ? 'Se lo mandamos con la plantilla aprobada' : 'Mensaje enviado por WhatsApp');
                      onEnviado();
                      onCerrar();
                    } catch (e) {
                      setMotivo(e instanceof ApiError ? e.message : 'No se pudo mandar. Probá de nuevo en un rato.');
                    } finally {
                      setMandando(false);
                    }
                  }}
                >
                  <Send /> {mandando ? 'Mandando…' : 'Mandar'}
                </Button>
              )}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

const TEXTO_AVISO: Record<TipoAviso, string> = {
  confirmacion: 'Mandarle la confirmación',
  cambio: 'Avisarle un cambio',
  cancelacion: 'Avisarle la cancelación',
};

/** T4: en qué momento está el turno (o la reserva), para saber qué avisos tienen sentido. */
export type MomentoDelTurno = 'por_confirmar' | 'confirmado' | 'pasado' | 'cancelado';

export function momentoDelTurno(estado: string, fin: string | Date, ahora = Date.now()): MomentoDelTurno {
  if (estado === 'cancelled') return 'cancelado';
  if (['completed', 'no_show'].includes(estado) || new Date(fin).getTime() < ahora) return 'pasado';
  if (estado === 'confirmed' || estado === 'in_progress') return 'confirmado';
  return 'por_confirmar';
}

/**
 * T4: qué avisos se ofrecen. Confirmado y sin mandar: "Mandarle la
 * confirmación" (y avisar un cambio); por confirmar, solo avisar un cambio
 * (para confirmar ya está "Confirmar"); pasado, ninguno; cancelado, avisar la
 * cancelación.
 */
export function avisosPosibles(momento: MomentoDelTurno, yaSeMando: boolean): TipoAviso[] {
  if (momento === 'cancelado') return ['cancelacion'];
  if (momento === 'pasado') return [];
  if (momento === 'confirmado') return yaSeMando ? ['cambio'] : ['confirmacion', 'cambio'];
  return ['cambio'];
}

export function AccionesCliente({
  clase,
  id,
  contacto,
  telefono,
  conversacionId,
  whatsappAt,
  cancelado,
  momento,
  soloLectura,
  onCambio,
}: {
  clase: 'turno' | 'reserva';
  id: string;
  contacto: { id: string; name: string } | null;
  telefono: string | null;
  conversacionId?: string | null;
  whatsappAt?: string | null;
  cancelado: boolean;
  /** T4: el momento del turno (si no llega, se toma por el estado de antes). */
  momento?: MomentoDelTurno;
  soloLectura: boolean;
  /** Se guardó como cliente o se le mandó algo: recargar. */
  onCambio: (c?: { id: string; name: string; phone: string | null }) => void;
}) {
  const [aviso, setAviso] = useState<TipoAviso | null>(null);
  const cerrar = useCallback(() => setAviso(null), []);
  const [guardando, setGuardando] = useState(false);
  // T4: un turno confirmado no ofrece "Confirmarle"; uno pasado, ningún aviso
  const avisos = avisosPosibles(momento ?? (cancelado ? 'cancelado' : 'confirmado'), !!whatsappAt);
  const chat = conversacionId ? `/crm/chats?charla=${conversacionId}` : telefono ? `/crm/chats?contacto=${encodeURIComponent(telefono)}` : null;

  return (
    <section className="flex flex-col gap-2.5 border-t border-line-soft pt-4" data-acciones-cliente>
      <div className="flex flex-wrap items-center gap-2">
        <p className="me-auto text-2sm font-medium">El cliente</p>
        {whatsappAt ? (
          <Chip tono="verde">
            <CheckCircle2 className="size-3" /> Confirmado por WhatsApp {hace(whatsappAt)}
          </Chip>
        ) : (
          conversacionId &&
          !cancelado && (
            // AU-89: escribió con su código pero todavía no se le confirmó
            <Chip tono="ambar">
              <MessageCircle className="size-3" /> Escribió por WhatsApp: falta confirmarle
            </Chip>
          )
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        {contacto ? (
          <Button variant="outline" asChild>
            <Link to={`/crm/contactos/${contacto.id}`}>
              <UserRound /> Ver su ficha
            </Link>
          </Button>
        ) : (
          !soloLectura && (
            <Button
              variant="outline"
              disabled={guardando}
              data-guardar-cliente
              onClick={async () => {
                setGuardando(true);
                try {
                  const r = await entrantesApi.guardarContacto(clase, id);
                  toast.success(r.ya_era ? 'Ya era cliente: quedó unido' : 'Guardado como cliente');
                  onCambio(r.contacto);
                } catch (e) {
                  toast.error((e as Error).message);
                } finally {
                  setGuardando(false);
                }
              }}
            >
              <UserPlus /> Guardar como cliente
            </Button>
          )
        )}
        {chat && !soloLectura && (
          <Button variant="outline" asChild>
            <Link to={chat}>
              <MessagesSquare /> {conversacionId ? 'Ver la charla' : 'Escribirle'}
            </Link>
          </Button>
        )}
      </div>
      {!soloLectura && telefono && avisos.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {avisos.map((a) => (
            <Button key={a} variant="ghost" onClick={() => setAviso(a)} data-avisar={a}>
              <MessageCircle /> {TEXTO_AVISO[a]}
            </Button>
          ))}
        </div>
      )}
      <DialogoAviso clase={clase} id={id} tipo={aviso} onCerrar={cerrar} onEnviado={() => onCambio()} />
    </section>
  );
}
