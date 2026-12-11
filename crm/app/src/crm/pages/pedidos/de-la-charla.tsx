/**
 * CV-170 · en la ficha del costado del chat: los pedidos de ese cliente y
 * "Cargar pedido" con el cliente y la charla ya puestos (así los avisos le
 * llegan por ahí).
 *
 * CV-191 (12/10, Maxi): con Pedidos, la ficha se arma para pedidos: arriba el
 * pedido en curso con su estado y el botón del paso que sigue; abajo los
 * últimos con "Repetir", y sus sellos o puntos si tiene la tarjeta.
 */
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { Estado } from '@/components/halyon/piezas';
import { ArrowRight, Banknote, Plus, RotateCcw, Stamp } from '@/components/iconos';
import { textoSaldo } from '@/crm/pages/contacts/cuenta-del-cliente';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { useWorkspace } from '@/crm/hooks/use-workspace';
import { nombreEstadoDe, resumenItems, siguiente, TERMINADO, TONO_ESTADO } from '@/crm/lib/pedidos';
import { cuentaCorrienteApi, fidelidadApi, pedidosApi, type ApiPedido, type OrigenPedido, type TarjetaFidelidad } from '@/lib/crm-api';
import { diaRelativo, monto } from '@/lib/formato';
import { useAlCambiar } from '@/lib/tiempo-real';
import { VentanaPedido } from './nuevo';

/** Los últimos que se piden: alcanza para el que está en curso y tres anteriores. */
const CUANTOS = 6;

export function PedidosDeLaCharla({
  contacto,
  conversacionId,
  canal,
  soloLectura,
}: {
  contacto: { id: string; name: string | null; phone: string | null } | null;
  conversacionId: string;
  canal: string;
  soloLectura: boolean;
}) {
  const { workspace } = useWorkspace();
  const config = workspace?.pedidos;
  const [pedidos, setPedidos] = useState<ApiPedido[] | null>(null);
  const [tarjeta, setTarjeta] = useState<{ tarjeta: TarjetaFidelidad | null; tipo: 'sellos' | 'puntos'; meta: number } | null>(null);
  const [ventana, setVentana] = useState<{ repetir: ApiPedido | null } | null>(null);
  const [moviendo, setMoviendo] = useState(false);

  const cargar = useCallback(() => {
    if (!contacto?.id || !config?.usar) return setPedidos([]);
    pedidosApi
      .list({ contact_id: contacto.id, limite: CUANTOS })
      .then((r) => setPedidos(r.pedidos))
      .catch(() => setPedidos([]));
  }, [contacto?.id, config?.usar]);
  useEffect(cargar, [cargar]);
  useAlCambiar(['pedidos'], cargar);

  // CV-189: su cuenta corriente (si compra a cuenta)
  const [cuenta, setCuenta] = useState<{ saldo: number; limite: number | null } | null>(null);
  useEffect(() => {
    setCuenta(null);
    if (!contacto?.id || !config?.usar) return;
    cuentaCorrienteApi
      .ver(contacto.id)
      .then((r) => (r.habilitada || r.saldo !== 0) && setCuenta({ saldo: r.saldo, limite: r.limite }))
      .catch(() => setCuenta(null));
  }, [contacto?.id, config?.usar]);

  // Sus sellos o puntos, si el negocio usa la tarjeta de fidelidad
  useEffect(() => {
    setTarjeta(null);
    if (!contacto?.id || !config?.usar || !workspace?.fidelidad) return;
    fidelidadApi
      .cliente(contacto.id)
      .then((r) => setTarjeta(r.config.activa ? { tarjeta: r.tarjeta, tipo: r.config.tipo, meta: r.config.meta } : null))
      .catch(() => setTarjeta(null));
  }, [contacto?.id, config?.usar, workspace?.fidelidad]);

  if (!config?.usar) return null;
  const origen: OrigenPedido = canal === 'whatsapp' || canal === 'instagram' || canal === 'facebook' ? canal : 'otro';
  const enCurso = (pedidos ?? []).find((p) => !TERMINADO(p.estado)) ?? null;
  const anteriores = (pedidos ?? []).filter((p) => p !== enCurso).slice(0, 3);
  const paso = enCurso ? siguiente(enCurso) : null;

  async function avanzar(p: ApiPedido, estado: ApiPedido['estado']) {
    setMoviendo(true);
    try {
      const r = await pedidosApi.estado(p.id, estado);
      setPedidos((xs) => (xs ?? []).map((x) => (x.id === p.id ? r.pedido : x)));
      toast.success(`#${p.numero}: ${nombreEstadoDe(r.pedido)}${r.aviso?.enviado ? ' · le avisamos al cliente' : ''}`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setMoviendo(false);
    }
  }

  return (
    <section className="flex flex-col gap-3 px-4 pt-5" data-pedidos-charla>
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-2sm font-semibold">Pedidos</h3>
        {!soloLectura && (
          <Button size="sm" variant="ghost" onClick={() => setVentana({ repetir: null })} data-cargar-pedido>
            <Plus /> Cargar pedido
          </Button>
        )}
      </div>

      {/* El pedido en curso, con el botón del paso que sigue (como en la ficha del pedido) */}
      {enCurso && (
        <div className="flex flex-col gap-2.5 rounded-xl border border-borde-suave bg-panel p-3 shadow-apoyado" data-pedido-en-curso={enCurso.id}>
          <Link to={`/crm/pedidos?pedido=${enCurso.id}`} className="flex flex-col gap-1 rounded-md transition-opacity hover:opacity-80">
            <span className="flex items-baseline justify-between gap-2 text-sm">
              <span className="font-semibold tabular-nums">#{enCurso.numero}</span>
              <span className="font-medium tabular-nums">{monto(enCurso.total, enCurso.moneda)}</span>
            </span>
            <span className="truncate text-2sm text-ink-soft">{resumenItems(enCurso.items, 3)}</span>
            <span className="flex flex-wrap items-center gap-1.5">
              <Estado tono={TONO_ESTADO[enCurso.estado]} className="text-2xs">
                {nombreEstadoDe(enCurso)}
              </Estado>
              {enCurso.para_cuando && <span className="text-2xs text-ink-soft">Para {diaRelativo(enCurso.para_cuando)}</span>}
            </span>
          </Link>
          {paso && !soloLectura && (
            <Button size="sm" className="w-full" disabled={moviendo} onClick={() => void avanzar(enCurso, paso.estado)} data-pedido-paso={paso.estado}>
              {paso.accion} <ArrowRight />
            </Button>
          )}
        </div>
      )}

      {pedidos === null ? null : !pedidos.length ? (
        <p className="text-2sm text-ink-soft">Todavía no hizo pedidos.</p>
      ) : anteriores.length > 0 ? (
        <div className="flex flex-col gap-1">
          <p className="text-2xs font-medium text-ink-soft">{enCurso ? 'Anteriores' : 'Sus últimos pedidos'}</p>
          <ul className="flex flex-col">
            {anteriores.map((p) => (
              <li key={p.id} className="flex items-center gap-2 rounded-lg px-2 py-1.5 transition-colors hover:bg-caja">
                <Link to={`/crm/pedidos?pedido=${p.id}`} className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="flex items-baseline justify-between gap-2 text-sm">
                    <span className="font-medium tabular-nums">#{p.numero}</span>
                    <span className="tabular-nums">{monto(p.total, p.moneda)}</span>
                  </span>
                  <span className="truncate text-2xs text-ink-soft">
                    {diaRelativo(p.created_at)} · {resumenItems(p.items, 2)}
                  </span>
                </Link>
                {!soloLectura && p.estado !== 'cancelado' && (
                  <Button size="sm" variant="outline" onClick={() => setVentana({ repetir: p })} aria-label={`Repetir el pedido #${p.numero}`} data-repetir-pedido={p.id}>
                    <RotateCcw /> Repetir
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {/* CV-189: lo que debe en su cuenta corriente */}
      {cuenta && contacto && (
        <Link to={`/crm/contactos/${contacto.id}`} className="flex items-center gap-2.5 rounded-lg bg-caja px-3 py-2 text-2sm transition-colors hover:bg-caja-2" data-cuenta-charla>
          <Banknote className="size-4 shrink-0 text-ink-soft" />
          <span className="min-w-0 flex-1">
            <span className={cn('font-medium tabular-nums', cuenta.limite != null && cuenta.saldo > cuenta.limite && 'text-rojo')}>{textoSaldo(cuenta.saldo, workspace?.moneda ?? 'ARS')}</span>
            <span className="text-ink-soft"> en su cuenta{cuenta.limite != null ? ` · límite ${monto(cuenta.limite, workspace?.moneda ?? 'ARS')}` : ''}</span>
          </span>
        </Link>
      )}

      {/* Sus sellos o puntos (la tarjeta de fidelidad del negocio) */}
      {tarjeta && (
        <div className="flex items-center gap-2.5 rounded-lg bg-caja px-3 py-2 text-2sm" data-fidelidad-charla>
          <Stamp className="size-4 shrink-0 text-violeta" />
          <span className="min-w-0 flex-1">
            {tarjeta.tarjeta ? (
              tarjeta.tarjeta.premio_listo ? (
                <span className="font-medium text-verde">¡Tiene el premio listo para canjear!</span>
              ) : (
                <>
                  <span className="font-medium tabular-nums">
                    {tarjeta.tarjeta.saldo} de {tarjeta.meta} {tarjeta.tipo}
                  </span>
                  <span className="text-ink-soft"> · le faltan {tarjeta.tarjeta.faltan}</span>
                </>
              )
            ) : (
              <span className="text-ink-soft">Todavía no tiene {tarjeta.tipo}.</span>
            )}
          </span>
        </div>
      )}

      {config && (
        <VentanaPedido
          open={!!ventana}
          onOpenChange={(v) => !v && setVentana(null)}
          config={config}
          inicial={{ contacto, conversacion_id: conversacionId, origen, repetir: ventana?.repetir ?? null }}
          onGuardado={(p) => setPedidos((xs) => [p, ...(xs ?? [])].slice(0, CUANTOS))}
        />
      )}
    </section>
  );
}
