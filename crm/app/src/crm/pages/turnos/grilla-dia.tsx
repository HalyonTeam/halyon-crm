/**
 * El calendario del día (04/10, Maxi: "el de Hoy es mucho más completo y se
 * entiende mejor; ese mismo va en Turnos, Clases y Reservas"). Una fila por
 * profesional, por tipo de clase o por mesa (agrupadas por zona), las horas de
 * izquierda a derecha, lo libre para tocar y agendar, lo cerrado rayado, la
 * hora de ahora en rojo y una leyenda debajo.
 */
import { useMemo, useRef, useState } from 'react';
import { Plus } from '@/components/iconos';
import { Link, useNavigate } from 'react-router-dom';
import type { BloqueDia, FilaDia, TuDia } from '@/lib/crm-api';
import { cn } from '@/lib/utils';
import { horaDeMinutos, minutosDe, porcentaje } from '@/crm/pages/hoy/tu-dia-util';
import { ESTADO, PENDIENTE } from './util';

const esPendiente = (estado: string) => PENDIENTE.includes(estado as never);
const primerNombre = (n: string) => n.split(' ')[0] ?? n;
const ANCHO_NOMBRE = 136;
const ALTO_FILA = 'h-[68px]';
const hoyISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export interface AccionesGrilla {
  /** Tocar un bloque (turno, clase o reserva). Sin esto, el turno se abre en /crm/turnos. */
  onBloque?: (b: BloqueDia, fila: FilaDia) => void;
  /** Tocar un hueco libre. Sin esto, va a /crm/turnos?nuevo=1… */
  onHueco?: (hora: string, fila: FilaDia) => void;
  /** El bloque elegido (Clases: la clase que se ve debajo), marcado con un borde. */
  elegido?: string | null;
}

function BloqueTurno({ b, fila, td, ahora, onBloque, elegido }: { b: BloqueDia; fila: FilaDia; td: TuDia; ahora: number } & Pick<AccionesGrilla, 'onBloque' | 'elegido'>) {
  const ini = minutosDe(b.inicio);
  const fin = Math.max(ini + 15, minutosDe(b.fin) || 24 * 60);
  const izq = porcentaje(ini, td);
  const ancho = porcentaje(fin, td) - izq;
  const esClase = td.tipo === 'clases';
  const pendiente = esPendiente(b.estado);
  const vino = b.estado === 'completed' || (td.tipo === 'mesas' && b.estado === 'in_progress');
  const falto = b.estado === 'no_show' || b.estado === 'cancelada';
  const paso = new Date(b.fin).getTime() < ahora && !vino && !falto;
  const rango = `${horaDeMinutos(ini)} – ${horaDeMinutos(fin)}`;
  const lugares = esClase && b.cupo ? `${b.anotados ?? 0} de ${b.cupo}` : null;
  const llena = esClase && !!b.cupo && (b.anotados ?? 0) >= b.cupo;
  const nombreEstado = esClase ? (b.estado === 'cancelada' ? 'Suspendida' : b.estado === 'movida' ? 'Movida' : llena ? 'Completa' : null) : ESTADO[b.estado as keyof typeof ESTADO]?.nombre;
  const etiqueta = [rango, b.titulo, lugares ?? b.detalle, nombreEstado].filter(Boolean).join(', ');
  // Menos de una hora: el nombre más chico y con menos margen, para que entre entero
  const angosto = fin - ini < 60;
  const clases = cn(
    'absolute inset-y-1.5 z-[1] flex min-w-0 flex-col justify-center overflow-hidden rounded-md text-left text-2xs leading-[1.35] transition-[filter] duration-150 hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acento',
    angosto ? 'px-1.5' : 'px-2.5',
    pendiente ? 'border border-amarillo/70 bg-ambar-bg text-ink' : vino ? 'bg-paper-3 text-ink-soft' : falto ? 'bg-rojo-bg text-rojo line-through decoration-rojo/40' : 'bg-ink text-paper',
    paso && 'opacity-70',
    elegido === b.id && 'ring-2 ring-acento ring-offset-1 ring-offset-sheet',
  );
  const estilo = { left: `${izq}%`, width: `calc(${ancho}% - 3px)` };
  const contenido = esClase ? (
    <>
      <span className={cn('truncate font-semibold tabular-nums', angosto ? 'text-2xs' : 'text-2sm')}>{lugares ?? b.titulo}</span>
      {!angosto && <span className="truncate tabular-nums opacity-80">{nombreEstado ? `${horaDeMinutos(ini)} · ${nombreEstado}` : fin - ini >= 90 ? rango : horaDeMinutos(ini)}</span>}
      {b.cupo ? (
        <span className="mt-1 block h-1 overflow-hidden rounded-full bg-paper/25" aria-hidden="true">
          <span className="block h-full rounded-full bg-paper" style={{ width: `${Math.min(100, ((b.anotados ?? 0) / b.cupo) * 100)}%` }} />
        </span>
      ) : null}
    </>
  ) : (
    <>
      <span className={cn('truncate font-semibold', angosto ? 'text-2xs' : 'text-2sm')}>{td.tipo === 'mesas' ? b.titulo : primerNombre(b.titulo)}</span>
      {fin - ini >= 60 && (
        <span className={cn('truncate', pendiente ? 'text-ambar' : 'opacity-80')}>
          {b.detalle}
          {pendiente && ' · Para confirmar'}
        </span>
      )}
      <span className="truncate tabular-nums opacity-80">{fin - ini >= 90 ? rango : horaDeMinutos(ini)}</span>
    </>
  );
  if (onBloque)
    return (
      <button type="button" onClick={() => onBloque(b, fila)} aria-label={etiqueta} title={etiqueta} className={clases} style={estilo} data-bloque={b.id}>
        {contenido}
      </button>
    );
  return (
    <Link to={`/crm/turnos?turno=${b.id}`} aria-label={etiqueta} title={etiqueta} className={clases} style={estilo}>
      {contenido}
    </Link>
  );
}

function HuecoLibre({ h, fila, td, puedeAgendar }: { h: FilaDia['huecos'][number]; fila: FilaDia; td: TuDia; puedeAgendar: boolean }) {
  const ini = minutosDe(h.inicio);
  const fin = minutosDe(h.fin) || 24 * 60;
  const izq = porcentaje(ini, td);
  const ancho = porcentaje(fin, td) - izq;
  const texto = `Libre ${horaDeMinutos(ini)} – ${horaDeMinutos(fin)}`;
  const corto = h.minutos < 105;
  const minimo = h.minutos < 55;
  const clases =
    'absolute inset-y-1.5 flex items-center justify-center gap-1.5 overflow-hidden rounded-md border border-dashed border-line-strong bg-sheet px-2 text-2xs whitespace-nowrap text-ink-soft';
  const activo = 'transition-colors duration-150 hover:border-acento hover:bg-acento-suave hover:text-violeta focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acento';
  const estilo = { left: `${izq}%`, width: `calc(${ancho}% - 3px)` };
  const que = td.tipo === 'mesas' ? 'una reserva' : 'un turno';
  const contenido = (
    <>
      {(minimo || !corto) && <Plus className="size-3.5 shrink-0" aria-hidden="true" />}
      {minimo ? null : corto ? (
        <span className="flex flex-col text-[11px] leading-tight">
          <span>Libre</span>
          <span className="tabular-nums">
            {horaDeMinutos(ini)}–{horaDeMinutos(fin)}
          </span>
        </span>
      ) : (
        <span className="truncate tabular-nums">{texto}</span>
      )}
    </>
  );
  const etiqueta = `${texto}${fila.nombre ? ` · ${fila.nombre}` : ''}. Agendar ${que} a las ${horaDeMinutos(ini)}`;
  if (!puedeAgendar)
    return (
      <span className={clases} style={estilo} role="img" aria-label={texto}>
        {contenido}
      </span>
    );
  // El clic con el mouse lo toma la fila (a la hora exacta donde se tocó); con el teclado, al principio del hueco
  return (
    <button type="button" data-hueco-inicio={ini} className={cn(clases, activo)} style={estilo} aria-label={etiqueta}>
      {contenido}
    </button>
  );
}

/** Lo cerrado entre dos franjas (el almuerzo), rayado y con su horario. */
function Pausas({ fila, td }: { fila: FilaDia; td: TuDia }) {
  const pausas: Array<[number, number]> = [];
  const fr = [...fila.franjas].sort((a, b) => a[0] - b[0]);
  for (let i = 1; i < fr.length; i++) if (fr[i]![0] > fr[i - 1]![1]) pausas.push([fr[i - 1]![1], fr[i]![0]]);
  // 04/10: antes de abrir y después de cerrar, "Fuera de horario" (se puede tocar igual: queda como sobreturno)
  const fuera: Array<[number, number]> = [];
  if (fr.length) {
    if (fr[0]![0] > td.desde) fuera.push([td.desde, fr[0]![0]]);
    if (fr[fr.length - 1]![1] < td.hasta) fuera.push([fr[fr.length - 1]![1], td.hasta]);
  }
  return (
    <>
      {pausas.map(([a, b]) => {
        const almuerzo = a >= 11 * 60 + 30 && b <= 15 * 60 + 30 && td.tipo !== 'mesas';
        return (
          <div
            key={a}
            className="absolute inset-y-1.5 flex flex-col justify-center overflow-hidden rounded-md bg-[repeating-linear-gradient(135deg,var(--line)_0_1px,transparent_1px_6px)] px-2.5 text-2xs leading-[1.35] text-ink-faint"
            style={{ left: `${porcentaje(a, td)}%`, width: `calc(${porcentaje(b, td) - porcentaje(a, td)}% - 3px)` }}
          >
            <span className="truncate">{almuerzo ? 'Almuerzo' : 'Cerrado'}</span>
            <span className="truncate tabular-nums">
              {horaDeMinutos(a)} – {horaDeMinutos(b)}
            </span>
          </div>
        );
      })}
      {fuera.map(([a, b]) => (
        <div
          key={`fuera-${a}`}
          className="absolute inset-y-1.5 flex flex-col justify-center overflow-hidden rounded-md bg-[repeating-linear-gradient(135deg,var(--line-soft)_0_1px,transparent_1px_8px)] px-2.5 text-2xs leading-[1.35] text-ink-faint"
          style={{ left: `${porcentaje(a, td)}%`, width: `calc(${porcentaje(b, td) - porcentaje(a, td)}% - 3px)` }}
        >
          {b - a >= 50 && <span className="truncate">Fuera de horario</span>}
        </div>
      ))}
    </>
  );
}

const PASO = 15;

function Fila({ f, td, ahora, puedeAgendar, onBloque, onHueco, elegido }: { f: FilaDia; td: TuDia; ahora: Date; puedeAgendar: boolean } & AccionesGrilla) {
  const conCara = td.tipo === 'turnos';
  const navegar = useNavigate();
  const pista = useRef<HTMLDivElement>(null);
  // 04/10 (Maxi): una guía que sigue al mouse con la hora, para tocar el lugar exacto
  const [guia, setGuia] = useState<number | null>(null);
  const esHoy = td.dia === hoyISO();
  const minimo = esHoy ? Math.ceil((ahora.getHours() * 60 + ahora.getMinutes()) / PASO) * PASO : td.desde;
  const agendable = puedeAgendar && td.tipo !== 'clases' && (td.tipo !== 'mesas' || !!f.id);
  function minutoDe(clientX: number): number | null {
    const r = pista.current?.getBoundingClientRect();
    if (!r || r.width <= 0) return null;
    const crudo = td.desde + ((clientX - r.left) / r.width) * (td.hasta - td.desde);
    const m = Math.round(crudo / PASO) * PASO;
    if (m < Math.max(td.desde, minimo) || m > td.hasta - PASO) return null;
    return m;
  }
  function agendar(m: number) {
    const h = horaDeMinutos(m);
    if (onHueco) return onHueco(h, f);
    const p = new URLSearchParams({ nuevo: '1', dia: td.dia, hora: h });
    if (f.id) p.set('persona', f.id);
    navegar(`/crm/turnos?${p}`);
  }
  return (
    <div className={cn('flex items-center', ALTO_FILA)} data-fila={f.id ?? 'sin'}>
      <div className="flex shrink-0 items-center gap-2.5 pe-3" style={{ width: ANCHO_NOMBRE }}>
        {conCara && (
          <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-paper-2 text-2sm font-semibold text-ink-soft" aria-hidden="true">
            {(f.nombre ?? '·').charAt(0)}
          </span>
        )}
        <span className="min-w-0">
          <span className="block truncate text-sm font-medium">{f.nombre ?? 'Turnos'}</span>
          {f.detalle && <span className="block truncate text-2xs text-ink-soft">{f.detalle}</span>}
        </span>
      </div>
      <div
        ref={pista}
        className={cn('relative h-full flex-1', agendable && guia !== null && 'cursor-pointer')}
        onPointerMove={(e) => {
          if (!agendable || e.pointerType === 'touch') return;
          const sobreBloque = (e.target as HTMLElement).closest('[data-bloque], a');
          setGuia(sobreBloque ? null : minutoDe(e.clientX));
        }}
        onPointerLeave={() => setGuia(null)}
        onClick={(e) => {
          if (!agendable) return;
          const el = e.target as HTMLElement;
          if (el.closest('[data-bloque], a')) return;
          const hueco = el.closest<HTMLElement>('[data-hueco-inicio]');
          // Con el teclado (Enter sobre un hueco) no hay posición: va al principio del hueco
          const m = e.detail === 0 && hueco ? Number(hueco.dataset.huecoInicio) : minutoDe(e.clientX);
          if (m !== null) agendar(m);
        }}
      >
        <Pausas fila={f} td={td} />
        {f.huecos.map((h) => (
          <HuecoLibre key={h.inicio} h={h} fila={f} td={td} puedeAgendar={puedeAgendar} />
        ))}
        {f.bloques.map((b) => (
          <BloqueTurno key={b.id} b={b} fila={f} td={td} ahora={ahora.getTime()} onBloque={onBloque} elegido={elegido} />
        ))}
        {guia !== null && (
          <div className="pointer-events-none absolute inset-y-0 z-[2] -translate-x-1/2" style={{ left: `${porcentaje(guia, td)}%` }} aria-hidden="true">
            <span className="absolute inset-y-1 left-1/2 w-0.5 -translate-x-1/2 rounded-full bg-tinta" />
            <span className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-tinta px-1.5 py-0.5 text-2xs font-semibold whitespace-nowrap text-panel tabular-nums shadow-pop">
              + {horaDeMinutos(guia)}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

export function GrillaDia({ td: original, ahora, puedeAgendar, onBloque, onHueco, elegido }: { td: TuDia; ahora: Date; puedeAgendar: boolean } & AccionesGrilla) {
  // 04/10 (Maxi): se puede agendar más tarde que el cierre: la franja sigue 2 h (hasta las 24)
  const ahoraMinutos = ahora.getHours() * 60 + ahora.getMinutes();
  const extender = puedeAgendar && original.tipo !== 'clases';
  const hastaVisible = extender ? Math.min(24 * 60, Math.ceil((Math.max(original.hasta, original.dia === hoyISO() ? ahoraMinutos : 0) + 120) / 60) * 60) : original.hasta;
  const td = useMemo(() => ({ ...original, hasta: hastaVisible }), [original, hastaVisible]);
  const horas: number[] = [];
  for (let m = Math.ceil(td.desde / 60) * 60; m <= td.hasta; m += 60) horas.push(m);
  const ahoraMin = ahora.getHours() * 60 + ahora.getMinutes();
  const enRango = td.dia === hoyISO() && ahoraMin >= td.desde && ahoraMin <= td.hasta;
  // Mesas: agrupadas por zona (Salón, Vereda…), con el nombre de la zona arriba de cada grupo
  const grupos: Array<{ grupo: string | null; filas: FilaDia[] }> = [];
  for (const f of td.filas) {
    const g = td.tipo === 'mesas' ? (f.grupo ?? null) : null;
    const ultimo = grupos[grupos.length - 1];
    if (ultimo && ultimo.grupo === g) ultimo.filas.push(f);
    else grupos.push({ grupo: g, filas: [f] });
  }
  return (
    <div className="relative" role="group" aria-label="El calendario del día">
      {/* El eje de las horas, con la hora de ahora en rojo */}
      <div className="flex" aria-hidden="true">
        <div className="shrink-0" style={{ width: ANCHO_NOMBRE }} />
        <div className="relative h-7 flex-1">
          {horas.map((h) => (
            <span key={h} className={cn('absolute top-1.5 text-2xs text-ink-soft tabular-nums', porcentaje(h, td) >= 99 ? '-translate-x-full' : porcentaje(h, td) <= 1 ? '' : '-translate-x-1/2', enRango && Math.abs(h - ahoraMin) < 25 && 'opacity-0')} style={{ left: `${porcentaje(h, td)}%` }}>
              {horaDeMinutos(h)}
            </span>
          ))}
          {enRango && (
            <span className="absolute top-0 z-[3] -translate-x-1/2 rounded-md bg-sheet px-1 text-2xs font-semibold text-rojo tabular-nums" style={{ left: `${porcentaje(ahoraMin, td)}%` }}>
              {horaDeMinutos(ahoraMin)}
            </span>
          )}
        </div>
      </div>
      <div className="relative border-y border-line-soft">
        {/* Una línea fina por hora: las horas de arriba y los bloques quedan alineados */}
        <div className="pointer-events-none absolute inset-y-0 right-0" style={{ left: ANCHO_NOMBRE }} aria-hidden="true">
          {horas.map((h) => (
            <span key={h} className="absolute inset-y-0 w-px bg-line-soft" style={{ left: `${porcentaje(h, td)}%` }} />
          ))}
        </div>
        {grupos.map((g, i) => (
          <div key={`${g.grupo}-${i}`} className={cn('divide-y divide-line-soft', i > 0 && 'border-t border-line-soft')}>
            {g.grupo && <p className="relative bg-paper py-1.5 text-2xs font-medium tracking-wide text-ink-soft uppercase">{g.grupo}</p>}
            {g.filas.map((f) => (
              <Fila key={f.id ?? 'sin'} f={f} td={td} ahora={ahora} puedeAgendar={puedeAgendar} onBloque={onBloque} onHueco={onHueco} elegido={elegido} />
            ))}
          </div>
        ))}
      </div>
      {enRango && (
        <div className="pointer-events-none absolute top-6 bottom-8 z-[2] flex" aria-hidden="true" style={{ left: ANCHO_NOMBRE, right: 0 }}>
          <div className="absolute inset-y-0 w-0.5 -translate-x-1/2 bg-rojo-punto" style={{ left: `${porcentaje(ahoraMin, td)}%` }} />
        </div>
      )}
      <Leyenda tipo={td.tipo} conAhora={enRango} />
    </div>
  );
}

/** Qué es cada color de la grilla, dicho una vez debajo. */
function Leyenda({ tipo, conAhora }: { tipo: TuDia['tipo']; conAhora: boolean }) {
  const libre = 'border border-dashed border-line-strong bg-sheet';
  const cerrado = 'bg-[repeating-linear-gradient(135deg,var(--line)_0_1px,transparent_1px_4px)] ring-1 ring-line ring-inset';
  const items: Array<[string, string]> =
    tipo === 'clases'
      ? [
          ['bg-ink', 'Clase (anotados de lugares)'],
          ['bg-rojo-bg', 'Suspendida'],
        ]
      : tipo === 'mesas'
        ? [
            ['bg-ink', 'Confirmada'],
            ['border border-amarillo/70 bg-ambar-bg', 'Para confirmar'],
            ['bg-paper-3', 'Llegó'],
            ['bg-rojo-bg', 'No vino'],
            [libre, 'Libre (tocala para reservar)'],
            [cerrado, 'Cerrado'],
          ]
        : [
            ['bg-ink', 'Confirmado'],
            ['border border-amarillo/70 bg-ambar-bg', 'Para confirmar'],
            ['bg-paper-3', 'Vino'],
            ['bg-rojo-bg', 'Faltó'],
            [libre, 'Libre (tocá la hora exacta para agendar)'],
            [cerrado, 'Cerrado'],
            ['bg-[repeating-linear-gradient(135deg,var(--line-soft)_0_1px,transparent_1px_5px)] ring-1 ring-line-soft ring-inset', 'Fuera de horario (se agenda igual)'],
          ];
  return (
    <ul className="flex min-h-8 flex-wrap items-center gap-x-5 gap-y-1 py-1 text-2xs text-ink-soft" style={{ paddingInlineStart: ANCHO_NOMBRE }} aria-label="Qué es cada color">
      {items.map(([clase, nombre]) => (
        <li key={nombre} className="flex items-center gap-1.5">
          <span className={cn('size-3 shrink-0 rounded-[3px]', clase)} aria-hidden="true" />
          {nombre}
        </li>
      ))}
      {conAhora && (
        <li className="flex items-center gap-1.5">
          <span className="h-3 w-0.5 shrink-0 bg-rojo-punto" aria-hidden="true" />
          Ahora
        </li>
      )}
    </ul>
  );
}
