import { useTipoNegocio } from '@/crm/lib/turnos-tipo';
import { useCallback, useEffect, useState } from 'react';
import { useWorkspace } from '@/crm/hooks/use-workspace';
import { diasFrio, etapaPorId, etapasDe } from '@/crm/lib/embudo';
import { mayuscula, useTextos } from '@/crm/lib/rubro';
import { Link } from 'react-router-dom';
import {
  ApiError,
  iaTodosApi,
  reportesApi,
  type GrupoRecuperar,
  type MiembroCorto,
  type Reportes,
  type TextosRubro,
} from '@/lib/crm-api';
import { monto } from '@/lib/formato';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Seccion, Vacio } from '@/components/halyon/piezas';
import { LogoCanal } from '@/components/halyon/logos-canales';
import { PIPO, PipoCara } from '@/components/halyon/pipo';
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { setAsistenteAbierto } from '@/crm/lib/asistente-store';
import { useEsCompu } from '@/lib/pantalla';
import { AlertCircle, CalendarDays, Check, ChevronDown, Users } from '@/components/iconos';
import { useEquipo } from '@/crm/pages/conversaciones/panel-lateral';
import { Barra, ListaBarras, Metrica } from './piezas';
import { CuerpoTurnos, fraseTurnos, MetricasTurnos } from './turnos';
import { tituloDePagina } from '@/lib/marca';
import { useSearchParams } from 'react-router-dom';

const PERIODOS: [string, string][] = [
  ['7d', '7 días'],
  ['30d', '30 días'],
  ['mes', 'Este mes'],
  ['90d', '90 días'],
  ['anio', 'Este año'],
];

/** V3: ¿la persona no tiene el permiso de ver reportes? (dueños y administración siempre lo tienen). */
export function sinPermisoDeReportes({ role, permisos }: { role: string | null; permisos: { reportes?: boolean } }): boolean {
  if (!role) return false;
  return role !== 'owner' && role !== 'admin' && !permisos.reportes;
}

/** V2: lo cobrado en pesos y, aparte, en dólares (no se suman). CV-162: y las demás monedas, cada una aparte. */
export function montoConDolares(ars: number, usd?: number | null, otras?: Record<string, number> | null): string {
  const partes = [ars || (!usd && !otras) ? monto(ars) : null, usd ? monto(usd, 'USD') : null, ...Object.entries(otras ?? {}).filter(([, v]) => v).map(([m, v]) => monto(v, m))].filter(Boolean);
  return partes.length ? partes.join(' + ') : monto(0);
}

/** V2: el tiempo en una etapa: menos de un día va en horas (antes, "1 d" para todo). */
export function textoDias(dias: number | null | undefined): string {
  if (dias == null) return '—';
  if (dias < 1) return `${Math.max(1, Math.round(dias * 24))} h`;
  return `${Math.round(dias)} d`;
}

/** La frase que resume: cuántas entraron y cuántas se cerraron (son grupos distintos: no "de N, cerraste X"). */
export function fraseCorta(r: Pick<Reportes, 'resumen'>, t: Pick<TextosRubro, 'oportunidad' | 'oportunidades' | 'venta' | 'ventas'>) {
  const s = r.resumen;
  const n = s.oportunidades_nuevas;
  const o = n === 1 ? t.oportunidad : t.oportunidades.toLowerCase();
  const v = s.ganadas === 1 ? t.venta : t.ventas.toLowerCase();
  if (!n && !s.ganadas) return `En este período no entraron ${t.oportunidades.toLowerCase()}.`;
  const entraron = n === 1 ? `Entró 1 ${o}` : `Entraron ${n} ${o}`;
  if (!s.ganadas) return `${entraron} y todavía no cerraste ${t.ventas.toLowerCase()}.`;
  return n ? `${entraron} y cerraste ${s.ganadas} ${v}.` : `Cerraste ${s.ganadas} ${v}.`;
}

function minutos(m: number | null) {
  if (m == null) return '—';
  if (m < 1) return 'menos de 1 min';
  if (m < 60) return `${Math.round(m)} min`;
  if (m < 60 * 24) return `${Math.round(m / 60)} h`;
  return `${Math.round(m / 60 / 24)} días`;
}

function Grupos({
  filas,
  intermedia,
}: {
  filas: Reportes['por_rubro'];
  intermedia: string;
}) {
  const t = useTextos();
  if (!filas.length)
    return <Vacio compacto titulo="Sin datos en este período" />;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[420px] text-left text-sm">
        <thead className="border-b border-line-soft text-2xs text-ink-soft">
          <tr>
            <th className="px-4 py-2 font-medium" />
            <th className="px-3 py-2 text-right font-medium">
              {t.oportunidades}
            </th>
            <th className="px-3 py-2 text-right font-medium">
              Llegaron a {intermedia}
            </th>
            <th className="px-4 py-2 text-right font-medium">
              {t.venta === 'venta' ? 'Ganadas' : 'Cerradas'}
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line-soft">
          {filas.map((f) => (
            <tr key={f.nombre}>
              <td className="px-4 py-2.5">{f.nombre}</td>
              <td className="px-3 py-2.5 text-right tabular-nums">{f.total}</td>
              <td className="px-3 py-2.5 text-right tabular-nums">
                {f.avanzaron}{' '}
                <span className="text-2xs text-ink-soft">
                  ({Math.round((f.avanzaron / f.total) * 100)}%)
                </span>
              </td>
              <td className="px-4 py-2.5 text-right tabular-nums">
                {f.ganadas}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** "6 sept al 5 oct" */
const dfCorta = new Intl.DateTimeFormat('es-AR', { day: 'numeric', month: 'short' });
const fechaCorta = (v: string | Date) => dfCorta.format(new Date(v)).replace('.', '');
function rango(r: Reportes | null, periodo: string) {
  if (!r) return PERIODOS.find(([id]) => id === periodo)?.[1] ?? '';
  const hasta = new Date(Math.min(new Date(r.periodo.hasta).getTime(), Date.now()));
  return `${fechaCorta(r.periodo.desde)} al ${fechaCorta(hasta)}`;
}

/** Las cuatro cifras en fila, con líneas finas (en el celular, 2 × 2). */
function FilaCifras({ children }: { children: React.ReactNode }) {
  return (
    <dl
      className={cn(
        'grid grid-cols-2 gap-y-5 [&>*]:px-4 [&>*:nth-child(even)]:border-l [&>*:nth-child(even)]:border-line [&>*:nth-child(odd)]:ps-0',
        'sm:grid-cols-4 sm:[&>*]:border-l sm:[&>*]:border-line sm:[&>*]:px-6 sm:[&>*:first-child]:border-l-0 sm:[&>*:first-child]:ps-0 sm:[&>*:nth-child(odd):not(:first-child)]:ps-6',
      )}
    >
      {children}
    </dl>
  );
}

function ElegirPeriodo({ periodo, onCambio, r }: { periodo: string; onCambio: (p: string) => void; r: Reportes | null }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="inline-flex h-9 shrink-0 items-center gap-2 rounded-md border border-line bg-sheet ps-3 pe-2.5 text-sm lg:h-8 transition-colors hover:border-line-strong data-[state=open]:border-line-strong" aria-label="Período">
        <CalendarDays className="size-4 text-ink-soft" />
        <span className="tabular-nums">{rango(r, periodo)}</span>
        <ChevronDown className="size-4 text-ink-soft" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-44">
        <DropdownMenuRadioGroup value={periodo} onValueChange={onCambio}>
          {PERIODOS.map(([id, n]) => (
            <DropdownMenuRadioItem key={id} value={id}>
              {n}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function ElegirPersona({ persona, onCambio, equipo }: { persona: string | null; onCambio: (p: string | null) => void; equipo: MiembroCorto[] }) {
  const actual = persona ? equipo.find((m) => m.id === persona) : null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="hidden h-9 shrink-0 items-center gap-2 rounded-md border border-line bg-sheet ps-3 pe-2.5 text-sm lg:h-8 transition-colors hover:border-line-strong data-[state=open]:border-line-strong sm:inline-flex" aria-label="De quién">
        <Users className="size-4 text-ink-soft" />
        <span className={cn(actual && 'font-medium')}>{actual ? actual.name || actual.email : 'Todo el equipo'}</span>
        <ChevronDown className="size-4 text-ink-soft" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        <DropdownMenuRadioGroup value={persona ?? 'todos'} onValueChange={(v) => onCambio(v === 'todos' ? null : v)}>
          <DropdownMenuRadioItem value="todos">Todo el equipo</DropdownMenuRadioItem>
          {equipo.map((m) => (
            <DropdownMenuRadioItem key={m.id} value={m.id}>
              {m.name || m.email}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function ReportesPage() {
  const { workspace, role, permisos } = useWorkspace();
  const t = useTextos();
  const etapas = etapasDe(workspace);
  // 14/10: "Esta semana" de Hoy abre en 7 días (?periodo=7d), así los números coinciden
  const [params, setParams] = useSearchParams();
  const [periodo, setPeriodoEstado] = useState(() => (PERIODOS.some(([id]) => id === params.get('periodo')) ? params.get('periodo')! : '30d'));
  // 14/10: el período queda en la dirección, así Pipo explica el mismo que se está mirando
  const setPeriodo = (p: string) => {
    setPeriodoEstado(p);
    const nuevos = new URLSearchParams(params);
    nuevos.set('periodo', p);
    setParams(nuevos, { replace: true });
  };
  const [persona, setPersona] = useState<string | null>(null);
  const equipo = useEquipo();
  const [r, setR] = useState<Reportes | null>(null);
  const [error, setError] = useState<string | null>(null);
  // V3: sin el permiso de reportes no es un error: se dice quién los ve
  const sinPermiso = sinPermisoDeReportes({ role, permisos });
  const [rechazado, setRechazado] = useState(false);

  const cargar = useCallback(async () => {
    if (sinPermiso) return;
    setR(null);
    try {
      setR(await reportesApi.get(periodo, persona));
      setError(null);
    } catch (e) {
      if (e instanceof ApiError && e.status === 403) setRechazado(true);
      else setError((e as Error).message);
    }
  }, [periodo, persona, sinPermiso]);

  useEffect(() => {
    document.title = tituloDePagina('Reportes');
    cargar();
  }, [cargar]);

  // Un negocio solo de turnos ve el reporte de turnos; el resto, el de su embudo
  const soloTurnos = !!r?.turnos && !r.perfil.ventas;
  const { tipo: tipoTurnos, textos: textosTurnos } = useTipoNegocio();
  const cerradas = r ? r.resumen.ganadas + r.resumen.perdidas : 0;

  if (sinPermiso || rechazado)
    return (
      <div className="container-fluid flex max-w-[1240px] flex-col gap-8 pt-5 pb-12 lg:pt-8" data-reportes-sin-permiso>
        <Vacio titulo="Los reportes los ve quien administra" texto="Si los necesitás, pedile a quien administra el CRM que te dé el permiso en Configuración → Equipo y permisos." />
      </div>
    );

  return (
    <div className="container-fluid flex max-w-[1240px] flex-col gap-8 pt-5 pb-12 lg:gap-10 lg:pt-8">
      <header className="flex flex-col gap-5 lg:gap-6">
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-3">
            <p className="text-base text-ink-soft">Reportes</p>
            <div className="flex items-center gap-2">
              <ElegirPeriodo periodo={periodo} onCambio={setPeriodo} r={r} />
              {/* "Todo el equipo" o una persona: solo en ventas y con equipo */}
              {equipo.length > 1 && !soloTurnos && (
                <>
                  <span className="hidden h-6 w-px bg-line sm:block" aria-hidden="true" />
                  <ElegirPersona persona={persona} onCambio={setPersona} equipo={equipo} />
                </>
              )}
            </div>
          </div>
          <h1 className="max-w-[30ch] text-[1.75rem] leading-[2.125rem] font-semibold tracking-[-0.03em] text-balance sm:text-[2.25rem] sm:leading-[2.625rem]">
            {r ? (
              soloTurnos ? (
                fraseTurnos(r.turnos!, periodo, { ...textosTurnos, clases: tipoTurnos === 'clases' })
              ) : (
                fraseCorta(r, t)
              )
            ) : error ? (
              'No pudimos armar los reportes.'
            ) : (
              <span className="inline-block h-9 w-3/4 animate-pulse rounded-md bg-paper-2" aria-label="Cargando" />
            )}
          </h1>
        </div>
        {r && (
          <div className="flex flex-col gap-4 border-t border-line-soft pt-5 lg:pt-6">
            <FilaCifras>{soloTurnos ? <MetricasTurnos t={r.turnos!} /> : <MetricasVentas r={r} t={t} />}</FilaCifras>
            {soloTurnos && !!(r.turnos!.resumen.facturado || r.turnos!.resumen.facturado_usd) && <p className="text-2sm text-ink-soft">Lo facturado se calcula a precio de lista.</p>}
            {!soloTurnos && cerradas > 0 && (
              <p className="text-2sm text-ink-soft">
                La tasa se calcula sobre {cerradas} {cerradas === 1 ? `${t.oportunidad} cerrada` : `${t.oportunidades.toLowerCase()} cerradas`}.
              </p>
            )}
          </div>
        )}
      </header>

      {error && !r ? (
        <Vacio
          titulo="No pudimos cargar los reportes"
          texto={error}
          accion={
            <Button variant="outline" onClick={cargar}>
              Probar de nuevo
            </Button>
          }
        />
      ) : !r ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <Skeleton className="h-72 rounded-xl" />
          <Skeleton className="h-72 rounded-xl" />
        </div>
      ) : soloTurnos ? (
        <>
          <CuerpoTurnos t={r.turnos!} />
          <EntenderConPipo />
        </>
      ) : (
        <>
          <CuerpoVentas r={r} t={t} etapas={etapas} />
          {r.turnos && (
            <Seccion titulo="Turnos">
              <div className="mt-2 flex flex-col gap-8">
                <CuerpoTurnos t={r.turnos} />
              </div>
            </Seccion>
          )}
        </>
      )}
    </div>
  );
}

/** La caja de Pipo: "Entender estos números" y "Preguntarle a Pipo". */
function EntenderConPipo({ className }: { className?: string }) {
  return (
    <section className={cn('flex flex-wrap items-center gap-4', className)} aria-label="Pipo">
      <PipoCara tamano="lg" className="size-14 shrink-0 sm:size-16" />
      <div className="min-w-0 flex-1">
        <p className="text-base font-semibold">Entender estos números</p>
        <p className="text-2sm text-ink-soft">{PIPO} te ayuda a interpretar este reporte.</p>
      </div>
      <Button onClick={() => setAsistenteAbierto(true)}>Preguntarle a {PIPO}</Button>
    </section>
  );
}

/** "Qué revisar": lo mismo que "Para recuperar" en Hoy, con un link al embudo filtrado. */
function QueRevisar() {
  const [grupos, setGrupos] = useState<GrupoRecuperar[] | null>(null);
  useEffect(() => {
    iaTodosApi
      .recuperar(true)
      .then((x) => setGrupos(x.grupos.filter((g) => g.cantidad > 0)))
      .catch(() => setGrupos([]));
  }, []);
  if (!grupos) return <Skeleton className="h-16 rounded-xl" />;
  if (!grupos.length)
    return (
      <p className="flex items-center gap-3 text-sm text-ink-soft">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-verde-bg text-verde">
          <Check className="size-4" />
        </span>
        Nada para revisar: todas tienen su próximo paso al día.
      </p>
    );
  return (
    <ul className="flex flex-col gap-4">
      {grupos.slice(0, 2).map((g) => (
        <li key={g.id} className="flex items-start gap-3">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-ambar text-white" aria-hidden="true">
            <AlertCircle className="size-4" strokeWidth={2.25} />
          </span>
          <div className="min-w-0">
            <p className="text-base">
              {g.titulo} <span className="text-ink-soft tabular-nums">· {g.cantidad}</span>
            </p>
            <p className="text-2sm text-ink-soft">
              {g.ayuda}{' '}
              <Link to="/crm/embudo?recuperar=1" className="font-medium text-violeta hover:underline">
                Verlas
              </Link>
            </p>
          </div>
        </li>
      ))}
    </ul>
  );
}

function MetricasVentas({ r, t }: { r: Reportes; t: TextosRubro }) {
  return (
    <>
      <Metrica
        titulo="Tasa de cierre"
        valor={r.resumen.tasa_cierre != null ? `${r.resumen.tasa_cierre}%` : '—'}
        nota={`${r.resumen.ganadas} ${t.venta === 'venta' ? (r.resumen.ganadas === 1 ? 'ganada' : 'ganadas') : t.ventas.toLowerCase()} de ${r.resumen.ganadas + r.resumen.perdidas} ${r.resumen.ganadas + r.resumen.perdidas === 1 ? 'cerrada' : 'cerradas'}.`}
      />
      <Metrica
        titulo="Tiempo hasta cerrar"
        valor={
          r.resumen.ciclo_dias != null
            ? `${Math.round(r.resumen.ciclo_dias)} ${Math.round(r.resumen.ciclo_dias) === 1 ? 'día' : 'días'}`
            : '—'
        }
        nota={
          t.venta === 'venta'
            ? 'desde que entra hasta que se gana'
            : `desde la ${t.oportunidad} hasta la ${t.venta}`
        }
      />
      <Metrica
        titulo="Primera respuesta"
        valor={minutos(r.resumen.primera_respuesta_min)}
        nota={
          r.resumen.primera_respuesta_persona_min != null
            ? `de una persona: ${minutos(r.resumen.primera_respuesta_persona_min)}`
            : r.resumen.primera_respuesta_min != null
              ? 'contando al agente'
              : 'todavía sin charlas en el período'
        }
      />
      <Metrica
        titulo={t.reuniones}
        valor={String(r.resumen.reuniones)}
        nota={
          r.resumen.reuniones_bot
            ? `${r.resumen.reuniones_bot} las agendó el agente`
            : `${r.resumen.charlas_nuevas} charlas nuevas`
        }
      />
    </>
  );
}

/** "Qué genera ventas": por canal, con su logo. Compu: tabla con total; celular: lista. */
function PorCanal({ filas, t }: { filas: Reportes['plata_por_origen']; t: TextosRubro }) {
  const conMonto = filas.some((f) => f.monto !== undefined);
  const visibles = filas.filter((f) => f.oportunidades > 0 || f.ganadas > 0);
  if (!visibles.length) return <Vacio compacto titulo="Sin datos en este período" />;
  const total = visibles.reduce((a, f) => ({ o: a.o + f.oportunidades, g: a.g + f.ganadas, m: a.m + (f.monto ?? 0), u: a.u + (f.monto_usd ?? 0) }), { o: 0, g: 0, m: 0, u: 0 });
  const logo = (f: (typeof filas)[number]) => (f.canal ? <LogoCanal canal={f.canal} className="size-5" /> : <span className="size-5 shrink-0" />);
  return (
    <>
      <div className="hidden overflow-hidden rounded-2xl border border-borde-suave bg-panel shadow-apoyado sm:block" data-plata-por-origen>
        <table className="w-full text-left text-sm">
          <thead className="border-b border-line-soft text-2xs text-ink-soft">
            <tr>
              <th className="px-4 py-2.5 font-medium">Canal</th>
              <th className="px-3 py-2.5 text-right font-medium">{t.oportunidades}</th>
              <th className="px-3 py-2.5 text-right font-medium">{t.venta === 'venta' ? 'Ganadas' : 'Cerradas'}</th>
              {conMonto && <th className="px-4 py-2.5 text-right font-medium">Monto</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-line-soft">
            {visibles.map((f) => (
              <tr key={f.nombre}>
                <td className="px-4 py-3">
                  <span className="flex items-center gap-2.5">
                    {logo(f)}
                    {f.nombre}
                  </span>
                </td>
                <td className="px-3 py-3 text-right tabular-nums">{f.oportunidades}</td>
                <td className="px-3 py-3 text-right tabular-nums">{f.ganadas}</td>
                {conMonto && <td className="px-4 py-3 text-right tabular-nums">{montoConDolares(f.monto ?? 0, f.monto_usd, f.monto_otras)}</td>}
              </tr>
            ))}
            <tr className="bg-paper-2/70 font-semibold">
              <td className="px-4 py-3">Total</td>
              <td className="px-3 py-3 text-right tabular-nums">{total.o}</td>
              <td className="px-3 py-3 text-right tabular-nums">{total.g}</td>
              {conMonto && <td className="px-4 py-3 text-right tabular-nums">{montoConDolares(total.m, total.u)}</td>}
            </tr>
          </tbody>
        </table>
      </div>
      <ul className="flex flex-col divide-y divide-line-soft sm:hidden">
        {visibles.map((f) => (
          <li key={f.nombre} className="flex items-center gap-3 py-3">
            {logo(f)}
            <div className="min-w-0 flex-1">
              <p className="text-base">{f.nombre}</p>
              <p className="text-2sm text-ink-soft">
                {f.oportunidades} {f.oportunidades === 1 ? t.oportunidad : t.oportunidades.toLowerCase()} · {f.ganadas} {f.ganadas === 1 ? 'ganada' : 'ganadas'}
              </p>
            </div>
            {conMonto && <span className="text-base tabular-nums">{montoConDolares(f.monto ?? 0, f.monto_usd, f.monto_otras)}</span>}
          </li>
        ))}
        <li className="flex items-center justify-between py-3 text-base font-semibold">
          <span>Total</span>
          {conMonto ? <span className="tabular-nums">{montoConDolares(total.m, total.u)}</span> : <span className="tabular-nums">{total.g} {total.g === 1 ? 'ganada' : 'ganadas'}</span>}
        </li>
      </ul>
    </>
  );
}

/** El título de un bloque con su aclaración debajo. */
function Titulo({ titulo, detalle }: { titulo: React.ReactNode; detalle?: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <h2 className="text-titulo font-semibold">{titulo}</h2>
      {detalle && <p className="text-sm text-ink-soft">{detalle}</p>}
    </div>
  );
}

function CuerpoVentas({ r, t, etapas }: { r: Reportes; t: TextosRubro; etapas: ReturnType<typeof etapasDe> }) {
  const o = t.oportunidades.toLowerCase();
  const primero = r.embudo[0]?.cantidad ?? 0;
  const maxDias = Math.max(0, ...r.tiempo_por_etapa.map((x) => x.dias ?? 0));
  const inmobiliaria = r.perfil.principal === 'inmobiliaria';
  const esCompu = useEsCompu();
  return (
    <>
      <div className="grid gap-10 lg:grid-cols-2 lg:gap-0 [&>*]:min-w-0">
        <section className="flex flex-col gap-5 lg:pe-10">
          <Titulo titulo="Hasta dónde llegan" detalle={`Del mismo grupo de ${primero} ${primero === 1 ? t.oportunidad : o}, cuántas llegaron a cada etapa (acumulado).`} />
          {primero ? (
            <div className="flex flex-col gap-4">
              {r.embudo.map((e, i) => (
                <div key={e.id} className="flex items-center gap-4" title={i > 0 && e.paso != null ? `${e.paso}% pasó desde la etapa anterior` : undefined}>
                  <span className="w-24 shrink-0 truncate text-sm sm:w-28">{e.nombre}</span>
                  <Barra valor={e.cantidad} maximo={primero} tono="verde" gruesa />
                  <span className="w-8 shrink-0 text-right text-sm tabular-nums">{e.cantidad}</span>
                </div>
              ))}
            </div>
          ) : (
            <Vacio compacto titulo={`No entraron ${o} en este período`} texto="Probá con un período más largo." />
          )}
        </section>
        <section className="flex flex-col gap-5 border-line-soft max-lg:border-t max-lg:pt-8 lg:border-l lg:ps-10">
          <Titulo
            titulo={esCompu ? (t.venta === 'venta' ? 'Qué genera ventas' : `Qué genera ${t.ventas.toLowerCase()}`) : `${mayuscula(t.ventas)} por canal`}
            detalle={`Canales por los que llegaron las ${o} y sus resultados.`}
          />
          <PorCanal filas={r.plata_por_origen ?? []} t={t} />
        </section>
      </div>

      <div className="grid gap-8 border-t border-line-soft pt-8 lg:grid-cols-2 lg:gap-0 [&>*]:min-w-0">
        <section className="flex flex-col gap-4 lg:pe-10">
          <h2 className="text-titulo font-semibold">Qué revisar</h2>
          <QueRevisar />
        </section>
        <EntenderConPipo className="border-line-soft max-lg:border-t max-lg:pt-8 lg:border-l lg:ps-10" />
      </div>

      {/* Lo demás, más abajo. CV-116 (10/10): cada bloque en su tarjeta, parejas de a dos con el mismo alto */}
      <div className="flex flex-col gap-8 border-t border-line-soft pt-8">
        <h2 className="text-titulo font-semibold">Más detalle</h2>
        <div className="@container">
        <div className="grid gap-x-12 gap-y-10 @3xl:grid-cols-2 [&>*]:min-w-0">
          <Seccion titulo="Por qué se descartan" cantidad={r.resumen.perdidas} caja="lista">
            <ListaBarras filas={r.motivos} tono="rojo" vacio="No se descartó ninguna" ancho="w-[45%]" />
          </Seccion>

          <Seccion titulo="Cuánto tardan en cada etapa" caja="lista">
            {r.tiempo_por_etapa.some((x) => x.casos) ? (
              <div className="flex flex-col gap-2.5">
                {r.tiempo_por_etapa.map((x) => {
                  const lento = x.dias != null && x.dias > diasFrio(etapaPorId(x.id, etapas));
                  return (
                    <div key={x.id} className="flex items-center gap-3">
                      <span className="w-[120px] shrink-0 truncate text-sm">{x.nombre}</span>
                      <Barra valor={x.dias ?? 0} maximo={maxDias} tono={lento ? 'ambar' : 'ink'} />
                      <span className={cn('w-16 shrink-0 text-right text-2sm tabular-nums', lento && 'font-semibold text-ambar')}>{textoDias(x.dias)}</span>
                    </div>
                  );
                })}
                {/* V2: lo del amarillo, solo si hay alguna etapa en amarillo */}
                <p className="text-2xs text-ink-soft">
                  Mitad de los casos.{r.tiempo_por_etapa.some((x) => x.dias != null && x.dias > diasFrio(etapaPorId(x.id, etapas))) && ' En amarillo, las etapas donde se quedan más de lo recomendado.'}
                </p>
              </div>
            ) : (
              <Vacio compacto titulo="Todavía no hay cambios de etapa" texto={`Se calcula a medida que las ${o} avanzan.`} />
            )}
          </Seccion>

          {r.por_necesidad.length > 0 && (
            <Seccion titulo={inmobiliaria ? 'Qué buscan' : 'Qué necesitan'} caja="tabla">
              <Grupos filas={r.por_necesidad} intermedia={r.etapa_intermedia} />
            </Seccion>
          )}

          {inmobiliaria ? (
            <Seccion titulo="Zonas más pedidas" caja="tabla">
              <Grupos filas={r.por_zona} intermedia={r.etapa_intermedia} />
            </Seccion>
          ) : (
            <Seccion titulo="Qué rubros responden" caja="tabla">
              <Grupos filas={r.por_rubro} intermedia={r.etapa_intermedia} />
            </Seccion>
          )}

          <Seccion titulo="De dónde llegan" caja="tabla">
            <Grupos filas={r.por_origen} intermedia={r.etapa_intermedia} />
          </Seccion>

          <Seccion titulo="Quién responde los mensajes" caja="lista">
            <ListaBarras filas={r.quien_responde} tono="ink" vacio="Sin mensajes en este período" pie={`${r.resumen.mensajes_recibidos} mensajes recibidos y ${r.resumen.tareas_hechas} tareas hechas en el período.`} />
          </Seccion>
        </div>
        </div>
      </div>

      <p className="text-2xs text-ink-soft">
        Los números salen del historial de cada {t.oportunidad}. Para que sean confiables, movelas de etapa en{' '}
        <Link to="/crm/embudo" className="underline">
          {t.embudo}
        </Link>{' '}
        y anotá el motivo cuando se descartan.
      </p>
    </>
  );
}
