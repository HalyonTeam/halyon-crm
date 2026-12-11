/**
 * Link del cliente para ver o cancelar su turno (/turno/:token). Sin login.
 */
import { formatoNegocio } from '@/lib/zona-negocio';
import { useEffect, useState } from 'react';
import { CalendarX2, Loader2 } from '@/components/iconos';
import { Link, useParams } from 'react-router-dom';
import { turnosPublicosApi } from '@/lib/crm-api';
import { HalyonFirma } from '@/components/brand';
import { colores } from '@/lib/color-marca';
import { rutaReserva } from '@/lib/pagina-propia';
import { usarIconoDelNegocio } from '@/lib/icono-del-negocio';

type Datos = Awaited<ReturnType<typeof turnosPublicosApi.ver>>;

const dfLargo = formatoNegocio('es-AR', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
});
const dfHora = formatoNegocio('es-AR', {
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

const ESTADO: Record<string, string> = {
  confirmed: 'Confirmado',
  pending_confirmation: 'Esperando confirmación',
  requested: 'Esperando confirmación',
  cancelled: 'Cancelado',
  completed: 'Ya viniste',
  no_show: 'No viniste',
};

export function TurnoPublicoPage() {
  const { token = '' } = useParams<{ token: string }>();
  const [d, setD] = useState<Datos | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmando, setConfirmando] = useState(false);
  const [cancelando, setCancelando] = useState(false);

  function cargar() {
    turnosPublicosApi
      .ver(token)
      .then((x) => {
        setD(x);
        document.title = `${x.turno.clase ? 'Tu clase' : 'Tu turno'} · ${x.empresa.nombre}`;
        usarIconoDelNegocio(x.empresa.logo_url);
      })
      .catch((e) => setError((e as Error).message));
  }
  useEffect(cargar, [token]);

  if (!d) {
    return (
      <main className="flex min-h-dvh flex-col items-center justify-center gap-6 bg-paper px-6 text-center">
        {error ? (
          <>
            <p className="max-w-sm text-base text-ink-soft">{error}</p>
            <HalyonFirma className="text-center" />
          </>
        ) : (
          <Loader2
            className="size-6 animate-spin text-ink-faint"
            aria-label="Cargando"
          />
        )}
      </main>
    );
  }

  const { empresa: e, turno: t } = d;
  const inicio = new Date(t.inicio);
  const cancelado = t.estado === 'cancelled';
  const marca = colores(e.color);

  return (
    <main className="min-h-dvh bg-paper">
      <div className="mx-auto flex max-w-[560px] flex-col gap-8 px-5 pt-10 pb-12 sm:pt-16">
        <header className="flex items-center gap-3">
          {e.logo_url ? (
            <img
              src={e.logo_url}
              alt=""
              className="size-12 rounded-2xl border border-line-soft bg-sheet object-contain"
            />
          ) : (
            <span
              className="flex size-12 items-center justify-center rounded-2xl text-lg font-semibold"
              style={{ background: marca.fondo, color: marca.texto }}
            >
              {e.nombre.charAt(0)}
            </span>
          )}
          <p className="text-lg font-semibold">{e.nombre}</p>
        </header>

        {/* Tanda 2 (10/10): como un ticket. Arriba el día y la hora sobre el color del negocio
            (con luz y sombra, como la tarjeta de fidelidad); abajo, lo que se puede hacer */}
        <section className="flex flex-col overflow-hidden rounded-[28px] bg-panel shadow-[0_0_0_1px_rgb(20_20_15/0.05),0_2px_6px_rgb(20_20_15/0.05),0_30px_60px_-28px_rgb(20_20_15/0.3)]">
          <div
            className="flex flex-col gap-2 px-6 pt-6 pb-7"
            style={
              cancelado
                ? undefined
                : { background: `radial-gradient(120% 90% at 0% 0%, rgb(255 255 255 / 0.22), transparent 55%), linear-gradient(150deg, color-mix(in oklab, ${marca.fondo} 88%, white) 0%, ${marca.fondo} 45%, color-mix(in oklab, ${marca.fondo} 72%, black) 100%)`, color: marca.texto }
            }
          >
          <p className={cancelado ? 'text-2sm text-ink-soft' : 'text-2sm opacity-80'}>
            {/* CV-67: a un alumno se le habla de su clase y de su lugar */}
            {t.nombre ? `${t.nombre}, ${t.clase ? 'esta es tu clase' : 'este es tu turno'}` : t.clase ? 'Tu clase' : 'Tu turno'} ·{' '}
            <span className={cancelado ? 'text-rojo' : 'font-semibold'}>
              {ESTADO[t.estado] ?? (t.clase ? 'Clase' : 'Turno')}
            </span>
          </p>
          <h1
            className={`text-[1.75rem] leading-tight font-semibold tracking-[-0.02em] first-letter:uppercase ${cancelado ? 'text-ink-faint line-through' : ''}`}
          >
            {dfLargo.format(inicio)}, {dfHora.format(inicio)}
          </h1>
          <p className={cancelado ? 'text-base text-ink-soft' : 'text-base opacity-85'}>
            {t.servicio}
            {t.con ? ` con ${t.con}` : ''}
          </p>
          </div>
          <div className="flex flex-col gap-4 p-6 empty:hidden">

          {t.puede_cancelar &&
            (confirmando ? (
              <div className="flex flex-col gap-3 rounded-xl bg-paper-2 p-4">
                <p className="text-base">
                  {t.clase
                    ? '¿Seguro que no venís? Tu lugar queda libre para otra persona.'
                    : '¿Seguro que querés cancelarlo? El horario queda libre para otra persona.'}
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={cancelando}
                    onClick={async () => {
                      setCancelando(true);
                      try {
                        await turnosPublicosApi.cancelar(token);
                        setConfirmando(false);
                        cargar();
                      } catch (err) {
                        setError((err as Error).message);
                      } finally {
                        setCancelando(false);
                      }
                    }}
                    className="inline-flex h-11 items-center gap-2 rounded-xl bg-rojo px-4 text-base font-medium text-white disabled:opacity-60"
                  >
                    {cancelando && <Loader2 className="size-4 animate-spin" />}{' '}
                    {t.clase ? 'Sí, liberar mi lugar' : 'Sí, cancelar el turno'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmando(false)}
                    className="h-11 rounded-xl px-4 text-base font-medium hover:bg-paper-3"
                  >
                    No, lo mantengo
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmando(true)}
                className="inline-flex h-11 items-center gap-2 self-start rounded-full border border-borde-fuerte px-5 text-base font-medium transition-[background-color,scale] hover:bg-caja active:scale-[0.97]"
              >
                <CalendarX2 className="size-4" /> {t.clase ? 'No puedo ir, liberar mi lugar' : 'No puedo ir, cancelar'}
              </button>
            ))}

          {cancelado && (
            <Link
              to={rutaReserva(e.slug)}
              className="inline-flex h-11 items-center self-start rounded-full px-5 text-base font-medium transition-[scale] active:scale-[0.97]"
              style={{ background: marca.fondo, color: marca.texto }}
            >
              {t.clase ? 'Anotarme a otra clase' : 'Sacar otro turno'}
            </Link>
          )}
          {error && <p className="text-2sm text-rojo">{error}</p>}
          </div>
        </section>

        <HalyonFirma />
      </div>
    </main>
  );
}
