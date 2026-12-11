/**
 * CV-170 · el link del cliente para seguir su pedido (/pedido/:token), sin
 * login: en qué paso va, qué lleva y cuánto es. Se actualiza solo cada 30
 * segundos mientras no se entregó.
 */
import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Check, Copy, MapPin, Store, Truck, UtensilsCrossed } from '@/components/iconos';
import { pedidoPublicoApi, type EmpresaPublica, type PedidoPublico } from '@/lib/crm-api';
import { colores } from '@/lib/color-marca';
import { cuando, monto } from '@/lib/formato';
import { usarIconoDelNegocio } from '@/lib/icono-del-negocio';
import { cn } from '@/lib/utils';
import { CargandoOError, MarcaDelNegocio, Pagina } from './publica';

const TITULO: Record<PedidoPublico['estado'], string> = {
  nuevo: 'Recibimos tu pedido',
  confirmado: 'Tu pedido está confirmado',
  preparando: 'Estamos preparando tu pedido',
  listo: 'Tu pedido está listo',
  en_camino: 'Tu pedido va en camino',
  entregado: 'Pedido entregado',
  cancelado: 'Este pedido se canceló',
};

export function PedidoPublicoPage() {
  const { token = '' } = useParams<{ token: string }>();
  const [d, setD] = useState<{ empresa: EmpresaPublica; pedido: PedidoPublico } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiado, setCopiado] = useState(false);

  useEffect(() => {
    let vivo = true;
    const cargar = () =>
      pedidoPublicoApi
        .ver(token)
        .then((x) => {
          if (!vivo) return;
          setD(x);
          document.title = `Tu pedido · ${x.empresa.nombre}`;
          usarIconoDelNegocio(x.empresa.logo_url);
        })
        .catch((e) => vivo && setError((e as Error).message));
    void cargar();
    const t = window.setInterval(() => {
      if (document.visibilityState === 'visible') void cargar();
    }, 30_000);
    return () => {
      vivo = false;
      window.clearInterval(t);
    };
  }, [token]);

  if (!d) return <CargandoOError error={error} />;
  const { empresa: e, pedido: p } = d;
  const marca = colores(e.color);
  const cancelado = p.estado === 'cancelado';
  const actual = p.estado === 'nuevo' ? -1 : p.pasos.findIndex((x) => x.id === p.estado);
  const IconoEntrega = p.entrega === 'envio' ? Truck : p.entrega === 'mesa' ? UtensilsCrossed : Store;
  const titulo = p.estado === 'listo' ? p.pasos.find((x) => x.id === 'listo')?.nombre ?? TITULO.listo : TITULO[p.estado];

  return (
    <Pagina>
      <MarcaDelNegocio e={e} />
      <section className="animar-entrada flex flex-col gap-5 rounded-2xl border border-line-soft bg-sheet p-6 shadow-apoyado" data-pedido-publico={p.estado}>
        <div className="flex flex-col gap-1">
          <p className="text-2sm text-ink-soft">{p.nombre ? `${p.nombre}, este es tu pedido #${p.numero}` : `Pedido #${p.numero}`}</p>
          <h1 className={cn('text-2xl leading-tight font-semibold tracking-[-0.01em]', cancelado && 'text-rojo')}>{titulo}</h1>
          {p.para_cuando && !cancelado && p.estado !== 'entregado' && <p className="text-base text-ink-soft">Para {cuando(p.para_cuando)}</p>}
        </div>

        {!cancelado && (
          <ol className="flex flex-col gap-0" aria-label="Cómo va tu pedido">
            {p.pasos.map((x, i) => {
              const hecho = i <= actual;
              const ahora = i === actual;
              return (
                <li key={x.id} className="flex gap-3">
                  <div className="flex flex-col items-center">
                    <span
                      className={cn('flex size-6 shrink-0 items-center justify-center rounded-full border-2', hecho ? 'border-transparent' : 'border-line-strong bg-sheet')}
                      style={hecho ? { background: marca.fondo, color: marca.texto } : undefined}
                    >
                      {hecho && <Check className="size-3.5" />}
                    </span>
                    {i < p.pasos.length - 1 && <span className={cn('w-0.5 flex-1', i < actual ? 'bg-ink/30' : 'bg-line-soft')} style={{ minHeight: '1.25rem' }} />}
                  </div>
                  <p className={cn('pb-4 text-base', ahora ? 'font-semibold text-ink' : hecho ? 'text-ink' : 'text-ink-faint')}>{x.nombre}</p>
                </li>
              );
            })}
          </ol>
        )}

        <div className="flex flex-col gap-1.5 border-t border-line-soft pt-4 text-base">
          <p className="flex items-center gap-2">
            <IconoEntrega className="size-4 text-ink-soft" />
            {p.entrega === 'envio' ? 'Envío a domicilio' : p.entrega === 'mesa' ? 'En la mesa' : `Retirás en ${e.nombre}`}
          </p>
          {p.direccion && (
            <p className="flex items-center gap-2 text-ink-soft">
              <MapPin className="size-4" /> {p.direccion}
            </p>
          )}
        </div>

        <div className="flex flex-col gap-2 border-t border-line-soft pt-4">
          <ul className="flex flex-col gap-1.5">
            {p.items.map((i, k) => (
              <li key={k} className="flex items-baseline gap-3 text-base">
                <span className="w-8 shrink-0 font-semibold tabular-nums">{Number(i.cantidad).toLocaleString('es-AR')}×</span>
                <span className="min-w-0 flex-1">
                  {i.nombre}
                  {(i.opciones?.length ?? 0) > 0 && <span className="block text-2sm text-ink-soft">{i.opciones!.join(', ')}</span>}
                  {i.nota && <span className="block text-2sm text-ink-soft">{i.nota}</span>}
                </span>
                <span className="shrink-0 tabular-nums">{monto(i.precio * i.cantidad, p.moneda)}</span>
              </li>
            ))}
          </ul>
          {p.costo_envio > 0 && (
            <p className="flex justify-between text-2sm text-ink-soft">
              <span>Envío</span>
              <span className="tabular-nums">{monto(p.costo_envio, p.moneda)}</span>
            </p>
          )}
          {p.descuento > 0 && (
            <p className="flex justify-between text-2sm text-ink-soft">
              <span>Descuento</span>
              <span className="tabular-nums">−{monto(p.descuento, p.moneda)}</span>
            </p>
          )}
          <p className="flex justify-between text-lg font-semibold">
            <span>Total</span>
            <span className="tabular-nums">{monto(p.total, p.moneda)}</span>
          </p>
          {p.pagado && <p className="text-2sm font-medium text-verde">Ya está pagado.</p>}
        </div>

        {p.alias && !cancelado && (
          <div className="flex flex-col gap-2 rounded-xl bg-paper-2 p-4" data-alias-pedido>
            <p className="text-base">Para pagar por transferencia, el alias es:</p>
            <button
              type="button"
              onClick={() =>
                void navigator.clipboard?.writeText(p.alias!).then(() => {
                  setCopiado(true);
                  window.setTimeout(() => setCopiado(false), 2000);
                })
              }
              className="inline-flex h-11 items-center justify-between gap-3 rounded-xl border border-line-strong bg-sheet px-4 text-base font-semibold"
            >
              {p.alias}
              <span className="inline-flex items-center gap-1 text-2sm font-medium text-ink-soft">{copiado ? <><Check className="size-4" /> Copiado</> : <><Copy className="size-4" /> Copiar</>}</span>
            </button>
          </div>
        )}
      </section>
    </Pagina>
  );
}
