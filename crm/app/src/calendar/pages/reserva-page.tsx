/**
 * Link del cliente para ver o cancelar su reserva de mesa (/reserva/:token).
 * Sin login (T2, Bloque 12).
 */
import { formatoNegocio } from '@/lib/zona-negocio';
import { useEffect, useState } from 'react';
import { CalendarX2, Loader2, Users } from '@/components/iconos';
import { Link, useParams } from 'react-router-dom';
import { reservasPublicasApi } from '@/lib/crm-api';
import { colores } from '@/lib/color-marca';
import { plural } from '@/lib/formato';
import { rutaReserva } from '@/lib/pagina-propia';
import { CargandoOError, MarcaDelNegocio, Pagina } from './publica';
import { usarIconoDelNegocio } from '@/lib/icono-del-negocio';

type Datos = Awaited<ReturnType<typeof reservasPublicasApi.ver>>;

const dfLargo = formatoNegocio('es-AR', { weekday: 'long', day: 'numeric', month: 'long' });
// 14/10: en la hora del negocio, aunque el cliente la abra desde otro país
const dfHora = formatoNegocio('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false });

const ESTADO: Record<string, string> = {
  confirmed: 'Confirmada',
  requested: 'Esperando confirmación',
  in_progress: 'En curso',
  cancelled: 'Cancelada',
  completed: 'Ya vinieron',
  no_show: 'No vinieron',
};

export function ReservaPublicaPage() {
  const { token = '' } = useParams<{ token: string }>();
  const [d, setD] = useState<Datos | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmando, setConfirmando] = useState(false);
  const [cancelando, setCancelando] = useState(false);

  function cargar() {
    reservasPublicasApi
      .ver(token)
      .then((x) => {
        setD(x);
        document.title = `Tu reserva · ${x.empresa.nombre}`;
        usarIconoDelNegocio(x.empresa.logo_url);
      })
      .catch((e) => setError((e as Error).message));
  }
  useEffect(cargar, [token]);

  if (!d) return <CargandoOError error={error} />;
  const { empresa: e, reserva: r } = d;
  const inicio = new Date(r.inicio);
  const cancelada = r.estado === 'cancelled';
  const marca = colores(e.color);

  return (
    <Pagina>
      <MarcaDelNegocio e={e} />
      <section className="flex flex-col gap-4 rounded-2xl border border-line-soft bg-sheet p-6" data-reserva-publica>
        <p className="text-2sm text-ink-soft">
          {r.nombre ? `${r.nombre}, esta es tu reserva` : 'Tu reserva'} · <span className={cancelada ? 'text-rojo' : 'text-ink'}>{ESTADO[r.estado] ?? 'Reserva'}</span>
        </p>
        <h1 className={`text-2xl leading-tight font-semibold tracking-[-0.01em] first-letter:uppercase ${cancelada ? 'text-ink-faint line-through' : ''}`}>
          {dfLargo.format(inicio)}, {dfHora.format(inicio)}
        </h1>
        <p className="flex items-center gap-2 text-base text-ink-soft">
          <Users className="size-4" /> Mesa para {plural(r.personas, 'persona', 'personas')}
          {r.zona ? ` · ${r.zona}` : ''}
        </p>

        {r.puede_cancelar &&
          (confirmando ? (
            <div className="flex flex-col gap-3 rounded-xl bg-paper-2 p-4">
              <p className="text-base">¿Seguro que querés cancelarla? La mesa queda libre para otra persona.</p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={cancelando}
                  onClick={async () => {
                    setCancelando(true);
                    try {
                      await reservasPublicasApi.cancelar(token);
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
                  {cancelando && <Loader2 className="size-4 animate-spin" />} Sí, cancelar la reserva
                </button>
                <button type="button" onClick={() => setConfirmando(false)} className="h-11 rounded-xl px-4 text-base font-medium hover:bg-paper-3">
                  No, la mantengo
                </button>
              </div>
            </div>
          ) : (
            <button type="button" onClick={() => setConfirmando(true)} className="inline-flex h-11 items-center gap-2 self-start rounded-xl border border-line-strong px-4 text-base font-medium hover:bg-paper-2">
              <CalendarX2 className="size-4" /> No podemos ir, cancelar
            </button>
          ))}

        {cancelada && (
          <Link to={rutaReserva(e.slug)} className="inline-flex h-11 items-center self-start rounded-xl px-4 text-base font-medium" style={{ background: marca.fondo, color: marca.texto }}>
            Hacer otra reserva
          </Link>
        )}
        {error && <p className="text-2sm text-rojo">{error}</p>}
      </section>
    </Pagina>
  );
}
