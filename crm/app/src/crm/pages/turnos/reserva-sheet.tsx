/**
 * Una reserva de mesa (T2, Bloque 12): quién, cuántos, qué mesa, y lo que se
 * hace con ella: confirmarla, marcar que llegaron, que ya se atendió (suma en
 * la tarjeta) o que no vinieron, cambiarla de día, hora o mesa y cancelarla.
 */
import { useEffect, useState } from 'react';
import { preguntar } from '@/lib/preguntar';
import { Armchair, CalendarClock, Check, DoorOpen, Globe, MessageCircle, Trash2, UserRound, Users, UserX, X, XCircle } from '@/components/iconos';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { ApiError, salonApi, type EstadoReserva, type ReservaMesa } from '@/lib/crm-api';
import { ElegirFecha } from '@/components/halyon/fecha';
import { Chip } from '@/components/halyon/piezas';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { Textarea } from '@/components/ui/textarea';
import { diaLargo, hora, linkWhatsapp, plural, telefono } from '@/lib/formato';
import { ElegirHorarioDeMesa, ElegirMesa, ElegirPersonas } from './reserva-dialog';
import { diaISO, textoDelSello, textoDeLaCorreccion } from './util';
import { LinkVisible } from '@/components/halyon/link-visible';
import { AccionesCliente, momentoDelTurno } from './avisar-cliente';
import { marcarVisto } from '@/crm/lib/entrantes-store';

/** Cómo se muestra cada estado de una reserva (los colores, con su significado de siempre). */
export const ESTADO_RESERVA: Record<EstadoReserva, { nombre: string; tono: 'neutro' | 'verde' | 'ambar' | 'rojo' | 'azul'; barra: string }> = {
  requested: { nombre: 'Para confirmar', tono: 'ambar', barra: 'bg-amarillo' },
  confirmed: { nombre: 'Confirmada', tono: 'verde', barra: 'bg-verde' },
  in_progress: { nombre: 'En la mesa', tono: 'azul', barra: 'bg-azul' },
  completed: { nombre: 'Vinieron', tono: 'neutro', barra: 'bg-ink/40' },
  no_show: { nombre: 'No vinieron', tono: 'rojo', barra: 'bg-rojo-punto' },
  cancelled: { nombre: 'Cancelada', tono: 'neutro', barra: 'bg-line-strong' },
};

/** Estados en los que la reserva ocupa la mesa. */
export const OCUPA_MESA: EstadoReserva[] = ['requested', 'confirmed', 'in_progress'];

/**
 * M4: qué acción de llegada se ofrece: antes de la hora, "Llegaron"; pasada
 * la hora, "Llegaron" y "No vinieron"; ya en la mesa, solo "Se fueron" (antes
 * salían "Llegaron", "Vinieron" y "No vinieron" a la vez).
 */
export function accionesDeLlegada(estado: string | undefined, empezo: boolean): ('llegaron' | 'no_vinieron' | 'se_fueron')[] {
  if (!estado || ['completed', 'no_show', 'cancelled'].includes(estado)) return [];
  if (estado === 'in_progress') return ['se_fueron'];
  return empezo ? ['llegaron', 'no_vinieron'] : ['llegaron'];
}

export function ReservaSheet({ reserva, soloLectura, onCerrar, onCambio }: { reserva: ReservaMesa | null; soloLectura: boolean; onCerrar: () => void; onCambio: () => void }) {
  const [mover, setMover] = useState(false);
  const [dia, setDia] = useState('');
  const [personas, setPersonas] = useState(2);
  const [inicio, setInicio] = useState<string | null>(null);
  const [mesaId, setMesaId] = useState<string | null>(null);
  const [notas, setNotas] = useState('');
  const [trabajando, setTrabajando] = useState(false);

  useEffect(() => {
    if (!reserva) return;
    setMover(false);
    setDia(diaISO(new Date(reserva.inicio)));
    setPersonas(reserva.personas);
    setInicio(null);
    setMesaId(null);
    setNotas(reserva.notas ?? '');
  }, [reserva]);

  // Abrirla es verla (T12): deja de contar como nueva
  const sinVer = !!reserva && reserva.visto === false && !soloLectura;
  useEffect(() => {
    if (sinVer && reserva) marcarVisto([reserva.id]);
  }, [sinVer, reserva]);

  if (!reserva) return null;
  const r = reserva;
  const desde = new Date(r.inicio);
  const hasta = new Date(r.fin);
  const est = ESTADO_RESERVA[r.estado] ?? ESTADO_RESERVA.confirmed;
  const viva = OCUPA_MESA.includes(r.estado);
  const empezo = desde.getTime() <= Date.now();
  const acciones = accionesDeLlegada(r.estado, empezo);
  const aviso = linkWhatsapp(r.telefono, `Hola ${r.nombre.split(' ')[0]}! Te escribo por tu reserva del ${diaLargo(desde)} a las ${hora(desde)}.`);
  const linkPublico = r.token ? `${window.location.origin}/reserva/${r.token}` : null;

  async function cambiar(c: Parameters<typeof salonApi.cambiar>[1], texto: string, cerrar = false): Promise<boolean> {
    setTrabajando(true);
    try {
      const { tarjeta, confirmacion, correccion } = await salonApi.cambiar(r.id, c);
      toast.success(texto);
      // Si ya había escrito por WhatsApp, la confirmación le llega por ahí (AU-89)
      if (confirmacion?.enviado) toast.success('Se la confirmamos por WhatsApp, en su charla.');
      // Marcar que vino sumó en la tarjeta del cliente (T4); AU-61: o quedó para reintentar
      if (tarjeta) toast.success(textoDelSello(r.nombre, tarjeta), { duration: 8000 });
      // AU-62: corregir "vinieron" descuenta lo que sumó (o no, si ya usó el premio)
      const corr = correccion ? textoDeLaCorreccion(r.nombre, correccion) : null;
      if (corr) toast.info(corr, { duration: 9000 });
      onCambio();
      if (cerrar) onCerrar();
      return true;
    } catch (e) {
      // AU-62: si con esto completa la tarjeta, se confirma antes
      if (e instanceof ApiError && e.code === 'completa_tarjeta') {
        setTrabajando(false);
        return await preguntar(e.message) ? cambiar({ ...c, confirmar_premio: true }, texto, cerrar) : false;
      }
      toast.error(e instanceof ApiError && e.code === 'ocupado' ? 'Esa mesa ya está reservada en ese horario.' : (e as Error).message);
      return false;
    } finally {
      setTrabajando(false);
    }
  }

  return (
    <Sheet open onOpenChange={(v) => !v && onCerrar()}>
      <SheetContent side="right" close={false} className="w-full gap-0 overflow-y-auto p-0 sm:max-w-[440px]">
        <SheetTitle className="sr-only">Reserva de {r.nombre}</SheetTitle>
        <header className="flex items-start gap-2 border-b border-line-soft px-5 pt-4 pb-4 sm:px-6">
          <div className="min-w-0 flex-1">
            <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
              <Chip tono={est.tono}>{est.nombre}</Chip>
              {r.origen === 'web' && (
                <Chip tono="azul">
                  <Globe className="size-3" /> La hizo online
                </Chip>
              )}
              {['whatsapp', 'instagram', 'facebook'].includes(r.origen ?? '') && (
                <Chip tono="verde">
                  <MessageCircle className="size-3" /> Por {r.origen === 'instagram' ? 'Instagram' : r.origen === 'facebook' ? 'Facebook' : 'WhatsApp'}
                </Chip>
              )}
            </div>
            <h2 className="text-lg leading-snug font-semibold">{r.a_nombre_de || r.nombre}</h2>
            {/* CV-22: a nombre de otra persona; el número es el de quien la pidió */}
            {r.a_nombre_de && <p className="text-2sm text-ink-soft" data-a-nombre-de>A nombre de {r.a_nombre_de} · la pidió {r.nombre}</p>}
            <p className="mt-1 text-sm text-ink-soft first-letter:uppercase">
              {diaLargo(desde)}, de {hora(desde)} a {hora(hasta)}
            </p>
          </div>
          <Button variant="ghost" size="icon" onClick={onCerrar} aria-label="Cerrar">
            <X />
          </Button>
        </header>

        <div className="flex flex-col gap-4 px-5 py-4 sm:px-6">
          {!soloLectura && r.estado === 'requested' && (
            <div className="flex flex-col gap-2 rounded-xl bg-ambar-bg px-4 py-3">
              <p className="text-2sm">La pidió {r.origen === 'web' ? 'online' : 'por mensaje'} y espera que se la confirmes.</p>
              <div className="flex flex-wrap gap-2">
                <Button disabled={trabajando} onClick={() => cambiar({ estado: 'confirmed' }, 'Reserva confirmada')}>
                  <Check /> Confirmar
                </Button>
                {aviso && (
                  <Button variant="outline" asChild>
                    <a href={aviso} target="_blank" rel="noopener noreferrer">
                      <MessageCircle /> Avisarle
                    </a>
                  </Button>
                )}
              </div>
            </div>
          )}

          <dl className="flex flex-col gap-3 text-sm">
            <div className="flex items-start gap-3">
              <UserRound className="mt-0.5 size-4 shrink-0 text-ink-faint" />
              <dd className="min-w-0">
                {r.contacto_id ? (
                  <Link to={`/crm/contactos/${r.contacto_id}`} className="font-medium hover:underline">
                    {r.nombre}
                  </Link>
                ) : (
                  <span className="font-medium">{r.nombre}</span>
                )}
                {r.telefono && (
                  <span className="block text-2sm text-ink-soft tabular-nums">
                    {telefono(r.telefono)}
                    {aviso && (
                      <>
                        {' · '}
                        <a href={aviso} target="_blank" rel="noopener noreferrer" className="text-verde hover:underline">
                          WhatsApp
                        </a>
                      </>
                    )}
                  </span>
                )}
              </dd>
            </div>
            <div className="flex items-start gap-3">
              <Users className="mt-0.5 size-4 shrink-0 text-ink-faint" />
              <dd>{plural(r.personas, 'persona', 'personas')}</dd>
            </div>
            <div className="flex items-start gap-3">
              <Armchair className="mt-0.5 size-4 shrink-0 text-ink-faint" />
              <dd>
                {r.mesa?.nombre ?? 'Sin mesa'}
                {r.mesa && (
                  <span className="text-ink-soft">
                    {' · '}
                    {r.mesa.zona} · para {r.mesa.capacidad}
                  </span>
                )}
              </dd>
            </div>
          </dl>

          <AccionesCliente
            clase="reserva"
            id={r.id}
            contacto={r.contacto_id ? { id: r.contacto_id, name: r.nombre } : null}
            telefono={r.telefono}
            conversacionId={r.conversacion_id}
            whatsappAt={r.whatsapp_at}
            cancelado={r.estado === 'cancelled'}
            momento={momentoDelTurno(r.estado, r.fin)}
            soloLectura={soloLectura}
            onCambio={() => onCambio()}
          />

          <label className="flex flex-col gap-1.5">
            <span className="text-2sm font-medium">Notas</span>
            <Textarea
              rows={2}
              value={notas}
              disabled={soloLectura}
              onChange={(e) => setNotas(e.target.value)}
              onBlur={() => (notas.trim() || null) !== (r.notas ?? null) && cambiar({ notas: notas.trim() || null }, 'Nota guardada')}
              placeholder="Lo que haya que tener en cuenta"
            />
          </label>

          {linkPublico && viva && (
            <div className="flex flex-col gap-1">
              <span className="text-2xs text-ink-soft">Link de la reserva (para que la vea o la cancele)</span>
              <LinkVisible link={linkPublico} aviso="Link copiado: pasáselo para que la vea o la cancele" />
            </div>
          )}

          {!soloLectura && viva && (
            <div className="flex flex-col gap-2 border-t border-line-soft pt-4">
              {mover ? (
                <form
                  className="flex flex-col gap-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!inicio) return;
                    cambiar({ inicio, personas, ...(mesaId ? { mesa_id: mesaId } : {}) }, 'Reserva cambiada. Avisale al cliente.').then((ok) => ok && setMover(false));
                  }}
                >
                  <div className="flex flex-col gap-1.5">
                    <span className="text-2sm font-medium">Cuántos son</span>
                    <ElegirPersonas
                      valor={personas}
                      onCambio={(n) => {
                        setPersonas(n);
                        setInicio(null);
                        setMesaId(null);
                      }}
                    />
                  </div>
                  <ElegirFecha
                    value={dia}
                    desde={diaISO(new Date())}
                    onChange={(d) => {
                      setDia(d);
                      setInicio(null);
                      setMesaId(null);
                    }}
                    aria-label="Día"
                  />
                  <ElegirHorarioDeMesa
                    dia={dia}
                    personas={personas}
                    ignorar={r.id}
                    valor={inicio}
                    onElegir={(i) => {
                      setInicio(i);
                      setMesaId(null);
                    }}
                  />
                  <ElegirMesa dia={dia} inicio={inicio} personas={personas} ignorar={r.id} valor={mesaId} onElegir={setMesaId} />
                  <div className="flex gap-2">
                    <Button type="submit" disabled={trabajando || !inicio}>
                      Guardar el cambio
                    </Button>
                    <Button type="button" variant="ghost" onClick={() => setMover(false)}>
                      Cancelar
                    </Button>
                  </div>
                </form>
              ) : (
                <>
                  <div className="flex flex-wrap gap-2">
                    {/* M4: una sola acción de llegada por momento */}
                    {acciones.includes('llegaron') && (
                      <Button variant="outline" disabled={trabajando} onClick={() => cambiar({ estado: 'in_progress' }, 'Anotado: ya están en la mesa')} data-llegaron>
                        <DoorOpen /> Llegaron
                      </Button>
                    )}
                    {acciones.includes('se_fueron') && (
                      <Button variant="outline" disabled={trabajando} onClick={() => cambiar({ estado: 'completed' }, 'Listo: se fueron. La mesa quedó libre.', true)} data-atendida>
                        <Check /> Se fueron
                      </Button>
                    )}
                    {acciones.includes('no_vinieron') && (
                      <Button variant="outline" disabled={trabajando} onClick={() => cambiar({ estado: 'no_show' }, 'Anotado: no vinieron. La mesa quedó libre.', true)}>
                        <UserX /> No vinieron
                      </Button>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button variant="ghost" onClick={() => setMover(true)}>
                      <CalendarClock /> Cambiar día, hora o mesa
                    </Button>
                    <Button
                      variant="ghost"
                      disabled={trabajando}
                      onClick={async () => await preguntar(`¿Cancelar la reserva de ${r.nombre}? La mesa queda libre.`) && cambiar({ estado: 'cancelled' }, 'Reserva cancelada. La mesa quedó libre: avisale al cliente.')}
                    >
                      <XCircle /> Cancelar la reserva
                    </Button>
                  </div>
                </>
              )}
            </div>
          )}

          {!soloLectura && !viva && (
            <div className="flex flex-wrap gap-2 border-t border-line-soft pt-4" data-corregir-asistencia>
              {/* AU-62: la asistencia se corrige (y la tarjeta también) */}
              {r.estado === 'completed' && (
                <Button variant="outline" disabled={trabajando} onClick={() => cambiar({ estado: 'no_show' }, 'Corregido: no vinieron')}>
                  <UserX /> Corregir: no vinieron
                </Button>
              )}
              {r.estado === 'no_show' && (
                <Button variant="outline" disabled={trabajando} onClick={() => cambiar({ estado: 'completed' }, 'Corregido: vinieron')}>
                  <Check /> Corregir: sí vinieron
                </Button>
              )}
              {r.estado !== 'completed' && r.estado !== 'no_show' && !empezo && (
                <Button variant="outline" disabled={trabajando} onClick={() => cambiar({ estado: 'confirmed' }, 'La reserva volvió a estar confirmada')}>
                  Volver a confirmarla
                </Button>
              )}
              <Button
                variant="ghost"
                className="text-rojo"
                disabled={trabajando}
                onClick={async () => {
                  if (!await preguntar('¿Borrar esta reserva? No queda registro.')) return;
                  try {
                    await salonApi.borrar(r.id);
                    toast.success('Reserva borrada');
                    onCambio();
                    onCerrar();
                  } catch (e) {
                    toast.error((e as Error).message);
                  }
                }}
              >
                <Trash2 /> Borrar
              </Button>
            </div>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
