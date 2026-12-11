/**
 * Hoy de un negocio de clases con cupo (04/10, maquetas hoy-clases y
 * 10-hoy-clases-movil). "Las clases de hoy" con su ocupación; la clase elegida
 * con la asistencia de sus alumnos (Vino / Faltó / Sin marcar); las próximas
 * clases (mañana) y Pipo para llenar los lugares libres.
 */
import { TarjetaPasos } from './primeros-pasos';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronRight } from '@/components/iconos';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { turnosApi, type ApiTurno, type ClaseDelDia, type DatosHoy, type EstadoTurno } from '@/lib/crm-api';
import { hora, plural } from '@/lib/formato';
import { cn } from '@/lib/utils';
import { useEsCompu } from '@/lib/pantalla';
import { iniciales } from '@/crm/layout/components/workspace-badge';
import { nombreEnAgenda } from '../turnos/util';
import { CajaPipo, fechaDeHoy, Mas, TituloBloque } from './comun';

type Marca = 'completed' | 'no_show' | 'sin';
type TurnoConProfe = ApiTurno & { staff?: { id: string; name: string } | null };

const diaMas = (dia: string, n: number) => {
  const [a, m, d] = dia.split('-').map(Number);
  const f = new Date(a!, m! - 1, d! + n);
  return `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, '0')}-${String(f.getDate()).padStart(2, '0')}`;
};
const claveClase = (c: Pick<ClaseDelDia, 'servicio_id' | 'inicio'>) => `${c.servicio_id}|${c.inicio}`;
const anotadosDe = (c: ClaseDelDia) => c.turnos.length + (c.fijos?.length ?? 0);
const marcaDe = (s: EstadoTurno): Marca => (s === 'completed' ? 'completed' : s === 'no_show' ? 'no_show' : 'sin');

/** El profe de una clase: quien atiende a la mayoría de sus anotados. */
function profeDe(c: ClaseDelDia, porId: Map<string, TurnoConProfe>): string | null {
  const cuenta = new Map<string, number>();
  for (const id of c.turnos) {
    const n = porId.get(id)?.staff?.name;
    if (n) cuenta.set(n, (cuenta.get(n) ?? 0) + 1);
  }
  return [...cuenta.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

/** La barra de ocupación: verde, sin fondo fuerte, se llena con transform. */
function Ocupacion({ c, className }: { c: ClaseDelDia; className?: string }) {
  const pct = c.cupo ? Math.min(100, Math.round((anotadosDe(c) / c.cupo) * 100)) : 0;
  return (
    <span className={cn('block h-2 overflow-hidden rounded-full bg-paper-2', className)} role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={`${pct} % ocupada`}>
      <span className="barra-avance block h-full origin-left rounded-full bg-verde" style={{ transform: `scaleX(${Math.max(0.02, pct / 100)})` }} />
    </span>
  );
}

function Libres({ c }: { c: ClaseDelDia }) {
  return c.lugares <= 0 ? <span className="font-medium text-verde">Completa</span> : <span>{plural(c.lugares, 'lugar libre', 'lugares libres')}</span>;
}

/** Los tres botones de la asistencia, como en la maqueta. */
function BotonesAsistencia({ valor, onCambio, deshabilitado }: { valor: Marca; onCambio: (m: Marca) => void; deshabilitado?: boolean }) {
  const op: Array<[Marca, string, string]> = [
    ['completed', 'Vino', 'border-verde/50 bg-verde-bg text-verde'],
    ['no_show', 'Faltó', 'border-rojo/50 bg-rojo-bg text-rojo'],
    ['sin', 'Sin marcar', 'border-line-strong bg-paper-2 text-ink'],
  ];
  return (
    <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Asistencia">
      {op.map(([m, n, elegido]) => (
        <button
          key={m}
          type="button"
          role="radio"
          aria-checked={valor === m}
          disabled={deshabilitado}
          onClick={() => onCambio(m)}
          className={cn(
            'h-8 min-w-[4.25rem] rounded-md border px-2 text-2xs font-medium lg:h-7 transition-[background-color,border-color,color,scale] duration-150 active:scale-[0.97] disabled:opacity-50',
            valor === m ? elegido : 'border-line bg-sheet text-ink-soft hover:bg-paper-2',
          )}
        >
          {n}
        </button>
      ))}
    </div>
  );
}

export function HoyClases({ d, onCambio }: { d: DatosHoy; onCambio: () => void }) {
  const esCompu = useEsCompu();
  const hoy = d.tu_dia?.dia ?? diaMas(new Date().toISOString().slice(0, 10), 0);
  const manana = diaMas(hoy, 1);
  const [clases, setClases] = useState<ClaseDelDia[] | null>(null);
  const [proximas, setProximas] = useState<ClaseDelDia[] | null>(null);
  const [turnos, setTurnos] = useState<TurnoConProfe[]>([]);
  const [elegida, setElegida] = useState<string | null>(null);
  const [cambios, setCambios] = useState<Record<string, Marca>>({});
  const [guardando, setGuardando] = useState(false);

  const cargar = useCallback(async () => {
    const [a, b] = hoy.split('-').map(Number) as [number, number];
    const desde = new Date(a, b - 1, Number(hoy.split('-')[2]));
    const hasta = new Date(desde.getTime() + 2 * 86_400_000);
    try {
      const [c1, c2, ts] = await Promise.all([turnosApi.clases(hoy), turnosApi.clases(manana), turnosApi.list({ desde: desde.toISOString(), hasta: hasta.toISOString() })]);
      setClases(c1.filter((c) => !c.sesion));
      setProximas(c2.filter((c) => !c.sesion));
      setTurnos(ts as TurnoConProfe[]);
    } catch {
      setClases([]);
      setProximas([]);
    }
  }, [hoy, manana]);
  useEffect(() => {
    cargar();
  }, [cargar, d]);

  const porId = useMemo(() => new Map(turnos.map((t) => [t.id, t])), [turnos]);
  const ahora = Date.now();
  // La clase elegida: la que está en curso o la próxima (si no, la última del día)
  const clave = useMemo(() => {
    if (!clases?.length) return null;
    if (elegida && clases.some((c) => claveClase(c) === elegida)) return elegida;
    // La última que ya empezó (para marcar quién vino); si ninguna empezó, la primera del día
    const empezadas = clases.filter((c) => new Date(c.inicio).getTime() <= ahora);
    return claveClase(empezadas[empezadas.length - 1] ?? clases[0]!);
  }, [clases, elegida, ahora]);
  const clase = clases?.find((c) => claveClase(c) === clave) ?? null;
  const alumnos = clase ? clase.turnos.map((id) => porId.get(id)).filter((t): t is TurnoConProfe => !!t) : [];
  const empezo = clase ? new Date(clase.inicio).getTime() <= ahora : false;
  const valor = (t: TurnoConProfe) => cambios[t.id] ?? marcaDe(t.status);
  const pendientes = Object.entries(cambios).filter(([id, m]) => porId.get(id) && marcaDe(porId.get(id)!.status) !== m);

  const r = d.tu_dia?.resumen;
  const resumen = [
    plural(r?.cantidad ?? clases?.length ?? 0, 'clase', 'clases'),
    plural(r?.anotados ?? 0, 'anotado', 'anotados'),
    r?.ocupacion != null ? `${r.ocupacion}% de los lugares` : null,
    // 10/10: los libres se cuentan en las clases que faltan; si ya empezaron todas, no va (decía "0" al lado de una con lugar)
    (clases ?? []).some((c) => new Date(c.inicio).getTime() > ahora) ? `${plural(r?.lugares_libres ?? 0, 'lugar libre', 'lugares libres')} en las que faltan` : null,
  ].filter(Boolean);

  async function guardar(lista: Array<[string, Marca]>) {
    setGuardando(true);
    try {
      for (const [id, m] of lista) await turnosApi.cambiarConTarjeta(id, { estado: m === 'sin' ? 'confirmed' : m, forzar: true });
      toast.success(lista.length === 1 ? 'Asistencia guardada' : `Asistencia guardada (${lista.length})`);
      setCambios({});
      await cargar();
      onCambio();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setGuardando(false);
    }
  }

  if (!clases) {
    return (
      <div className="flex flex-col gap-4">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-40 w-full rounded-xl" />
      </div>
    );
  }

  const conProfe = clases.some((c) => profeDe(c, porId));
  const columnas = ['Horario', 'Clase', ...(conProfe ? ['Profesor/a'] : []), 'Anotados', 'Ocupación', 'Lugares libres', 'Acción', ''];
  const tablaClases = (
    <section className="flex flex-col gap-4">
      <TituloBloque
        titulo="Las clases de hoy"
        grande
        detalle={
          clases.length ? (
            <>
              <span className="hidden lg:inline">{resumen.join('  ·  ')}</span>
              {/* En el celular, sin el porcentaje (como la maqueta) */}
              <span className="lg:hidden">{resumen.filter((x) => !x!.includes('%')).join('  ·  ')}</span>
            </>
          ) : undefined
        }
      />
      {clases.length === 0 ? (
        <p className="text-base text-ink-soft">{d.tu_dia?.cerrado ? `Hoy: ${d.tu_dia.cerrado}.` : 'Hoy no hay clases.'}</p>
      ) : (
        <>
          {/* Compu: la tabla */}
          <div className="hidden overflow-hidden rounded-2xl border border-borde-suave bg-panel shadow-apoyado lg:block">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line-soft text-left text-2sm text-ink-soft">
                  {columnas.map((c, i) => (
                    <th key={i} scope="col" className={cn('py-3 font-normal', i === 0 ? 'ps-5' : '', i === columnas.length - 1 ? 'w-10 pe-3' : 'pe-4')}>
                      {c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-line-soft">
                {clases.map((c) => {
                  const pct = c.cupo ? Math.min(100, Math.round((anotadosDe(c) / c.cupo) * 100)) : 0;
                  const sel = claveClase(c) === clave;
                  return (
                    <tr key={claveClase(c)} className={cn(sel && 'bg-paper-2/60')}>
                      <td className="py-3 ps-5 pe-4 tabular-nums">
                        {hora(c.inicio)} – {hora(c.fin)}
                      </td>
                      <td className="py-3 pe-4 font-semibold">{c.nombre}</td>
                      {conProfe && <td className="py-3 pe-4">{profeDe(c, porId) ?? ''}</td>}
                      <td className="py-3 pe-4 tabular-nums">
                        {anotadosDe(c)} de {c.cupo}
                      </td>
                      <td className="py-3 pe-4">
                        <span className="flex items-center gap-4">
                          <Ocupacion c={c} className="w-40" />
                          <span className="w-10 text-ink-soft tabular-nums">{pct}%</span>
                        </span>
                      </td>
                      <td className="py-3 pe-4">
                        <Libres c={c} />
                      </td>
                      <td className="py-3 pe-4">
                        <Button size="sm" variant="outline" onClick={() => setElegida(claveClase(c))} aria-pressed={sel}>
                          Ver alumnos
                        </Button>
                      </td>
                      <td className="py-3 pe-3">
                        <Mas etiqueta={`Más de ${c.nombre}`} opciones={[{ texto: 'Abrir en Clases', to: `/crm/turnos?dia=${hoy}` }]} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {/* Celular: una fila por clase */}
          <ul className="divide-y divide-line-soft overflow-hidden rounded-2xl border border-borde-suave bg-panel shadow-apoyado lg:hidden">
            {clases.map((c) => {
              const pct = c.cupo ? Math.min(100, Math.round((anotadosDe(c) / c.cupo) * 100)) : 0;
              return (
                <li key={claveClase(c)} className="flex items-center gap-3 px-4 py-3">
                  <span className="w-[6.6rem] shrink-0">
                    <span className="block text-2sm font-semibold whitespace-nowrap tabular-nums">
                      {hora(c.inicio)} – {hora(c.fin)}
                    </span>
                    <span className="block truncate text-sm font-semibold">{c.nombre}</span>
                    <span className="block truncate text-2sm text-ink-soft">{profeDe(c, porId) ?? ''}</span>
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-2sm tabular-nums">
                      {anotadosDe(c)} de {c.cupo}
                    </span>
                    <Ocupacion c={c} className="my-1.5 w-full" />
                    <span className="flex gap-2 text-2xs whitespace-nowrap text-ink-soft tabular-nums">
                      {pct}% <Libres c={c} />
                    </span>
                  </span>
                  <Button size="sm" variant="outline" className="shrink-0 px-2.5" onClick={() => setElegida(claveClase(c))}>
                    Alumnos
                  </Button>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );

  const titulo = clase ? `${clase.nombre} de las ${hora(clase.inicio)}` : '';
  const detalle = clase ? `${anotadosDe(clase)} de ${clase.cupo} anotados  ·  ${clase.lugares <= 0 ? 'Completa' : plural(clase.lugares, 'lugar libre', 'lugares libres')}` : '';
  const fijosSinTurno = clase?.fijos ?? [];

  const asistencia = clase && (
    <section className="flex flex-col gap-3 rounded-2xl border border-borde-suave bg-panel shadow-apoyado p-4 sm:p-5" aria-label={`Asistencia de ${titulo}`}>
      <TituloBloque titulo={titulo} detalle={detalle} link={`/crm/turnos?dia=${hoy}`} textoLink={alumnos.length > 3 ? `Ver los ${alumnos.length} alumnos` : 'Ver todos los alumnos'} />
      {alumnos.length === 0 && fijosSinTurno.length === 0 ? (
        <p className="py-2 text-2sm text-ink-soft">Todavía no se anotó nadie.</p>
      ) : (
        <>
          {/* Compu: las tres opciones y "Guardar asistencia" */}
          <table className="hidden w-full text-2sm lg:table">
            <thead>
              <tr className="border-b border-line-soft text-left text-2xs text-ink-soft">
                <th scope="col" className="py-2 font-normal">
                  Alumno/a
                </th>
                <th scope="col" className="w-[17rem] py-2 font-normal">
                  Asistencia
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line-soft">
              {alumnos.map((t) => (
                <tr key={t.id}>
                  <td className="py-2">
                    <span className="flex items-center gap-3">
                      <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-paper-2 text-2xs font-semibold text-ink-soft" aria-hidden="true">
                        {iniciales(nombreEnAgenda(t))}
                      </span>
                      {nombreEnAgenda(t)}
                    </span>
                  </td>
                  <td className="py-2">
                    <BotonesAsistencia valor={valor(t)} deshabilitado={!empezo || guardando} onCambio={(m) => setCambios((x) => ({ ...x, [t.id]: m }))} />
                  </td>
                </tr>
              ))}
              {fijosSinTurno.map((f) => (
                <tr key={f.inscripcion_id}>
                  <td className="py-2" colSpan={2}>
                    <span className="flex items-center gap-3">
                      <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-paper-2 text-2xs font-semibold text-ink-soft" aria-hidden="true">
                        {iniciales(f.nombre)}
                      </span>
                      {f.nombre}
                      <span className="text-2xs text-ink-soft">viene fijo</span>
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="hidden items-center justify-end gap-3 lg:flex">
            {!empezo && <span className="text-2xs text-ink-soft">La asistencia se marca cuando empieza la clase.</span>}
            <Button disabled={!pendientes.length || guardando} onClick={() => guardar(pendientes)}>
              {guardando ? 'Guardando…' : 'Guardar asistencia'}
            </Button>
          </div>
          {/* Celular: un botón por alumno que va pasando Sin marcar → Vino → Faltó, y se guarda al toque */}
          <ul className="divide-y divide-line-soft lg:hidden">
            {alumnos.slice(0, 3).map((t) => {
              const m = valor(t);
              const sigue: Marca = m === 'sin' ? 'completed' : m === 'completed' ? 'no_show' : 'sin';
              return (
                <li key={t.id} className="flex items-center gap-3 py-2.5">
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-paper-2 text-2sm font-semibold text-ink-soft" aria-hidden="true">
                    {iniciales(nombreEnAgenda(t))}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-base">{nombreEnAgenda(t)}</span>
                  <button
                    type="button"
                    disabled={!empezo || guardando}
                    onClick={() => guardar([[t.id, sigue]])}
                    aria-label={`Asistencia de ${nombreEnAgenda(t)}: ${m === 'completed' ? 'Vino' : m === 'no_show' ? 'Faltó' : 'Sin marcar'}. Tocá para cambiar`}
                    className={cn(
                      'h-9 w-24 shrink-0 rounded-md border text-2sm font-medium lg:h-8 transition-[scale] active:scale-[0.97] disabled:opacity-60',
                      m === 'completed' ? 'border-verde/50 bg-verde-bg text-verde' : m === 'no_show' ? 'border-rojo/50 bg-rojo-bg text-rojo' : 'border-line-strong bg-paper-2 text-ink',
                    )}
                  >
                    {m === 'completed' ? 'Vino' : m === 'no_show' ? 'Faltó' : 'Sin marcar'}
                  </button>
                  <Link to={`/crm/turnos?turno=${t.id}`} aria-label="Ver el turno" className="text-ink-faint">
                    <ChevronRight className="size-5" />
                  </Link>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );

  const nombreManana = fechaDeHoy(new Date(manana + 'T12:00:00'));
  const proximasClases = (
    <section className="flex flex-col gap-2 rounded-2xl border border-borde-suave bg-panel shadow-apoyado p-4 sm:p-5">
      <TituloBloque titulo="Próximas clases" detalle={`Mañana, ${nombreManana.charAt(0).toLowerCase()}${nombreManana.slice(1)}`} link="/crm/turnos" textoLink="Ver agenda" />
      {proximas?.length ? (
        <ul className="divide-y divide-line-soft border-t border-line-soft">
          {proximas.slice(0, 4).map((c) => (
            <li key={claveClase(c)}>
              <Link to={`/crm/turnos?dia=${manana}`} className="grid grid-cols-[6.5rem_1fr_auto_auto] items-center gap-3 py-3 text-2sm hover:bg-paper-2/50">
                <span className="tabular-nums">
                  {hora(c.inicio)} – {hora(c.fin)}
                </span>
                <span className="truncate font-semibold">{c.nombre}</span>
                <span className="text-ink-soft tabular-nums">
                  {anotadosDe(c)} de {c.cupo} anotados
                </span>
                <ChevronRight className="size-4 text-ink-faint" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="py-2 text-2sm text-ink-soft">Mañana no hay clases.</p>
      )}
    </section>
  );

  return (
    <>
      {tablaClases}
      {/* 04/10: dos del mismo alto por fila (la asistencia y las próximas) y Pipo a lo ancho, debajo */}
      <div className="grid items-stretch gap-5 lg:grid-cols-2 [&>*]:min-w-0">
        {asistencia}
        <div className="hidden lg:grid [&>*]:h-full">{proximasClases}</div>
        <TarjetaPasos datos={d.primeros_pasos} className="lg:col-span-2" />
        <CajaPipo
          titulo="Pipo puede ayudarte con los lugares libres"
          texto="Te arma un mensaje para invitar a tus alumnos. Vos lo revisás y lo mandás."
          accion="Preparar un mensaje"
          principal
          botonAlLado={esCompu}
          className="lg:col-span-2"
        />
      </div>
    </>
  );
}
