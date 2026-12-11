/**
 * CV-170 · la ficha de un pedido, en la hoja del costado (como la de un
 * proyecto): en qué está y el paso que sigue, qué lleva, cómo se entrega,
 * cómo paga y lo de su cliente.
 *
 * Maxi (12/10): un botón grande con el paso
 * que sigue, confirmar el horario con botones rápidos (le avisa al cliente),
 * ir a la charla, mandar el comprobante y reenviar el aviso por nuestro
 * WhatsApp, y el historial de todo lo que pasó.
 */
import { linkMapa, mapaEmbebido } from '@/crm/lib/mapas';

import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { LinkVisible } from '@/components/halyon/link-visible';
import { Estado } from '@/components/halyon/piezas';
import { ArrowLeft, ExternalLink, MapPin, MessagesSquare, MoreHorizontal, Pencil, Phone, Printer, Receipt, RotateCw, Store, Trash2, Truck, UtensilsCrossed, X } from '@/components/iconos';
import { useWorkspace } from '@/crm/hooks/use-workspace';
import { imprimirPedido } from './comanda';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { Switch } from '@/components/ui/switch';
import { anterior, avisoDelEstado, clienteDe, NOMBRE_ENTREGA, NOMBRE_ESTADO, NOMBRE_ORIGEN, NOMBRE_PAGO, nombreEstadoDe, siguiente, TERMINADO, TONO_ESTADO } from '@/crm/lib/pedidos';
import { useState } from 'react';
import { pedidosApi, type ApiPedido, type EstadoPedido } from '@/lib/crm-api';
import { hace, monto } from '@/lib/formato';
import { contarAviso } from './aviso';
import { HistorialDelPedido, HorarioDelPedido } from './ficha-extras';
import { preguntar } from '@/lib/preguntar';

/** La dirección como la busca el mapa (con el país si no lo dice). */
const lugarDeEnvio = (d: string) => (/argentina/i.test(d) ? d : `${d}, Argentina`);

/** El link para que el cliente siga su pedido (copiar y abrir; mandarlo va por nuestro WhatsApp, arriba). */
function LinkDelCliente({ p }: { p: ApiPedido }) {
  const link = `${window.location.origin}/pedido/${p.token}`;
  return (
    <LinkVisible link={link}>
      <Button variant="ghost" size="sm" asChild>
        <a href={link} target="_blank" rel="noopener noreferrer">
          <ExternalLink /> Ver
        </a>
      </Button>
    </LinkVisible>
  );
}

function Bloque({ titulo, children, accion }: { titulo: string; children: React.ReactNode; accion?: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-2.5 border-t border-line-soft px-5 py-4 sm:px-6">
      <div className="flex min-h-7 items-center justify-between gap-2">
        <h3 className="text-2sm font-semibold">{titulo}</h3>
        {accion}
      </div>
      {children}
    </section>
  );
}

export function FichaPedido({
  pedido: p,
  soloLectura,
  gestion,
  onCerrar,
  onCambio,
  onMover,
  onEditar,
}: {
  pedido: ApiPedido | null;
  soloLectura: boolean;
  gestion: boolean;
  onCerrar: () => void;
  onCambio: (p: ApiPedido | null) => void;
  onMover: (p: ApiPedido, estado: EstadoPedido) => void;
  onEditar: (p: ApiPedido) => void;
}) {
  const sig = p ? siguiente(p) : null;
  const atras = p ? anterior(p) : null;
  const { workspace } = useWorkspace();
  const negocio = workspace?.commercial_name || workspace?.name || '';
  // CV-187: por Bluetooth o por el navegador, según este dispositivo
  const imprimir = (conPrecios: boolean) => p && void imprimirPedido(p, negocio, { conPrecios }).then((r) => !r.ok && toast.error(r.error));
  const IconoEntrega = p?.entrega === 'envio' ? Truck : p?.entrega === 'mesa' ? UtensilsCrossed : Store;
  const [enviando, setEnviando] = useState<'estado' | 'comprobante' | null>(null);
  const conAviso = p ? !!avisoDelEstado(p.estado, p.entrega) : false;
  const charla = p?.conversacion_id ? `/crm/chats?charla=${p.conversacion_id}` : p?.contact ? `/crm/chats?contacto=${encodeURIComponent(p.contact.id)}` : null;

  /** Por nuestro WhatsApp: el comprobante o el aviso del estado otra vez. */
  async function avisarCliente(que: 'estado' | 'comprobante') {
    if (!p) return;
    setEnviando(que);
    try {
      const r = await pedidosApi.avisar(p.id, que);
      onCambio(r.pedido);
      contarAviso(que === 'comprobante' ? 'Comprobante' : 'Aviso', r.aviso);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setEnviando(null);
    }
  }

  async function marcarPagado(v: boolean) {
    if (!p) return;
    onCambio({ ...p, pagado: v });
    try {
      onCambio((await pedidosApi.update(p.id, { pagado: v })).pedido);
    } catch (e) {
      onCambio(p);
      toast.error((e as Error).message);
    }
  }

  async function cancelar() {
    if (!p || !(await preguntar(`¿Cancelar el pedido #${p.numero}? Queda en Cancelados; si fue un error, lo volvés a abrir desde "Mover a".`, { si: 'Cancelar pedido' }))) return;
    onMover(p, 'cancelado');
  }

  async function borrar() {
    if (!p || !(await preguntar(`¿Borrar el pedido #${p.numero}? Deja de verse en Pedidos y en los números.`))) return;
    try {
      await pedidosApi.remove(p.id);
      toast.success(`Pedido #${p.numero} borrado`);
      onCambio(null);
      onCerrar();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  return (
    <Sheet open={!!p} onOpenChange={(v) => !v && onCerrar()}>
      <SheetContent side="right" close={false} className="w-full gap-0 overflow-y-auto p-0 sm:max-w-[480px]" data-ficha-pedido={p?.id}>
        <SheetTitle className="sr-only">{p ? `Pedido #${p.numero}` : 'Pedido'}</SheetTitle>
        <SheetDescription className="sr-only">Qué lleva, cómo se entrega y en qué está.</SheetDescription>
        {p && (
          <>
            <header className="sticky top-0 z-10 flex flex-col gap-3 border-b border-line-soft bg-sheet/95 px-5 pt-4 pb-4 backdrop-blur sm:px-6">
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <p className="text-2sm text-ink-soft tabular-nums">
                    Pedido #{p.numero} · {hace(p.created_at)}
                  </p>
                  <h2 className="truncate text-lg leading-snug font-semibold">{clienteDe(p)}</h2>
                </div>
                {!soloLectura && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon" aria-label="Más opciones">
                        <MoreHorizontal className="size-5" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      {!TERMINADO(p.estado) && (
                        <DropdownMenuItem onClick={() => onEditar(p)}>
                          <Pencil /> Cambiar productos o entrega
                        </DropdownMenuItem>
                      )}
                      {p.estado !== 'cancelado' && (
                        <DropdownMenuItem onClick={cancelar}>
                          <X /> Cancelar el pedido
                        </DropdownMenuItem>
                      )}
                      {gestion && (
                        <DropdownMenuItem className="text-rojo" onClick={borrar}>
                          <Trash2 /> Borrar
                        </DropdownMenuItem>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
                <Button variant="ghost" size="icon" aria-label="Cerrar" onClick={onCerrar}>
                  <X className="size-5" />
                </Button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Estado tono={TONO_ESTADO[p.estado]}>{nombreEstadoDe(p)}</Estado>
                {p.revisar_motivo && p.estado === 'nuevo' && <span className="text-2sm text-ambar">· {p.revisar_motivo}</span>}
              </div>
              {!soloLectura && (
                <div className="flex flex-wrap items-center gap-2">
                  {/* El paso que sigue, grande: es lo que más se toca */}
                  {sig && (
                    <Button size="lg" className="min-w-0 flex-1" onClick={() => onMover(p, sig.estado)} data-siguiente-estado={sig.estado}>
                      {sig.accion}
                    </Button>
                  )}
                  {/* CV-199: en vez del desplegable "Mover a", volver un paso (o reabrir si se canceló) */}
                  {atras && (
                    <Button variant="outline" size="lg" onClick={() => onMover(p, atras)} data-volver-estado={atras} title={p.estado === 'cancelado' ? 'Reabrir el pedido' : `Volver a ${NOMBRE_ESTADO[atras]}`}>
                      <ArrowLeft /> {p.estado === 'cancelado' ? 'Reabrir' : NOMBRE_ESTADO[atras]}
                    </Button>
                  )}
                </div>
              )}
              {p.estado === 'cancelado' && p.cancelado_motivo && <p className="text-2sm text-ink-soft">Motivo: {p.cancelado_motivo}</p>}
              <div className="flex flex-wrap items-center gap-1.5" data-acciones-pedido>
                {/* CV-199: imprimir, a la vista (antes estaba escondido en "⋯") */}
                {!soloLectura && (
                  <>
                    <Button variant="outline" size="sm" onClick={() => imprimir(false)} data-imprimir-comanda>
                      <Printer /> Comanda
                    </Button>
                    <Button variant="outline" size="sm" onClick={() => imprimir(true)} data-imprimir-ticket>
                      <Printer /> Ticket
                    </Button>
                  </>
                )}
                {charla && (
                  <Button variant="outline" size="sm" asChild>
                    <Link to={charla}>
                      <MessagesSquare /> Ir a la charla
                    </Link>
                  </Button>
                )}
                {!soloLectura && (
                  <Button variant="outline" size="sm" disabled={!!enviando} onClick={() => avisarCliente('comprobante')} data-mandar-comprobante>
                    <Receipt /> {enviando === 'comprobante' ? 'Mandando…' : 'Mandar comprobante'}
                  </Button>
                )}
                {!soloLectura && conAviso && (
                  <Button variant="ghost" size="sm" disabled={!!enviando} onClick={() => avisarCliente('estado')} data-reenviar-aviso>
                    <RotateCw /> {enviando === 'estado' ? 'Mandando…' : 'Reenviar aviso'}
                  </Button>
                )}
              </div>
            </header>

            <Bloque titulo="Qué lleva">
              <ul className="flex flex-col" data-ficha-renglones>
                {p.items.map((i) => (
                  <li key={i.id ?? i.nombre} className="flex items-baseline gap-3 py-1.5">
                    <span className="w-8 shrink-0 text-sm font-semibold tabular-nums">{Number(i.cantidad).toLocaleString('es-AR')}×</span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm">{i.nombre}</span>
                      {(i.opciones?.length ?? 0) > 0 && <span className="block text-2sm text-ink-soft">{i.opciones!.map((o) => o.opcion).join(', ')}</span>}
                      {i.nota && <span className="block text-2sm text-ink-soft">{i.nota}</span>}
                    </span>
                    <span className="shrink-0 text-sm tabular-nums">{monto(i.precio * i.cantidad, p.moneda)}</span>
                  </li>
                ))}
              </ul>
              <dl className="flex flex-col gap-1 border-t border-line-soft pt-2.5 text-sm">
                {(p.costo_envio > 0 || p.descuento > 0) && (
                  <div className="flex justify-between text-ink-soft">
                    <dt>Subtotal</dt>
                    <dd className="tabular-nums">{monto(p.subtotal, p.moneda)}</dd>
                  </div>
                )}
                {p.costo_envio > 0 && (
                  <div className="flex justify-between text-ink-soft">
                    <dt>Envío</dt>
                    <dd className="tabular-nums">{monto(p.costo_envio, p.moneda)}</dd>
                  </div>
                )}
                {/* CV-186: el cupón, aparte del resto del descuento (una gift card, por ejemplo) */}
                {p.cupon_codigo && Number(p.cupon_descuento) > 0 && (
                  <div className="flex justify-between text-verde" data-ficha-cupon>
                    <dt>Cupón {p.cupon_codigo}</dt>
                    <dd className="tabular-nums">−{monto(Number(p.cupon_descuento), p.moneda)}</dd>
                  </div>
                )}
                {/* CV-210: las promos que se aplicaron solas */}
                {(p.promos ?? []).map((x) => (
                  <div key={x.id} className="flex justify-between text-verde" data-ficha-promo>
                    <dt>{x.nombre}</dt>
                    <dd className="tabular-nums">−{monto(Number(x.descuento), p.moneda)}</dd>
                  </div>
                ))}
                {p.descuento - Number(p.cupon_descuento ?? 0) - Number(p.promo_descuento ?? 0) > 0 && (
                  <div className="flex justify-between text-ink-soft">
                    <dt>Descuento</dt>
                    <dd className="tabular-nums">−{monto(p.descuento - Number(p.cupon_descuento ?? 0) - Number(p.promo_descuento ?? 0), p.moneda)}</dd>
                  </div>
                )}
                <div className="flex justify-between text-base font-semibold">
                  <dt>Total</dt>
                  <dd className="tabular-nums" data-ficha-total>
                    {monto(p.total, p.moneda)}
                  </dd>
                </div>
              </dl>
            </Bloque>

            <Bloque titulo="Entrega">
              <p className="flex items-center gap-2 text-sm">
                <IconoEntrega className="size-4 text-ink-soft" /> {p.entrega === 'retiro' ? 'Retira en el local' : p.entrega === 'mesa' ? (p.mesa?.name ?? 'Mesa') : NOMBRE_ENTREGA[p.entrega]}
                {p.zona_envio && <span className="text-ink-soft">· zona {p.zona_envio}</span>}
              </p>
              {p.direccion && (
                <>
                  <a href={linkMapa(lugarDeEnvio(p.direccion))} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 text-sm hover:underline">
                    <MapPin className="size-4 text-ink-soft" /> {p.direccion}
                  </a>
                  {/* CV-207: para el que reparte, dónde queda (el mapa de Google sin clave; tocándolo se abre en Maps) */}
                  <iframe title={`Mapa de ${p.direccion}`} src={mapaEmbebido(lugarDeEnvio(p.direccion))} loading="lazy" referrerPolicy="no-referrer-when-downgrade" className="h-40 w-full rounded-lg border border-borde-suave" data-mapa-envio />
                </>
              )}
              <HorarioDelPedido p={p} soloLectura={soloLectura} onCambio={onCambio} />
            </Bloque>

            <Bloque titulo="Pago">
              <div className="flex items-center justify-between gap-4">
                <p className="text-sm">{p.pago_forma ? NOMBRE_PAGO[p.pago_forma] : 'Forma de pago sin anotar'}</p>
                <label className="flex items-center gap-2 text-2sm text-ink-soft">
                  {p.pagado ? 'Pagó' : 'No pagó todavía'}
                  <Switch checked={p.pagado} disabled={soloLectura} onCheckedChange={marcarPagado} aria-label="Ya pagó" />
                </label>
              </div>
            </Bloque>

            <Bloque titulo="Cliente">
              {p.contact ? (
                <Link to={`/crm/contactos/${p.contact.id}`} className="text-sm font-medium hover:underline">
                  {p.contact.name || 'Sin nombre'}
                </Link>
              ) : (
                <p className="text-sm">{p.cliente_nombre || 'Sin nombre'}</p>
              )}
              {(p.contact?.phone || p.cliente_telefono) && (
                <a href={`tel:${p.contact?.phone || p.cliente_telefono}`} className="flex items-center gap-2 text-sm text-ink-soft tabular-nums hover:text-ink">
                  <Phone className="size-4" /> {p.contact?.phone || p.cliente_telefono}
                </a>
              )}
              <p className="text-2sm text-ink-soft">
                Vino por {NOMBRE_ORIGEN[p.origen].toLowerCase()}
                {p.tomado_por === 'agente' ? ' · lo tomó el agente' : p.tomado_por === 'web' ? ' · lo hizo desde la web' : ''}
              </p>
            </Bloque>

            <Bloque titulo="Seguimiento del cliente">
              <LinkDelCliente p={p} />
            </Bloque>

            <Bloque titulo="Historial">
              <HistorialDelPedido p={p} />
            </Bloque>

            {p.notas && (
              <Bloque titulo="Nota del equipo">
                <p className="text-sm whitespace-pre-line">{p.notas}</p>
              </Bloque>
            )}
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
