/**
 * CV-72 · "Tu día": la franja del día entero, arriba de Hoy. Cada rubro ve lo
 * suyo (lo arma la API en tu_dia):
 *   - turnos de a uno: una fila por profesional, cada turno un bloque y los
 *     huecos libres, que se tocan para dar un turno a esa hora (AU-46);
 *   - clases: cada clase con sus lugares ("Yoga 6/10");
 *   - restaurante: las mesas ocupadas por media hora, como una curva;
 *   - ventas e inmobiliaria: las reuniones (o visitas) del día.
 * Abajo del título, lo importante en una línea, con la plata solo si llegó
 * (la API no la manda a quien no la ve). Sin librerías: todo con divs.
 * En el celular la franja se desliza de costado y arranca en la hora actual.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Check, Plus } from '@/components/iconos';
import { Link } from 'react-router-dom';
import type { BloqueDia, DatosHoy, FilaDia, TuDia as DatosTuDia } from '@/lib/crm-api';
import { useTextos } from '@/crm/lib/rubro';
import { useTipoNegocio } from '@/crm/lib/turnos-tipo';
import { monto, plural } from '@/lib/formato';
import { cn } from '@/lib/utils';
import { ESTADO, PENDIENTE } from '../turnos/util';
import { duracionCorta, horaDeMinutos, minutosDe, porcentaje } from './tu-dia-util';

/** Ancho de una hora en el celular (en la compu la franja ocupa todo el ancho). */
const PX_HORA = 68;
const ALTO_FILA = 'h-[52px]';

function useAhora() {
  const [ahora, setAhora] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setAhora(new Date()), 60_000);
    return () => clearInterval(t);
  }, []);
  return ahora;
}

// ─── Lo importante en una línea ─────────────────────────────────────────────

function Dato({ valor, texto, children }: { valor: React.ReactNode; texto: string; children?: React.ReactNode }) {
  return (
    <li className="flex min-w-0 flex-col gap-1">
      <span className="text-xl leading-none font-semibold tracking-[-0.02em] tabular-nums">{valor}</span>
      <span className="text-2sm text-ink-soft">{texto}</span>
      {children}
    </li>
  );
}

/** Una barrita que se llena: qué tan lleno está el día. */
function Medidor({ valor, etiqueta }: { valor: number; etiqueta: string }) {
  return (
    <span className="block h-1.5 w-20 overflow-hidden rounded-full bg-paper-3" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={valor} aria-label={etiqueta}>
      <span className="barra-avance block h-full origin-left rounded-full bg-ink" style={{ transform: `scaleX(${Math.max(0.02, valor / 100)})` }} />
    </span>
  );
}

function Resumen({ td, d }: { td: DatosTuDia; d: DatosHoy }) {
  const { textos } = useTipoNegocio();
  const t = useTextos();
  const r = td.resumen;
  const plata = d.plata;
  const items: React.ReactNode[] = [];
  if (td.tipo === 'turnos') {
    items.push(<Dato key="n" valor={r.cantidad} texto={r.cantidad === 1 ? textos.uno : textos.varios} />);
    if (r.ocupacion != null)
      items.push(
        <Dato key="o" valor={`${r.ocupacion} %`} texto="del día ocupado">
          <Medidor valor={r.ocupacion} etiqueta={`${r.ocupacion} % del día ocupado`} />
        </Dato>,
      );
    items.push(<Dato key="h" valor={r.huecos ?? 0} texto={r.huecos === 1 ? 'hueco para ofrecer' : 'huecos para ofrecer'} />);
  } else if (td.tipo === 'clases') {
    items.push(<Dato key="n" valor={r.cantidad} texto={r.cantidad === 1 ? 'clase' : 'clases'} />);
    items.push(<Dato key="a" valor={r.anotados ?? 0} texto={r.anotados === 1 ? 'anotado' : 'anotados'} />);
    if (r.ocupacion != null)
      items.push(
        <Dato key="o" valor={`${r.ocupacion} %`} texto="de los lugares">
          <Medidor valor={r.ocupacion} etiqueta={`${r.ocupacion} % de los lugares ocupados`} />
        </Dato>,
      );
    items.push(<Dato key="l" valor={r.lugares_libres ?? 0} texto={r.lugares_libres === 1 ? 'lugar libre' : 'lugares libres'} />);
  } else if (td.tipo === 'mesas') {
    items.push(<Dato key="n" valor={r.cantidad} texto={r.cantidad === 1 ? 'reserva' : 'reservas'} />);
    items.push(<Dato key="p" valor={r.personas ?? 0} texto={r.personas === 1 ? 'persona' : 'personas'} />);
    if (r.pico)
      items.push(
        <Dato key="pi" valor={horaDeMinutos(r.pico.minuto)} texto={`el pico: ${r.pico.mesas} de ${td.mesas_total} mesas`}>
          {r.ocupacion != null && <Medidor valor={r.ocupacion} etiqueta={`${r.ocupacion} % de las mesas en el pico`} />}
        </Dato>,
      );
  } else {
    items.push(<Dato key="n" valor={r.cantidad} texto={(r.cantidad === 1 ? t.reunion : t.reuniones).toLowerCase()} />);
  }
  if (plata?.tipo === 'turnos' && plata.hoy.estimado > 0) items.push(<Dato key="$" valor={monto(plata.hoy.estimado)} texto="entran hoy, a precio de lista" />);
  if (plata?.tipo === 'ventas' && plata.hoy.en_juego > 0) items.push(<Dato key="$" valor={monto(plata.hoy.en_juego, plata.moneda ?? 'ARS')} texto="en juego hoy" />);
  return <ul className="flex flex-wrap gap-x-8 gap-y-4">{items}</ul>;
}

// ─── La franja ──────────────────────────────────────────────────────────────

const ESTILO_BLOQUE: Record<string, string> = {
  confirmed: 'bg-ink text-paper',
  completed: 'bg-paper-3 text-ink-soft',
  no_show: 'bg-rojo-bg text-rojo line-through decoration-rojo/50',
  clase: 'bg-azul-bg text-ink ring-1 ring-inset ring-azul/25',
  reunion: 'bg-azul-bg text-ink border-s-[3px] border-azul',
  cancelada: 'border border-dashed border-line-strong text-ink-faint line-through',
  movida: 'border border-dashed border-line-strong text-ink-faint line-through',
};
const PENDIENTE_ESTILO = 'border border-dashed border-ambar bg-ambar-bg text-ambar';

function nombreEstado(b: BloqueDia): string {
  if (b.estado in ESTADO) return ESTADO[b.estado as keyof typeof ESTADO].nombre;
  if (b.estado === 'cancelada') return 'Cancelada';
  if (b.estado === 'movida') return 'Se movió';
  if (b.estado === 'clase' && b.cupo) return b.anotados! >= b.cupo ? 'Llena' : `${b.cupo - b.anotados!} lugares libres`;
  return '';
}

function Bloque({ b, td, i, ahora }: { b: BloqueDia; td: DatosTuDia; i: number; ahora: number }) {
  const ini = minutosDe(b.inicio);
  const fin = Math.max(ini + 10, minutosDe(b.fin) || 24 * 60);
  const izq = porcentaje(ini, td);
  const ancho = porcentaje(fin, td) - izq;
  const pendiente = PENDIENTE.includes(b.estado as never);
  const paso = new Date(b.fin).getTime() < ahora && !['completed', 'no_show', 'cancelada', 'movida'].includes(b.estado);
  const clase = b.estado === 'clase' && b.cupo;
  const estado = nombreEstado(b);
  const desdeHasta = `${horaDeMinutos(ini)} a ${horaDeMinutos(fin)}`;
  const etiqueta = [desdeHasta, clase ? `${b.titulo}, ${b.anotados} de ${b.cupo} lugares` : b.titulo, b.detalle, estado].filter(Boolean).join(', ');
  const a =
    td.tipo === 'agenda' ? '/crm/agenda' : td.tipo === 'clases' ? `/crm/turnos?dia=${td.dia}` : `/crm/turnos?turno=${b.id}`;
  return (
    <Link
      to={a}
      aria-label={etiqueta}
      title={etiqueta}
      className={cn(
        'animar-entrada absolute inset-y-1.5 flex min-w-0 flex-col justify-center overflow-hidden rounded-md px-1.5 text-2xs leading-tight transition-[filter] duration-150 hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink dark:hover:brightness-110',
        pendiente ? PENDIENTE_ESTILO : (ESTILO_BLOQUE[b.estado] ?? ESTILO_BLOQUE.confirmed),
        paso && 'opacity-60',
      )}
      style={{ left: `${izq}%`, width: `calc(${ancho}% - 2px)`, animationDelay: `${Math.min(i, 10) * 35}ms` }}
    >
      <span className="flex min-w-0 items-center gap-1 font-semibold">
        {b.estado === 'completed' && <Check className="size-3 shrink-0" strokeWidth={3} aria-hidden="true" />}
        <span className="truncate">{b.titulo}</span>
        {clase && (
          <span className="ms-auto shrink-0 font-medium tabular-nums">
            {b.anotados}/{b.cupo}
          </span>
        )}
      </span>
      {b.detalle && <span className="truncate opacity-80">{b.detalle}</span>}
      {clase && (
        <span className="absolute inset-x-0 bottom-0 h-[3px] bg-azul/15" aria-hidden="true">
          <span className="block h-full origin-left bg-azul" style={{ transform: `scaleX(${Math.min(1, b.anotados! / b.cupo!)})` }} />
        </span>
      )}
    </Link>
  );
}

function Hueco({ h, fila, td, puedeAgendar, nombreTurno }: { h: FilaDia['huecos'][number]; fila: FilaDia; td: DatosTuDia; puedeAgendar: boolean; nombreTurno: string }) {
  const ini = minutosDe(h.inicio);
  const fin = minutosDe(h.fin) || 24 * 60;
  const izq = porcentaje(ini, td);
  const ancho = porcentaje(fin, td) - izq;
  const texto = `Libre de ${horaDeMinutos(ini)} a ${horaDeMinutos(fin)}${fila.nombre ? ` con ${fila.nombre}` : ''}`;
  const clases = 'absolute inset-y-1.5 flex items-center justify-center gap-1 overflow-hidden rounded-md border border-dashed border-line-strong px-1 text-2xs whitespace-nowrap text-ink-soft';
  const estilo = { left: `${izq}%`, width: `calc(${ancho}% - 2px)` };
  const contenido = (
    <>
      <Plus className="size-3 shrink-0" aria-hidden="true" />
      {h.minutos >= 45 && <span className="truncate">Libre · {duracionCorta(h.minutos)}</span>}
    </>
  );
  if (!puedeAgendar)
    return (
      <span className={clases} style={estilo} title={texto} aria-label={texto} role="img">
        {contenido}
      </span>
    );
  const p = new URLSearchParams({ nuevo: '1', dia: td.dia, hora: horaDeMinutos(ini) });
  if (fila.id) p.set('persona', fila.id);
  return (
    <Link
      to={`/crm/turnos?${p}`}
      className={cn(clases, 'transition-colors duration-150 hover:border-verde hover:bg-verde-bg hover:text-verde focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink')}
      style={estilo}
      title={`${texto}: tocá para dar un ${nombreTurno}`}
      aria-label={`${texto}. Dar un ${nombreTurno} a las ${horaDeMinutos(ini)}`}
    >
      {contenido}
    </Link>
  );
}

/** Las líneas de cada hora y lo que está cerrado (rayado, así no depende solo del color). */
function Fondo({ td, franjas }: { td: DatosTuDia; franjas: Array<[number, number]> }) {
  const horas = [];
  for (let m = td.desde + 60; m < td.hasta; m += 60) horas.push(m);
  return (
    <>
      {franjas.length > 0 && (
        <div className="absolute inset-0 bg-[repeating-linear-gradient(135deg,var(--line)_0_1px,transparent_1px_7px)] bg-paper-2/50" aria-hidden="true" />
      )}
      {franjas.map(([a, b]) => (
        <div key={a} className="absolute inset-y-0 bg-sheet" style={{ left: `${porcentaje(a, td)}%`, width: `${porcentaje(b, td) - porcentaje(a, td)}%` }} aria-hidden="true" />
      ))}
      {horas.map((m) => (
        <div key={m} className="absolute inset-y-0 w-px bg-line-soft" style={{ left: `${porcentaje(m, td)}%` }} aria-hidden="true" />
      ))}
    </>
  );
}

function LineaAhora({ td, ahora }: { td: DatosTuDia; ahora: Date }) {
  const m = ahora.getHours() * 60 + ahora.getMinutes();
  if (m < td.desde || m > td.hasta) return null;
  return <div className="pointer-events-none absolute inset-y-0 z-[2] w-0.5 -translate-x-1/2 bg-rojo-punto" style={{ left: `${porcentaje(m, td)}%` }} aria-hidden="true" />;
}

function Eje({ td, ahora, esHoy, conEtiquetas }: { td: DatosTuDia; ahora: Date; esHoy: boolean; conEtiquetas: boolean }) {
  const horas = [];
  for (let m = td.desde; m <= td.hasta; m += 60) horas.push(m);
  const m = ahora.getHours() * 60 + ahora.getMinutes();
  const enRango = esHoy && m >= td.desde && m <= td.hasta;
  return (
    <div className="flex" aria-hidden="true">
      {conEtiquetas && <div className="sticky left-0 z-[3] w-[84px] shrink-0 bg-sheet" />}
      <div className="relative h-6 flex-1">
        {horas.map((h, i) => (
          <span
            key={h}
            className={cn('absolute top-1 text-2xs leading-none text-ink-faint tabular-nums', i === 0 ? '' : i === horas.length - 1 ? '-translate-x-full' : '-translate-x-1/2')}
            style={{ left: `${porcentaje(h, td)}%` }}
          >
            {String(Math.floor(h / 60) % 24).padStart(2, '0')}
          </span>
        ))}
        {enRango && (
          <span
            className="absolute top-0 z-[2] -translate-x-1/2 rounded-full bg-rojo-punto px-1.5 py-0.5 text-2xs leading-none font-semibold text-white tabular-nums"
            style={{ left: `${porcentaje(m, td)}%` }}
          >
            {horaDeMinutos(m)}
          </span>
        )}
      </div>
    </div>
  );
}

function Franja({ td, puedeAgendar, ahora, esHoy }: { td: DatosTuDia; puedeAgendar: boolean; ahora: Date; esHoy: boolean }) {
  const { textos } = useTipoNegocio();
  const conEtiquetas = td.filas.length > 1 || td.filas.some((f) => f.nombre);
  let i = 0;
  return (
    <div role="group" aria-label="La franja del día">
      <Eje td={td} ahora={ahora} esHoy={esHoy} conEtiquetas={conEtiquetas} />
      <div className="overflow-hidden rounded-lg border border-line-soft">
        {td.filas.map((f) => (
          <div key={f.id ?? 'sin'} className="flex border-t border-line-soft first:border-t-0" role="list" aria-label={f.nombre ? `Agenda de ${f.nombre}` : 'Agenda del día'}>
            {conEtiquetas && (
              <div className="sticky left-0 z-[3] flex w-[84px] shrink-0 items-center gap-1.5 border-e border-line-soft bg-sheet px-2.5">
                <span className="size-2 shrink-0 rounded-full" style={{ background: f.color ?? 'var(--line-strong)' }} aria-hidden="true" />
                <span className="truncate text-2sm font-medium">{f.nombre}</span>
              </div>
            )}
            <div className={cn('relative flex-1', ALTO_FILA)}>
              <Fondo td={td} franjas={f.franjas} />
              {f.huecos.map((h) => (
                <Hueco key={h.inicio} h={h} fila={f} td={td} puedeAgendar={puedeAgendar} nombreTurno={textos.uno} />
              ))}
              {f.bloques.map((b) => (
                <span key={b.id} role="listitem">
                  <Bloque b={b} td={td} i={i++} ahora={ahora.getTime()} />
                </span>
              ))}
              {esHoy && <LineaAhora td={td} ahora={ahora} />}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Restaurante: las mesas ocupadas en cada media hora, como una curva de barras. */
function Curva({ td, ahora, esHoy }: { td: DatosTuDia; ahora: Date; esHoy: boolean }) {
  const curva = td.curva ?? [];
  const total = Math.max(1, td.mesas_total ?? 0, ...curva.map((c) => c.mesas));
  const pico = td.resumen.pico?.minuto;
  const m = ahora.getHours() * 60 + ahora.getMinutes();
  const conGente = curva.filter((c) => c.mesas > 0);
  const descripcion = conGente.length
    ? `Mesas ocupadas por media hora: ${conGente.map((c) => `${horaDeMinutos(c.minuto)}, ${c.mesas} de ${td.mesas_total}`).join('; ')}`
    : 'Todavía no hay mesas reservadas para hoy';
  return (
    <div>
      <Eje td={td} ahora={ahora} esHoy={esHoy} conEtiquetas={false} />
      <div className="relative h-28 overflow-hidden rounded-lg border border-line-soft" role="img" aria-label={descripcion}>
        <Fondo td={td} franjas={td.franjas ?? []} />
        {/* La capacidad: todas las mesas */}
        <div className="absolute inset-x-0 top-3 border-t border-dashed border-line-strong" aria-hidden="true" />
        <span className="absolute top-0.5 right-1.5 text-2xs leading-none text-ink-faint" aria-hidden="true">
          {td.mesas_total} mesas
        </span>
        <div className="absolute inset-x-0 top-3 bottom-0 flex items-end gap-px px-px">
          {curva.map((c, i) => (
            <div
              key={c.minuto}
              title={`${horaDeMinutos(c.minuto)}: ${c.mesas} de ${td.mesas_total} mesas · ${plural(c.personas, 'persona', 'personas')}`}
              className={cn(
                'animar-entrada flex-1 rounded-t-[3px]',
                c.mesas === 0 ? 'h-[2px] bg-paper-3' : c.minuto === pico ? 'bg-ink' : esHoy && c.minuto + 30 <= m ? 'bg-ink/20' : 'bg-ink/45',
              )}
              style={{ ...(c.mesas ? { height: `${(c.mesas / total) * 100}%` } : {}), animationDelay: `${Math.min(i, 20) * 15}ms` }}
            />
          ))}
        </div>
        {esHoy && <LineaAhora td={td} ahora={ahora} />}
      </div>
    </div>
  );
}

function Leyenda({ td }: { td: DatosTuDia }) {
  const estados = new Set(td.filas.flatMap((f) => f.bloques.map((b) => (PENDIENTE.includes(b.estado as never) ? 'pendiente' : b.estado))));
  const hayHuecos = td.filas.some((f) => f.huecos.length);
  const items: Array<[string, string, string]> = [];
  if (estados.has('confirmed')) items.push(['confirmed', 'Confirmado', ESTILO_BLOQUE.confirmed]);
  if (estados.has('pendiente')) items.push(['pendiente', 'Para confirmar', PENDIENTE_ESTILO]);
  if (estados.has('completed')) items.push(['completed', 'Vino', ESTILO_BLOQUE.completed]);
  if (estados.has('no_show')) items.push(['no_show', 'No vino', 'bg-rojo-bg']);
  if (hayHuecos) items.push(['libre', 'Libre', 'border border-dashed border-line-strong']);
  if (td.filas.some((f) => f.franjas.length)) items.push(['cerrado', 'Fuera de horario', 'bg-[repeating-linear-gradient(135deg,var(--line-strong)_0_2px,transparent_2px_5px)]']);
  if (items.length < 2) return null;
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-2xs text-ink-soft" aria-label="Qué quiere decir cada color">
      {items.map(([id, nombre, clase]) => (
        <li key={id} className="flex items-center gap-1.5">
          <span className={cn('h-2.5 w-4 shrink-0 rounded-[3px]', clase)} aria-hidden="true" />
          {nombre}
        </li>
      ))}
    </ul>
  );
}

// ─── La pieza entera ────────────────────────────────────────────────────────

export function TuDia({ d, puedeAgendar }: { d: DatosHoy; puedeAgendar: boolean }) {
  const td = d.tu_dia;
  const ahora = useAhora();
  const { textos } = useTipoNegocio();
  const t = useTextos();
  const deslizador = useRef<HTMLDivElement>(null);
  const esHoy = !!td && td.dia === `${ahora.getFullYear()}-${String(ahora.getMonth() + 1).padStart(2, '0')}-${String(ahora.getDate()).padStart(2, '0')}`;
  const horas = td ? (td.hasta - td.desde) / 60 : 0;
  const hayFranja = !!td && !td.cerrado && (td.tipo === 'mesas' || td.filas.some((f) => f.bloques.length || f.huecos.length));

  // En el celular arranca en la hora actual (una vez, al aparecer)
  const yaCentrado = useRef(false);
  useLayoutEffect(() => {
    const el = deslizador.current;
    if (!el || !td || yaCentrado.current || el.scrollWidth <= el.clientWidth) return;
    yaCentrado.current = true;
    const m = ahora.getHours() * 60 + ahora.getMinutes();
    const x = (porcentaje(Math.max(td.desde, Math.min(td.hasta, m)), td) / 100) * el.scrollWidth;
    el.scrollLeft = Math.max(0, x - el.clientWidth * 0.3);
  }, [td, hayFranja, ahora]);

  const enlace = useMemo(
    () => (td?.tipo === 'agenda' ? { a: '/crm/agenda', texto: `Ver ${t.reuniones.toLowerCase()}` } : { a: '/crm/turnos', texto: `Ver ${textos.seccion.toLowerCase()}` }),
    [td?.tipo, t.reuniones, textos.seccion],
  );
  if (!td) return null;

  // Ventas o inmobiliaria sin reuniones: una línea, no una franja vacía
  if (td.tipo === 'agenda' && !td.resumen.cantidad) {
    return (
      <section aria-labelledby="tu-dia-titulo" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-borde-suave bg-panel shadow-apoyado px-4 py-3.5">
        <p className="text-2sm text-ink-soft">
          <span id="tu-dia-titulo" className="me-2 font-semibold text-ink">
            Tu día
          </span>
          Hoy no tenés {t.reuniones.toLowerCase()} agendadas.
        </p>
        <Link to="/crm/agenda" className="inline-flex items-center gap-1 text-2sm font-medium text-ink-soft hover:text-ink">
          Ir a la agenda <ArrowRight className="size-3.5" aria-hidden="true" />
        </Link>
      </section>
    );
  }

  return (
    <section aria-labelledby="tu-dia-titulo" className="flex min-w-0 flex-col gap-4 rounded-2xl border border-borde-suave bg-panel shadow-apoyado p-4 sm:p-5" data-tu-dia={td.tipo}>
      <div className="flex items-start justify-between gap-3">
        <h2 id="tu-dia-titulo" className="text-base font-semibold">
          Tu día
        </h2>
        <Link to={enlace.a} className="inline-flex items-center gap-1 text-2sm font-medium text-ink-soft hover:text-ink">
          {enlace.texto} <ArrowRight className="size-3.5" aria-hidden="true" />
        </Link>
      </div>
      {td.cerrado ? (
        <p className="text-2sm text-ink-soft">
          <span className="font-medium text-ink">Hoy está cerrado</span> · {td.cerrado}. Si querés atender igual, abrilo desde la configuración de {textos.seccion}.
        </p>
      ) : (
        <>
          <Resumen td={td} d={d} />
          {hayFranja ? (
            <div ref={deslizador} className="-mx-4 overflow-x-auto overscroll-x-contain px-4 pb-1 sm:-mx-5 sm:px-5" data-franja>
              <div style={{ minWidth: `max(100%, ${Math.round(horas * PX_HORA + (td.filas.length > 1 ? 84 : 0))}px)` }}>
                {td.tipo === 'mesas' ? <Curva td={td} ahora={ahora} esHoy={esHoy} /> : <Franja td={td} puedeAgendar={puedeAgendar} ahora={ahora} esHoy={esHoy} />}
              </div>
            </div>
          ) : (
            <p className="text-2sm text-ink-soft">
              {td.tipo === 'clases' ? 'Hoy no hay clases en el horario.' : `No quedan huecos libres hoy y no hay ${textos.varios}.`}
            </p>
          )}
          {td.tipo === 'turnos' && hayFranja && <Leyenda td={td} />}
        </>
      )}
    </section>
  );
}
