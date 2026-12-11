/**
 * La tarjeta de fidelidad del cliente (/tarjeta/:token) y la gift card que
 * le regalaron (/regalo/:token). Sin login: las ve quien tiene el link
 * (T4, Bloque 12).
 */
import { useEffect, useState } from 'react';
import { Gift, Wallet } from '@/components/iconos';
import { Link, useParams } from 'react-router-dom';
import { fidelidadPublicaApi, urlApi } from '@/lib/crm-api';
import { TarjetaFidelidad } from '@/components/halyon/tarjeta-fidelidad';
import { colores } from '@/lib/color-marca';
import { monto, plural } from '@/lib/formato';
import { CargandoOError, MarcaDelNegocio, Pagina } from './publica';
import { usarIconoDelNegocio } from '@/lib/icono-del-negocio';

type DatosTarjeta = Awaited<ReturnType<typeof fidelidadPublicaApi.tarjeta>>;
type DatosRegalo = Awaited<ReturnType<typeof fidelidadPublicaApi.regalo>>;

const dfFecha = new Intl.DateTimeFormat('es-AR', { day: 'numeric', month: 'long', year: 'numeric' });

export function TarjetaPublicaPage() {
  const { token = '' } = useParams<{ token: string }>();
  const [d, setD] = useState<DatosTarjeta | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fidelidadPublicaApi
      .tarjeta(token)
      .then((x) => {
        setD(x);
        document.title = `Tu tarjeta · ${x.empresa.nombre}`;
        usarIconoDelNegocio(x.empresa.logo_url);
      })
      .catch((e) => setError((e as Error).message));
  }, [token]);

  if (!d) return <CargandoOError error={error} />;
  const { empresa: e, tarjeta: t } = d;
  const marca = colores(e.color);
  return (
    <Pagina>
      <MarcaDelNegocio e={e} bajada="Tu tarjeta de fidelidad" />
      <TarjetaFidelidad negocio={e.nombre} nombre={t.nombre} tipo={t.tipo} saldo={t.saldo} meta={t.meta} premio={t.premio} color={e.color} logo={e.logo_url} persona="vos" />
      {/* T4: guardarla en el celular (aparece solo cuando Halyon tiene las cuentas de Google y Apple) */}
      {(t.wallet?.google || t.wallet?.apple) && (
        <div className="flex flex-col gap-2 sm:flex-row" data-wallet>
          {t.wallet?.google && (
            <a href={urlApi(t.wallet.google)} className="inline-flex h-12 flex-1 items-center justify-center gap-2 rounded-2xl bg-[#1f1f1f] px-5 text-base font-semibold text-white">
              <Wallet className="size-5" /> Agregar a Google Wallet
            </a>
          )}
          {t.wallet?.apple && (
            <a href={urlApi(t.wallet.apple)} className="inline-flex h-12 flex-1 items-center justify-center gap-2 rounded-2xl bg-black px-5 text-base font-semibold text-white">
              <Wallet className="size-5" /> Agregar a Apple Wallet
            </a>
          )}
        </div>
      )}
      <div className="flex flex-col gap-3">
        <p className="text-base text-ink-soft">
          {t.premio_listo ? 'Pedilo la próxima vez que vengas: te lo canjean en el momento.' : 'Cada vez que venís, suma sola. No hace falta que traigas nada.'}
          {t.canjes > 0 ? ` Ya canjeaste ${plural(t.canjes, 'premio', 'premios')}.` : ''}
        </p>
        {t.reservar && (
          <Link to={t.reservar} className="inline-flex h-12 items-center justify-center rounded-full px-5 text-base font-semibold transition-[scale] active:scale-[0.98]" style={{ background: marca.fondo, color: marca.texto }}>
            Reservar mi próxima visita
          </Link>
        )}
      </div>
    </Pagina>
  );
}

const ESTADO_REGALO: Record<string, string> = { activa: 'Lista para usar', usada: 'Ya se usó', vencida: 'Venció', anulada: 'Anulada' };

export function RegaloPublicoPage() {
  const { token = '' } = useParams<{ token: string }>();
  const [d, setD] = useState<DatosRegalo | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fidelidadPublicaApi
      .regalo(token)
      .then((x) => {
        setD(x);
        document.title = `Tu regalo · ${x.empresa.nombre}`;
        usarIconoDelNegocio(x.empresa.logo_url);
      })
      .catch((e) => setError((e as Error).message));
  }, [token]);

  if (!d) return <CargandoOError error={error} />;
  const { empresa: e, regalo: g } = d;
  const marca = colores(e.color);
  const activa = g.estado === 'activa';
  return (
    <Pagina>
      <MarcaDelNegocio e={e} bajada="Gift card" />
      {/* Tanda 2 (10/10): como la tarjeta de fidelidad, con luz y profundidad; el código, como un ticket */}
      <section className="flex flex-col overflow-hidden rounded-[28px] bg-panel shadow-[0_0_0_1px_rgb(20_20_15/0.05),0_2px_6px_rgb(20_20_15/0.05),0_30px_60px_-28px_rgb(20_20_15/0.35)]" data-regalo>
        <div
          className="relative isolate flex flex-col gap-2 overflow-hidden px-6 pt-6 pb-8"
          style={{ background: `radial-gradient(120% 90% at 0% 0%, rgb(255 255 255 / 0.24), transparent 55%), linear-gradient(150deg, color-mix(in oklab, ${marca.fondo} 88%, white) 0%, ${marca.fondo} 45%, color-mix(in oklab, ${marca.fondo} 72%, black) 100%)`, color: marca.texto }}
        >
          <span className="pointer-events-none absolute -end-12 -top-16 -z-10 size-48 rounded-full bg-current opacity-[0.08]" aria-hidden="true" />
          <span className="grid size-11 place-items-center rounded-2xl bg-current/15">
            <Gift className="size-6" strokeWidth={1.6} />
          </span>
          <p className="text-2sm opacity-80">{g.para ? `Para ${g.para}` : 'Para vos'}</p>
          <h1 className="text-[2.25rem] leading-none font-semibold tracking-[-0.03em]">{g.monto !== null ? monto(g.monto, g.moneda) : g.concepto}</h1>
          {g.de && <p className="text-2sm opacity-80">De parte de {g.de}</p>}
        </div>
        <div className="flex flex-col gap-4 px-6 py-5">
          {g.mensaje && <p className="text-base italic">“{g.mensaje}”</p>}
          <dl className="flex flex-col gap-2 text-base">
            <div className="flex items-baseline justify-between gap-3">
              <dt className="text-ink-soft">Código</dt>
              <dd className="rounded-lg border border-dashed border-borde-fuerte bg-caja px-2.5 py-1 font-mono text-lg font-semibold tracking-wide" data-codigo>
                {g.codigo}
              </dd>
            </div>
            {g.monto !== null && g.saldo !== g.monto && (
              <div className="flex items-baseline justify-between gap-3">
                <dt className="text-ink-soft">Te queda</dt>
                <dd className="font-semibold tabular-nums">{monto(g.saldo ?? 0, g.moneda)}</dd>
              </div>
            )}
            <div className="flex items-baseline justify-between gap-3">
              <dt className="text-ink-soft">Estado</dt>
              <dd className={activa ? 'font-medium text-verde' : 'text-ink-soft'}>{ESTADO_REGALO[g.estado]}</dd>
            </div>
            {g.vence && activa && (
              <div className="flex items-baseline justify-between gap-3">
                <dt className="text-ink-soft">Vence</dt>
                <dd>{dfFecha.format(new Date(g.vence))}</dd>
              </div>
            )}
          </dl>
          {activa && <p className="text-2sm text-ink-soft">Mostrá o decí este código cuando vengas.</p>}
          {activa && g.reservar && (
            <Link to={g.reservar} className="inline-flex h-12 items-center justify-center rounded-full px-5 text-base font-semibold transition-[scale] active:scale-[0.98]" style={{ background: marca.fondo, color: marca.texto }}>
              Reservar para usarla
            </Link>
          )}
        </div>
      </section>
    </Pagina>
  );
}
