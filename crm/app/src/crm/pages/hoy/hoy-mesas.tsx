/**
 * Hoy de un restaurante (04/10, maquetas hoy-mesas y 11-hoy-reservas-movil).
 * "El servicio de hoy" (almuerzo o cena) con sus números y la lista de
 * reservas, una acción por reserva según el momento (Confirmar, Llegó o Ver
 * reserva: M4); las mesas ocupadas por horario con el pico, la próxima
 * llegada y Pipo.
 */
import { TarjetaPasos } from './primeros-pasos';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarDays, ChevronRight, Grid3x3, Users } from '@/components/iconos';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Cifra, Cifras, Estado } from '@/components/halyon/piezas';
import { Segmentado } from '@/components/halyon/pestanas';
import { salonApi, type DatosHoy, type EstadoReserva, type ReservaMesa, type Salon } from '@/lib/crm-api';
import { hora, plural } from '@/lib/formato';
import { cn } from '@/lib/utils';
import { CajaPipo, Mas, TituloBloque } from './comun';
import { horaDeMinutos, minutosDe } from './tu-dia-util';

const linkReserva = (id: string) => `/crm/turnos?reserva=${id}`;
const nombreDe = (r: ReservaMesa) => r.a_nombre_de || r.nombre || 'Sin nombre';
const ESTADO_RESERVA: Partial<Record<EstadoReserva, { nombre: string; tono: 'verde' | 'ambar' | 'rojo' | 'gris' | 'violeta' }>> = {
  requested: { nombre: 'Pendiente', tono: 'ambar' },
  confirmed: { nombre: 'Confirmada', tono: 'verde' },
  in_progress: { nombre: 'En la mesa', tono: 'violeta' },
  completed: { nombre: 'Se fue', tono: 'gris' },
  no_show: { nombre: 'No vino', tono: 'rojo' },
};

function EstadoDeReserva({ r, corto = false }: { r: ReservaMesa; corto?: boolean }) {
  const e = ESTADO_RESERVA[r.estado];
  if (!e) return null;
  return <Estado tono={e.tono}>{corto && r.estado === 'requested' ? 'Para confirmar' : e.nombre}</Estado>;
}

/** Almuerzo o cena: cada franja del horario de ese día. */
type Servicio = { id: string; nombre: string; desde: number; hasta: number };
function serviciosDe(franjas: Array<[number, number]>): Servicio[] {
  return franjas.map(([a, b], i) => ({ id: String(i), nombre: a < 17 * 60 ? 'Almuerzo' : 'Cena', desde: a, hasta: b }));
}

/** Una sola acción por reserva, la que corresponde a este momento (M4). */
function AccionReserva({ r, ahora, onCambio, chico = false }: { r: ReservaMesa; ahora: number; onCambio: () => void; chico?: boolean }) {
  const [trabajando, setTrabajando] = useState(false);
  const inicio = new Date(r.inicio).getTime();
  const fin = new Date(r.fin).getTime();
  const cambiar = async (estado: EstadoReserva, texto: string) => {
    setTrabajando(true);
    try {
      const res = await salonApi.cambiar(r.id, { estado });
      toast.success(texto);
      if (res.confirmacion?.enviado) toast.success('Se lo confirmamos por WhatsApp, en su charla.');
      onCambio();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setTrabajando(false);
    }
  };
  const clase = cn('w-[5.75rem]', chico && 'h-7 text-2xs');
  if (r.estado === 'requested')
    return (
      <Button size="sm" className={clase} disabled={trabajando} onClick={() => cambiar('confirmed', 'Reserva confirmada')}>
        Confirmar
      </Button>
    );
  // Llegó: desde 20 minutos antes de la hora y mientras dure la reserva
  if (r.estado === 'confirmed' && ahora >= inicio - 20 * 60_000 && ahora < fin)
    return (
      <Button size="sm" className={clase} disabled={trabajando} onClick={() => cambiar('in_progress', 'Anotado: ya están en la mesa')}>
        Llegó
      </Button>
    );
  return (
    <Button asChild size="sm" variant="outline" className={clase}>
      <Link to={linkReserva(r.id)}>Ver reserva</Link>
    </Button>
  );
}

/** Las mesas ocupadas en cada media hora del servicio, con el pico en tinta. */
function GraficoMesas({ curva, total, alto = 150 }: { curva: Array<{ minuto: number; mesas: number }>; total: number; alto?: number }) {
  const max = Math.max(total, ...curva.map((c) => c.mesas), 1);
  const pico = curva.reduce((p, c) => (c.mesas > p ? c.mesas : p), 0);
  // Si el pico se repite, se marca el primero (como "Pico a las 13:30")
  const iPico = curva.findIndex((c) => c.mesas === pico);
  const marcas = [0, Math.round(max / 2), max];
  return (
    <figure className="flex flex-col gap-2" aria-label={`Mesas ocupadas por horario, el pico es de ${pico} de ${total}`}>
      <div className="flex gap-3">
        <div className="relative w-5 shrink-0 text-right text-2xs text-ink-soft tabular-nums" style={{ height: alto }} aria-hidden="true">
          {marcas.map((m) => (
            <span key={m} className="absolute right-0 -translate-y-1/2" style={{ top: `${100 - (m / max) * 100}%` }}>
              {m}
            </span>
          ))}
        </div>
        <div className="relative flex-1 border-b border-line" style={{ height: alto }}>
          {total > 0 && (
            <div className="absolute inset-x-0 top-0 border-t border-dashed border-line-strong" aria-hidden="true">
              <span className="absolute -top-4 right-0 text-2xs text-ink-soft">{plural(total, 'mesa', 'mesas')}</span>
            </div>
          )}
          <div className="absolute inset-0 flex items-end gap-1.5 px-1">
            {curva.map((c, i) => (
              <div key={c.minuto} className="relative flex h-full flex-1 flex-col justify-end">
                {c.mesas > 0 && <span className="mb-1 text-center text-2xs font-semibold tabular-nums">{c.mesas}</span>}
                <div className={cn('rounded-t-sm', i === iPico && pico > 0 ? 'bg-ink' : 'bg-paper-3')} style={{ height: `${Math.max(c.mesas ? 3 : 1.5, (c.mesas / max) * 100)}%` }} />
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="flex gap-3" aria-hidden="true">
        <div className="w-5 shrink-0" />
        <div className="flex flex-1 gap-1.5 px-1">
          {curva.map((c, i) => (
            <span key={c.minuto} className={cn('flex-1 text-center text-2xs text-ink-soft tabular-nums', curva.length > 6 && i % 2 === 1 && 'max-lg:invisible', curva.length > 9 && i % 2 === 1 && 'invisible')}>
              {horaDeMinutos(c.minuto)}
            </span>
          ))}
        </div>
      </div>
    </figure>
  );
}

function MesasLibres({ pico, total }: { pico: { minuto: number; mesas: number } | null; total: number }) {
  if (!pico || !total) return null;
  const libres = Math.max(0, total - pico.mesas);
  return (
    <Link to="/crm/turnos" className="flex items-center gap-4 rounded-md bg-paper-2/70 px-4 py-3 transition-colors hover:bg-paper-2">
      <Grid3x3 className="size-6 shrink-0 text-ink-soft" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="block text-2sm text-ink-soft">A las {horaDeMinutos(pico.minuto)}</span>
        <span className="block text-base font-semibold">{plural(libres, 'mesa libre', 'mesas libres')}</span>
      </span>
      <ChevronRight className="size-5 text-ink-faint" aria-hidden="true" />
    </Link>
  );
}

export function HoyMesas({ d, onCambio }: { d: DatosHoy; onCambio: () => void }) {
  const td = d.tu_dia && d.tu_dia.tipo === 'mesas' ? d.tu_dia : null;
  const dia = td?.dia ?? new Date().toISOString().slice(0, 10);
  const [salon, setSalon] = useState<Salon | null>(null);
  const cargar = useCallback(async () => {
    try {
      setSalon(await salonApi.ver(dia));
    } catch {
      setSalon(null);
    }
  }, [dia]);
  useEffect(() => {
    cargar();
  }, [cargar, d]);
  const recargar = () => {
    cargar();
    onCambio();
  };

  const ahora = Date.now();
  const ahoraMin = new Date().getHours() * 60 + new Date().getMinutes();
  const servicios = useMemo(() => serviciosDe(td?.franjas ?? []), [td?.franjas]);
  // El servicio de ahora, o el próximo; si ya terminaron, el último
  const porDefecto = servicios.find((s) => ahoraMin < s.hasta) ?? servicios[servicios.length - 1];
  const [elegido, setElegido] = useState<string | null>(null);
  const servicio = servicios.find((s) => s.id === elegido) ?? porDefecto ?? null;
  const enServicio = (m: number) => !servicio || (m >= servicio.desde && m < servicio.hasta);

  const reservas = (salon?.reservas ?? []).filter((r) => r.estado !== 'cancelled' && enServicio(minutosDe(r.inicio))).sort((a, b) => a.inicio.localeCompare(b.inicio));
  const personas = reservas.reduce((s, r) => s + Number(r.personas || 0), 0);
  const curva = (td?.curva ?? []).filter((c) => enServicio(c.minuto));
  const pico = curva.reduce<{ minuto: number; mesas: number } | null>((p, c) => (c.mesas > (p?.mesas ?? 0) ? { minuto: c.minuto, mesas: c.mesas } : p), null);
  const total = td?.mesas_total ?? salon?.mesas.length ?? 0;
  const proximas = reservas.filter((r) => new Date(r.inicio).getTime() >= ahora - 10 * 60_000 && (r.estado === 'confirmed' || r.estado === 'requested'));
  const proxima = proximas[0];

  if (!salon) {
    return (
      <div className="flex flex-col gap-4">
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
    );
  }
  if (td?.cerrado && !reservas.length) return <p className="text-base text-ink-soft">Hoy: {td.cerrado}.</p>;

  const segmentado = servicios.length > 1 && (
    <Segmentado etiqueta="Servicio" opciones={servicios.map((s) => ({ id: s.id, nombre: s.nombre }))} actual={servicio?.id ?? ''} onCambio={setElegido} className="[&>button]:px-4" />
  );
  const cifras = (
    // Adentro de la tarjeta del servicio: sin su propia tarjeta (nada de tarjeta en tarjeta)
    <Cifras className="min-w-0 flex-1 sm:grid-cols-[repeat(auto-fit,minmax(150px,1fr))]">
      <Cifra plana icono={CalendarDays} tono="azul" valor={reservas.length} etiqueta={reservas.length === 1 ? 'reserva' : 'reservas'} />
      <Cifra plana icono={Users} tono="verde" valor={personas} etiqueta={personas === 1 ? 'persona' : 'personas'} />
      {pico && (
        <div className="flex min-w-0 flex-col justify-end">
          <span className="text-base font-semibold">Pico a las {horaDeMinutos(pico.minuto)}</span>
          <span className="text-2sm text-ink-soft">
            {pico.mesas} de {total} mesas ocupadas
          </span>
        </div>
      )}
    </Cifras>
  );

  const tabla = (
    <table className="w-full text-2sm">
      <thead>
        <tr className="border-b border-line-soft text-left text-2xs text-ink-soft">
          {['Hora', 'Cliente', 'Personas', 'Mesa', 'Estado', 'Acción', ''].map((c, i) => (
            <th key={i} scope="col" className={cn('py-2 pe-3 font-normal', i === 6 && 'w-8 pe-0')}>
              {c}
            </th>
          ))}
        </tr>
      </thead>
      <tbody className="divide-y divide-line-soft">
        {reservas.map((r) => (
          <tr key={r.id} className={cn(r.id === proxima?.id && 'bg-paper-2/60')}>
            <td className="py-2.5 pe-3 font-semibold tabular-nums">{hora(r.inicio)}</td>
            <td className="py-2.5 pe-3 font-medium">{nombreDe(r)}</td>
            <td className="py-2.5 pe-3 tabular-nums">{r.personas}</td>
            <td className="py-2.5 pe-3">{r.mesa?.nombre ?? 'Sin mesa'}</td>
            <td className="py-2.5 pe-3">
              <EstadoDeReserva r={r} />
            </td>
            <td className="py-2 pe-3">
              <AccionReserva r={r} ahora={ahora} onCambio={recargar} chico />
            </td>
            <td className="py-2.5">
              <Mas etiqueta={`Más de la reserva de ${nombreDe(r)}`} opciones={[{ texto: 'Abrir la reserva', to: linkReserva(r.id) }, !!r.contacto_id && { texto: 'Ver la ficha', to: `/crm/contactos/${r.contacto_id}` }]} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );

  return (
    <>
      {/* Compu */}
      <div className="hidden items-start gap-5 lg:grid lg:grid-cols-[minmax(0,1fr)_380px]">
        <section className="flex flex-col gap-5 rounded-2xl border border-borde-suave bg-panel shadow-apoyado p-4 sm:p-5">
          <h2 className="text-titulo font-semibold">El servicio de hoy</h2>
          <div className="flex items-end justify-between gap-4">
            {cifras}
            {segmentado}
          </div>
          {reservas.length ? tabla : <p className="text-2sm text-ink-soft">No hay reservas para {servicio ? `el ${servicio.nombre.toLowerCase()}` : 'hoy'}.</p>}
          {reservas.length > 0 && (
            <p className="text-2sm text-ink-soft">
              Mostrando {plural(reservas.length, 'reserva', 'reservas')} ({plural(personas, 'persona', 'personas')})
            </p>
          )}
        </section>
        <div className="flex flex-col gap-5">
          <TarjetaPasos datos={d.primeros_pasos} />
          <section className="flex flex-col gap-4 rounded-2xl border border-borde-suave bg-panel shadow-apoyado p-4 sm:p-5">
            <Link to="/crm/turnos" className="flex items-center justify-between gap-2">
              <h2 className="text-lg font-semibold">Mesas ocupadas por horario</h2>
              <ChevronRight className="size-5 text-ink-faint" aria-hidden="true" />
            </Link>
            {curva.length > 0 ? <GraficoMesas curva={curva} total={total} /> : <p className="text-2sm text-ink-soft">Sin reservas en este servicio.</p>}
            <MesasLibres pico={pico} total={total} />
          </section>
          <section className="flex flex-col gap-3 rounded-2xl border border-borde-suave bg-panel shadow-apoyado p-4 sm:p-5">
            <TituloBloque titulo="Próxima llegada" link="/crm/turnos" textoLink="" />
            {proxima ? (
              <div className="flex items-center gap-4 border-t border-line-soft pt-3">
                <span className="w-12 text-lg font-semibold tabular-nums">{hora(proxima.inicio)}</span>
                <span className="w-px self-stretch bg-line" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{nombreDe(proxima)}</span>
                  <span className="block truncate text-2sm text-ink-soft">
                    {plural(proxima.personas, 'persona', 'personas')} · {proxima.mesa?.nombre ?? 'Sin mesa'}
                  </span>
                  {proxima.notas && <span className="block truncate text-2xs text-ink-soft">{proxima.notas}</span>}
                </span>
                <Button asChild size="sm" variant="outline">
                  <Link to={linkReserva(proxima.id)}>Ver reserva</Link>
                </Button>
              </div>
            ) : (
              <p className="text-2sm text-ink-soft">No queda nadie por llegar en este servicio.</p>
            )}
          </section>
          <CajaPipo titulo="¿A qué hora queda lugar?" texto="Pipo revisa las reservas y te cuenta al instante." />
        </div>
      </div>

      {/* Celular */}
      <div className="flex flex-col gap-5 lg:hidden">
        <section className="flex flex-col gap-4 rounded-2xl border border-borde-suave bg-panel shadow-apoyado p-4 sm:p-5">
          <h2 className="text-lg font-semibold">El servicio de hoy</h2>
          {/* Reservas y personas lado a lado; el pico, abajo a lo ancho */}
          <div className="[&>div]:grid-cols-2 [&>div>*:nth-child(3)]:col-span-2">{cifras}</div>
          {servicios.length > 1 && (
            <Segmentado etiqueta="Servicio" ancho opciones={servicios.map((s) => ({ id: s.id, nombre: s.nombre }))} actual={servicio?.id ?? ''} onCambio={setElegido} />
          )}
          <Link to="/crm/turnos" className="flex items-center justify-between">
            <h3 className="text-base font-semibold">Ocupación por horario</h3>
            <ChevronRight className="size-5 text-ink-faint" aria-hidden="true" />
          </Link>
          {curva.length > 0 && <GraficoMesas curva={curva} total={total} alto={120} />}
          <MesasLibres pico={pico} total={total} />
        </section>
        <section className="flex flex-col rounded-2xl border border-borde-suave bg-panel shadow-apoyado p-4 sm:p-5">
          <Link to="/crm/turnos" className="flex items-center justify-between pb-2">
            <h2 className="text-lg font-semibold">Próximas llegadas</h2>
            <ChevronRight className="size-5 text-ink-faint" aria-hidden="true" />
          </Link>
          {proximas.length ? (
            <ul className="divide-y divide-line-soft border-t border-line-soft">
              {proximas.slice(0, 3).map((r) => (
                <li key={r.id} className="flex items-center gap-3 py-3">
                  <span className="w-11 shrink-0 text-base font-medium tabular-nums">{hora(r.inicio)}</span>
                  <span className="w-px self-stretch bg-line" aria-hidden="true" />
                  <Link to={linkReserva(r.id)} className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{nombreDe(r)}</span>
                    <span className="block truncate text-2sm text-ink-soft">
                      {plural(r.personas, 'persona', 'personas')} · {r.mesa?.nombre ?? 'Sin mesa'}
                    </span>
                  </Link>
                  <span className="shrink-0">
                    <EstadoDeReserva r={r} corto />
                  </span>
                  {r.estado === 'requested' && <AccionReserva r={r} ahora={ahora} onCambio={recargar} chico />}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-2sm text-ink-soft">No queda nadie por llegar en este servicio.</p>
          )}
          <Link to="/crm/turnos" className="flex items-center justify-between border-t border-line-soft pt-3 text-base">
            Ver {plural(reservas.length, 'reserva', 'reservas')}
            <ChevronRight className="size-5 text-ink-faint" aria-hidden="true" />
          </Link>
        </section>
        <TarjetaPasos datos={d.primeros_pasos} />
        <CajaPipo titulo="¿A qué hora queda lugar?" texto="Pipo revisa las reservas y te cuenta al instante." />
      </div>
    </>
  );
}
