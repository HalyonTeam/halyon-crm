/**
 * Hoy de ventas y de inmobiliaria (04/10, maquetas hoy-ventas-v2,
 * hoy-inmobiliaria, 09-hoy-ventas-movil y 12-hoy-inmobiliaria-movil).
 * Ventas: Para avanzar hoy (quién espera respuesta, con el logo del canal),
 * Oportunidades que necesitan seguimiento y Esta semana; al costado, Tu
 * agenda, Pipo y las tareas de hoy. Inmobiliaria: Consultas para mover hoy,
 * Para recuperar (las quietas, sin repetir: I5), las visitas de hoy, Pipo,
 * Esta semana y las consultas por etapa.
 */
import { TarjetaPasos } from './primeros-pasos';
import { useState } from 'react';
import { CalendarDays, Check, ChevronRight, Target } from '@/components/iconos';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { Chip, Cifra, Cifras } from '@/components/halyon/piezas';
import { LogoCanal } from '@/components/halyon/logos-canales';
import { PIPO, PipoPose } from '@/components/halyon/pipo';
import { useWorkspace } from '@/crm/hooks/use-workspace';
import { setAsistenteAbierto } from '@/crm/lib/asistente-store';
import { refrescarAlertas } from '@/crm/lib/alertas-store';
import { nombreCharla } from '@/crm/pages/conversaciones/util';
import { etapaPorId, etapasDe } from '@/crm/lib/embudo';
import { linkEsperan } from '@/crm/lib/link-esperan';
import { camposDe, nombreNecesidad, type useTextos } from '@/crm/lib/rubro';
import { iniciales } from '@/crm/layout/components/workspace-badge';
import { conversacionesApi, iaTodosApi, tasksApi, type BorradorSeguimiento, type DatosHoy, type HoyTarea, type OportunidadHoy } from '@/lib/crm-api';
import { hora, monto, plural } from '@/lib/formato';
import { cn } from '@/lib/utils';
import { Mas, TituloBloque, type OpcionMas } from './comun';
import { Borrador } from './recuperar';
import type { Moneda } from '@/lib/monedas';

type Esperan = DatosHoy['esperan'][number];
type Motivo = 'atrasada' | 'hoy' | 'sin_paso' | 'quieta';
type Fila = { o: OportunidadHoy; motivo: Motivo };

const DIA = 86_400_000;
/** "6 días", "1 día", "3 h", "20 min". */
function tiempoDesde(iso: string | null | undefined): string {
  if (!iso) return '';
  const ms = Date.now() - new Date(iso).getTime();
  if (ms >= DIA) return plural(Math.floor(ms / DIA), 'día', 'días');
  if (ms >= 3_600_000) return `${Math.floor(ms / 3_600_000)} h`;
  return `${Math.max(1, Math.floor(ms / 60_000))} min`;
}
const viejo = (iso: string | null | undefined) => !!iso && Date.now() - new Date(iso).getTime() >= DIA;
const montoAr = (n: number | null | undefined, moneda: Moneda | null = 'ARS') => (n ? monto(n, moneda ?? 'ARS').replace('$', moneda === 'USD' ? 'USD' : 'ARS').replace('USD US', 'USD') : '');

/** El nombre de quien escribe: el mismo de Chats (A5: el contacto, su perfil o "Alguien en Instagram"; nunca "fb:seed-3001"). */
const nombreDeCharla = (c: Esperan): string => nombreCharla(c) || 'Sin nombre';

function Iniciales({ nombre, className }: { nombre: string; className?: string }) {
  return (
    <span className={cn('flex size-8 shrink-0 items-center justify-center rounded-full bg-paper-2 text-2xs font-semibold text-ink-soft', className)} aria-hidden="true">
      {iniciales(nombre.replace(/[^\p{L}\s]/gu, ' ')) || '·'}
    </span>
  );
}

const opcionesOportunidad = (o: OportunidadHoy): OpcionMas[] => [
  { texto: 'Abrir en el embudo', to: `/crm/embudo?oportunidad=${o.id}` },
  !!o.contact && { texto: 'Ver la ficha', to: linkContacto(o) },
  !!linkChatDe(o) && { texto: 'Ir a la charla', to: linkChatDe(o)! },
];

const linkContacto = (o: { contact: { id: string } | null }) => (o.contact ? `/crm/contactos/${o.contact.id}` : '/crm/embudo');
const linkChatDe = (o: OportunidadHoy) => (o.contact?.phone ? `/crm/chats?contacto=${encodeURIComponent(o.contact.phone)}` : null);

// ─── Para avanzar hoy (ventas) ──────────────────────────────────────────────

function ParaAvanzar({ esperan }: { esperan: Esperan[] }) {
  // Las que se archivan desde el ⋮ salen de la lista al toque
  const [archivadas, setArchivadas] = useState<string[]>([]);
  const filas = esperan.filter((c) => !archivadas.includes(c.id)).slice(0, 5);
  const opcionesCharla = (c: Esperan): OpcionMas[] => [
    { texto: 'Abrir la charla', to: `/crm/chats?charla=${c.id}` },
    !!c.contact && { texto: 'Ver la ficha', to: `/crm/contactos/${c.contact.id}` },
    {
      texto: 'Archivar',
      accion: () => {
        setArchivadas((xs) => [...xs, c.id]);
        conversacionesApi
          .cambiar(c.id, { estado: 'archivada' })
          .then(() => {
            refrescarAlertas();
            toast.success('Charla archivada', { description: 'Si vuelve a escribir, aparece de nuevo.' });
          })
          .catch((e) => {
            setArchivadas((xs) => xs.filter((x) => x !== c.id));
            toast.error((e as Error).message);
          });
      },
    },
  ];
  return (
    <section className="flex flex-col gap-2">
      <TituloBloque titulo="Para avanzar hoy" grande link={linkEsperan(esperan)} textoLink="Ver todas" />
      {filas.length === 0 ? (
        <p className="py-2 text-sm text-ink-soft">Nadie espera respuesta. Si escribe alguien, aparece acá.</p>
      ) : (
        <>
          {/* 04/10: el último mensaje va debajo del nombre y "Próximo paso" aparece recién en pantallas anchas (desde 1400 px), así entra en 19" y en 22" */}
          <table className="hidden w-full table-fixed text-2sm lg:table">
            <thead>
              <tr className="border-b border-line-soft text-left text-2xs text-ink-soft">
                <th scope="col" className="py-2 pe-4 font-normal">Cliente</th>
                <th scope="col" className="w-14 py-2 pe-4 font-normal">Canal</th>
                <th scope="col" className="w-16 py-2 pe-4 font-normal">Hace</th>
                <th scope="col" className="hidden w-[26%] py-2 pe-4 font-normal min-[1400px]:table-cell">Próximo paso</th>
                <th scope="col" className="w-[7.25rem] py-2 pe-4 font-normal">Acción</th>
                <th scope="col" className="w-10 py-2 font-normal"><span className="sr-only">Más</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line-soft">
              {filas.map((c) => {
                const nombre = nombreDeCharla(c);
                return (
                  <tr key={c.id}>
                    <td className="py-3 pe-4">
                      <span className="flex min-w-0 items-center gap-3">
                        <Iniciales nombre={nombre} />
                        <span className="min-w-0">
                          <span className="block truncate font-semibold">{nombre}</span>
                          <span className="block truncate text-2xs text-ink-soft">{c.ultimo_mensaje_texto || 'Mandó un archivo'}</span>
                        </span>
                      </span>
                    </td>
                    <td className="py-3 pe-4">
                      <LogoCanal canal={c.canal} className="size-6" />
                    </td>
                    <td className={cn('py-3 pe-4 whitespace-nowrap', viejo(c.esperando_desde) && 'text-rojo')}>{tiempoDesde(c.esperando_desde)}</td>
                    <td className="hidden py-3 pe-4 min-[1400px]:table-cell">
                      <span className="line-clamp-2">{c.proximo_paso || 'Responder consulta'}</span>
                    </td>
                    <td className="py-3 pe-4">
                      <Button asChild size="sm" variant="outline" className="w-[5.75rem]">
                        <Link to={`/crm/chats?charla=${c.id}`}>Responder</Link>
                      </Button>
                    </td>
                    <td className="py-3">
                      <Mas etiqueta={`Más de ${nombre}`} opciones={opcionesCharla(c)} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {/* Celular: todas las filas iguales, con flecha (la fila entera abre la charla) */}
          <ul className="divide-y divide-line-soft lg:hidden">
            {filas.map((c) => {
              const nombre = nombreDeCharla(c);
              return (
                <li key={c.id}>
                  <Link to={`/crm/chats?charla=${c.id}`} className="flex items-center gap-3 py-3.5">
                    <Iniciales nombre={nombre} className="size-10 text-2sm" />
                    <span className="w-[5.75rem] min-w-0 shrink-0">
                      <span className="block truncate text-base font-semibold">{nombre}</span>
                      <span className="block truncate text-2sm text-ink-soft">{c.contact?.company || 'Particular'}</span>
                    </span>
                    <LogoCanal canal={c.canal} className="size-7" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-2sm">{c.proximo_paso || 'Consulta pendiente'}</span>
                      <span className={cn('block text-2sm', viejo(c.esperando_desde) ? 'text-rojo' : 'text-ink-soft')}>Hace {tiempoDesde(c.esperando_desde)}</span>
                    </span>
                    <ChevronRight className="size-5 shrink-0 text-ink-faint" aria-hidden="true" />
                  </Link>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
}

// ─── Oportunidades (ventas) y consultas (inmobiliaria) ──────────────────────

function motivoTexto(f: Fila): string {
  if (f.motivo === 'atrasada') return f.o.proxima_accion ? `Paso atrasado: ${f.o.proxima_accion}` : 'Paso atrasado';
  if (f.motivo === 'hoy') return f.o.proxima_accion ?? 'Paso para hoy';
  if (f.motivo === 'sin_paso') return 'Sin próximo paso';
  return `Sin movimiento hace ${plural(f.o.dias_en_etapa, 'día', 'días')}`;
}

function OportunidadesSeguimiento({ filas }: { filas: Fila[] }) {
  const { workspace } = useWorkspace();
  const etapas = etapasDe(workspace);
  return (
    <section className="flex flex-col gap-2">
      <TituloBloque titulo="Oportunidades para mirar hoy" grande link="/crm/embudo" textoLink="Ver todas" />
      {filas.length === 0 ? (
        <p className="py-2 text-sm text-ink-soft">Todas las oportunidades tienen un próximo paso al día.</p>
      ) : (
        <table className="w-full text-2sm">
          <thead>
            <tr className="border-b border-line-soft text-left text-2xs text-ink-soft">
              {['Cliente', 'Etapa', 'Motivo', 'Valor', 'Último contacto', ''].map((c, i) => (
                <th key={i} scope="col" className={cn('py-2 pe-4 font-normal', i === 5 && 'w-8 pe-0')}>
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line-soft">
            {filas.slice(0, 5).map((f) => {
              const nombre = f.o.contact?.name ?? f.o.title;
              return (
                <tr key={f.o.id}>
                  <td className="py-3 pe-4">
                    <span className="flex items-center gap-3">
                      <Iniciales nombre={nombre} />
                      <span className="max-w-[10rem] truncate font-medium">{f.o.contact?.company || nombre}</span>
                    </span>
                  </td>
                  <td className="py-3 pe-4">
                    <Chip>{etapaPorId(f.o.stage, etapas).nombre}</Chip>
                  </td>
                  <td className="max-w-[13rem] py-3 pe-4 text-ink-soft">
                    <span className="line-clamp-2">{motivoTexto(f)}</span>
                  </td>
                  <td className="py-3 pe-4 whitespace-nowrap tabular-nums">{montoAr(f.o.monto, f.o.moneda)}</td>
                  <td className={cn('py-3 pe-4 whitespace-nowrap', viejo(f.o.updated_at) && 'text-rojo')}>{f.o.updated_at ? `hace ${tiempoDesde(f.o.updated_at)}` : ''}</td>
                  <td className="py-3">
                    <Mas etiqueta={`Más de ${nombre}`} opciones={opcionesOportunidad(f.o)} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </section>
  );
}

/** Lo que busca una consulta: "Alquilar · 2 ambientes". */
function busca(o: OportunidadHoy, workspace: Parameters<typeof camposDe>[0]): string {
  const partes: string[] = [];
  const n = nombreNecesidad(o.necesidad, workspace);
  if (n) partes.push(n);
  const defs = camposDe(workspace);
  for (const [k, v] of Object.entries(o.campos ?? {})) {
    if (v == null || v === '' || typeof v === 'boolean') continue;
    const def = defs.find((d) => d.id === k);
    partes.push(typeof v === 'number' && def ? `${v} ${def.nombre.toLowerCase()}` : String(v));
    if (partes.length >= 2) break;
  }
  return partes.join(' · ');
}

function Vencimiento({ f }: { f: Fila }) {
  const at = f.o.proxima_accion_at;
  if (f.motivo === 'sin_paso') return <span className="whitespace-nowrap text-ambar">Sin próximo paso</span>;
  if (!at) return null;
  const fecha = new Date(at);
  const ayer = new Date(Date.now() - DIA).toDateString() === fecha.toDateString();
  if (f.motivo === 'atrasada') return <span className="whitespace-nowrap text-rojo">{ayer ? 'Venció ayer' : `Venció hace ${tiempoDesde(at)}`}</span>;
  return <span className="whitespace-nowrap text-ambar">Hoy {hora(at)}</span>;
}

function ConsultasParaMover({ filas, textos }: { filas: Fila[]; textos: ReturnType<typeof useTextos> }) {
  const { workspace } = useWorkspace();
  const etapas = etapasDe(workspace);
  return (
    <section className="flex flex-col gap-2">
      <TituloBloque titulo={`${textos.oportunidades} para mover hoy`} grande detalle={`Cada ${textos.oportunidad} necesita un próximo paso.`} link="/crm/embudo" textoLink="Ver todas" />
      {filas.length === 0 ? (
        <p className="py-2 text-sm text-ink-soft">Todas tienen un próximo paso al día.</p>
      ) : (
        <>
          <table className="hidden w-full table-fixed text-2sm lg:table">
            <colgroup>
              <col className="w-[22%]" />
              <col className="w-10" />
              <col className="w-[18%]" />
              <col className="w-[13%]" />
              <col />
              <col className="w-[7.5rem]" />
              <col className="w-8" />
            </colgroup>
            <thead>
              <tr className="border-b border-line-soft text-left text-2xs text-ink-soft">
                {['Cliente', '', 'Busca', 'Etapa', 'Próximo paso', 'Acción', ''].map((c, i) => (
                  <th key={i} scope="col" className={cn('py-2 pe-3 font-normal', i === 6 && 'pe-0')}>
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line-soft">
              {filas.slice(0, 5).map((f, i) => {
                const nombre = f.o.contact?.name ?? f.o.title;
                const chat = linkChatDe(f.o);
                return (
                  <tr key={f.o.id}>
                    <td className="py-3 pe-3">
                      <span className="flex min-w-0 items-center gap-3">
                        <Iniciales nombre={nombre} />
                        <span className="min-w-0 truncate font-semibold">{nombre}</span>
                      </span>
                    </td>
                    <td className="py-3 pe-3">
                      <LogoCanal canal={f.o.channel ?? f.o.contact?.source} className="size-6" />
                    </td>
                    <td className="truncate py-3 pe-3 text-ink-soft">{busca(f.o, workspace)}</td>
                    <td className="truncate py-3 pe-3">{etapaPorId(f.o.stage, etapas).nombre}</td>
                    <td className="py-3 pe-3">
                      <span className="block truncate">{f.o.proxima_accion ?? 'Definir el próximo paso'}</span>
                      <Vencimiento f={f} />
                    </td>
                    <td className="py-3 pe-3">
                      {i === 0 && chat ? (
                        <Button asChild size="sm" className="w-[5.75rem]">
                          <Link to={chat}>Abrir chat</Link>
                        </Button>
                      ) : (
                        <Button asChild size="sm" variant="outline" className="w-[5.75rem]">
                          <Link to={linkContacto(f.o)}>Ver ficha</Link>
                        </Button>
                      )}
                    </td>
                    <td className="py-3">
                      <Mas etiqueta={`Más de ${nombre}`} opciones={opcionesOportunidad(f.o)} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {/* Celular: una tarjeta por consulta, con su botón */}
          <ul className="flex flex-col gap-3 lg:hidden">
            {filas.slice(0, 3).map((f, i) => {
              const nombre = f.o.contact?.name ?? f.o.title;
              const chat = linkChatDe(f.o);
              return (
                <li key={f.o.id} className="flex flex-col gap-3 rounded-2xl border border-borde-suave bg-panel shadow-apoyado p-4 sm:p-5">
                  <div className="flex items-start gap-3">
                    <Iniciales nombre={nombre} className="size-10 text-2sm" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-base font-medium">{nombre}</span>
                      <span className="block truncate text-2sm text-ink-soft">{busca(f.o, workspace) || f.o.proxima_accion}</span>
                      <span className="text-2sm">
                        <Vencimiento f={f} />
                      </span>
                    </span>
                    <Mas etiqueta={`Más de ${nombre}`} opciones={opcionesOportunidad(f.o)} />
                  </div>
                  {i === 0 && chat ? (
                    <Button asChild className="w-full">
                      <Link to={chat}>Abrir chat</Link>
                    </Button>
                  ) : (
                    <Button asChild variant="outline" className="w-full">
                      <Link to={linkContacto(f.o)}>Ver ficha</Link>
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
}

function ParaRecuperar({ filas, textos }: { filas: Fila[]; textos: ReturnType<typeof useTextos> }) {
  const { workspace } = useWorkspace();
  if (!filas.length) return null;
  return (
    <section className="flex flex-col gap-2">
      <TituloBloque titulo="Para recuperar" grande detalle={`${plural(filas.length, textos.oportunidad, textos.oportunidades.toLowerCase())} sin movimiento hace más días de lo normal en su etapa.`} link="/crm/embudo" textoLink="Ver todas" />
      <ul className="divide-y divide-line-soft rounded-2xl border border-borde-suave bg-panel shadow-apoyado px-4">
        {filas.slice(0, 3).map((f) => {
          const nombre = f.o.contact?.name ?? f.o.title;
          return (
            <li key={f.o.id} className="flex items-center gap-4 py-2.5 text-2sm">
              <Iniciales nombre={nombre} />
              <span className="w-32 truncate font-semibold">{nombre}</span>
              <LogoCanal canal={f.o.channel ?? f.o.contact?.source} className="size-6" />
              <span className="w-40 truncate text-ink-soft">{busca(f.o, workspace)}</span>
              <span className="min-w-0 flex-1 truncate">{motivoTexto(f)}</span>
              <Button asChild size="sm" variant="outline">
                <Link to={linkContacto(f.o)}>Ver ficha</Link>
              </Button>
              <Mas etiqueta={`Más de ${nombre}`} opciones={opcionesOportunidad(f.o)} />
            </li>
          );
        })}
      </ul>
    </section>
  );
}

// ─── Agenda, visitas y tareas ───────────────────────────────────────────────

type Reunion = DatosHoy['reuniones'][number];

function TuAgenda({ reuniones, titulo = 'Tu agenda', textoVacio = 'No tenés reuniones hoy.' }: { reuniones: Reunion[]; titulo?: string; textoVacio?: string }) {
  const ahora = Date.now();
  return (
    <section className="flex flex-col gap-2">
      <TituloBloque titulo={titulo} grande link="/crm/agenda" textoLink="Ir a la agenda" />
      {reuniones.length === 0 ? (
        <p className="py-2 text-sm text-ink-soft">{textoVacio}</p>
      ) : (
        <ul className="divide-y divide-line-soft">
          {reuniones.map((r) => {
            const enCurso = new Date(r.inicio).getTime() - 15 * 60_000 <= ahora && new Date(r.fin).getTime() > ahora;
            return (
              <li key={r.id} className="flex items-center gap-3 py-3.5">
                <span className="w-12 shrink-0 text-sm font-semibold tabular-nums">{hora(r.inicio)}</span>
                <span className={cn('size-2.5 shrink-0 rounded-full', r.estado === 'confirmada' || r.meet_url ? 'bg-verde' : 'bg-ink-faint')} aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{r.titulo}</span>
                  <span className="block truncate text-2sm text-ink-soft">{r.meet_url ? 'Videollamada de Google Meet' : (r.contact?.name ?? '')}</span>
                </span>
                {r.meet_url && enCurso && (
                  <Button asChild size="sm" variant="outline">
                    <a href={r.meet_url} target="_blank" rel="noopener noreferrer">
                      Unirme
                    </a>
                  </Button>
                )}
                <Mas etiqueta={`Más de ${r.titulo}`} opciones={[{ texto: 'Ver en la agenda', to: '/crm/agenda' }, !!r.contact && { texto: 'Ver la ficha', to: `/crm/contactos/${r.contact.id}` }]} />
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/**
 * Visitas y tasaciones de hoy, como una línea de tiempo (la maqueta): la hora
 * de inicio y fin, un punto sobre una línea continua y la visita. En el
 * celular, la misma línea con una flecha en vez del botón.
 */
function VisitasDeHoy({ reuniones, celular = false, titulo = 'Visitas y tasaciones de hoy', detalle }: { reuniones: Reunion[]; celular?: boolean; titulo?: string; detalle?: string }) {
  return (
    <section className="flex flex-col gap-3">
      <TituloBloque titulo={titulo} detalle={detalle} grande link="/crm/agenda" textoLink="Ir a la agenda" />
      {reuniones.length === 0 ? (
        <p className="py-2 text-sm text-ink-soft">No hay visitas para hoy.</p>
      ) : (
        <ol className="relative flex flex-col">
          {/* La línea del tiempo, de la primera a la última */}
          <span className="absolute top-2 bottom-2 left-[65.5px] w-px bg-line-strong" aria-hidden="true" />
          {reuniones.map((r) => {
            const tasacion = /tasaci/i.test(r.titulo);
            const contenido = (
              <>
                <span className="w-11 shrink-0 text-2sm leading-5 font-medium tabular-nums">
                  {hora(r.inicio)}
                  <span className="block font-normal text-ink-soft">{hora(r.fin)}</span>
                </span>
                <span className="relative z-[1] mt-1.5 flex w-3 shrink-0 justify-center">
                  <span className={cn('size-2.5 rounded-full ring-4 ring-paper', tasacion ? 'bg-amarillo' : 'bg-ink-soft')} aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{r.titulo}</span>
                  <span className="block truncate text-2sm text-ink-soft">{r.contact?.name ?? ''}</span>
                </span>
              </>
            );
            return (
              <li key={r.id} className="border-b border-line-soft py-3 first:pt-0 last:border-0 last:pb-0">
                {celular ? (
                  <Link to="/crm/agenda" className="flex items-start gap-4">
                    {contenido}
                    <ChevronRight className="mt-1 size-5 shrink-0 text-ink-faint" aria-hidden="true" />
                  </Link>
                ) : (
                  <div className="flex items-start gap-4">
                    {contenido}
                    <Button asChild size="sm" variant="outline" className="shrink-0">
                      <Link to={r.contact ? `/crm/contactos/${r.contact.id}` : '/crm/agenda'}>{tasacion ? 'Ver ficha' : 'Ver visita'}</Link>
                    </Button>
                    <Mas etiqueta={`Más de ${r.titulo}`} opciones={[{ texto: 'Ver en la agenda', to: '/crm/agenda' }, !!r.contact && { texto: 'Ver la ficha', to: `/crm/contactos/${r.contact.id}` }]} />
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

function TareaFila({ t, onHecha }: { t: HoyTarea; onHecha: (id: string) => void }) {
  const [hecha, setHecha] = useState(false);
  const atrasada = new Date(t.due_date) < new Date();
  return (
    <li className={cn('flex items-center gap-3 py-3 transition-opacity', hecha && 'opacity-40')}>
      <button
        type="button"
        role="checkbox"
        aria-checked={hecha}
        aria-label={`Marcar como hecha: ${t.title}`}
        onClick={async () => {
          setHecha(true);
          try {
            await tasksApi.update(t.id, { status: 'hecho' });
            refrescarAlertas();
            toast.success('Tarea hecha', {
              action: {
                label: 'Deshacer',
                onClick: async () => {
                  await tasksApi.update(t.id, { status: 'pendiente' });
                  refrescarAlertas();
                  setHecha(false);
                },
              },
            });
            setTimeout(() => onHecha(t.id), 600);
          } catch (e) {
            setHecha(false);
            toast.error((e as Error).message);
          }
        }}
        className={cn('toque-44 flex size-5 shrink-0 items-center justify-center rounded-md border transition-colors', hecha ? 'border-verde bg-verde text-white' : 'border-line-strong bg-sheet hover:border-ink')}
      >
        {hecha && <Check className="size-3.5" strokeWidth={3} />}
      </button>
      <span className="min-w-0 flex-1">
        <span className={cn('block truncate text-sm', hecha && 'line-through')}>{t.title}</span>
        <span className="block truncate text-2sm text-ink-soft">{t.contact?.name ?? 'General'}</span>
      </span>
      <span className={cn('shrink-0 text-2sm', atrasada ? 'text-rojo' : 'text-ink')}>{atrasada ? 'Venció' : 'Hoy'}</span>
      <Mas etiqueta={`Más de ${t.title}`} opciones={[{ texto: 'Abrir en Tareas', to: '/crm/tareas' }, !!t.contact && { texto: 'Ver la ficha', to: `/crm/contactos/${t.contact.id}` }, !!t.lead_id && { texto: 'Abrir en el embudo', to: `/crm/embudo?oportunidad=${t.lead_id}` }]} />
    </li>
  );
}

function TareasDeHoy({ d, onHecha }: { d: DatosHoy; onHecha: (id: string) => void }) {
  const tareas = [...d.tareas.vencidas, ...d.tareas.hoy];
  return (
    <section className="flex flex-col gap-2">
      <TituloBloque titulo="Tareas de hoy" grande link="/crm/tareas" textoLink="Ver todas" />
      {tareas.length === 0 ? <p className="py-2 text-sm text-ink-soft">No hay tareas para hoy.</p> : <ul className="divide-y divide-line-soft">{tareas.slice(0, 5).map((t) => <TareaFila key={t.id} t={t} onHecha={onHecha} />)}</ul>}
    </section>
  );
}

// ─── Pipo: preparar seguimientos ────────────────────────────────────────────

function PipoSeguimientos({ filas, titulo, texto, enlace = false, className }: { filas: Fila[]; titulo: string; texto: string; enlace?: boolean; className?: string }) {
  const [abierto, setAbierto] = useState(false);
  const [preparando, setPreparando] = useState(false);
  const [borradores, setBorradores] = useState<BorradorSeguimiento[] | null>(null);
  async function preparar() {
    if (!filas.length) {
      setAsistenteAbierto(true);
      return;
    }
    setPreparando(true);
    setAbierto(true);
    try {
      setBorradores(await iaTodosApi.prepararSeguimientos(filas.slice(0, 5).map((f) => f.o.id)));
    } catch (e) {
      setAbierto(false);
      toast.error((e as Error).message);
    } finally {
      setPreparando(false);
    }
  }
  return (
    <>
      <section className={cn('flex items-center gap-4 rounded-2xl border border-borde-suave bg-panel shadow-apoyado p-4 sm:p-5', className)} aria-label={PIPO}>
        {/* Maxi (11/10): Pipo señalando el botón, distinto de la carita del resumen de arriba */}
        <PipoPose pose="senala" className="size-16 sm:size-[72px]" />
        <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
          <p className="text-sm font-semibold">{titulo}</p>
          <p className="text-2sm text-ink-soft">{texto}</p>
          {enlace ? (
            <button type="button" onClick={preparar} className="mt-1.5 inline-flex items-center gap-1 border-s-2 border-acento ps-3 text-sm font-medium text-violeta hover:underline">
              Preparar seguimientos <ChevronRight className="size-4" aria-hidden="true" />
            </button>
          ) : (
            <Button className="mt-2" onClick={preparar} disabled={preparando}>
              {preparando ? 'Preparando…' : 'Preparar seguimientos'}
            </Button>
          )}
        </div>
      </section>
      <Sheet open={abierto} onOpenChange={setAbierto}>
        <SheetContent side="right" className="flex w-full flex-col gap-4 overflow-y-auto sm:max-w-[440px]">
          <SheetTitle>Seguimientos para revisar</SheetTitle>
          <p className="text-2sm text-ink-soft">Pipo arma un mensaje por cliente. Lo revisás y lo mandás vos desde el chat.</p>
          {preparando || !borradores ? <p className="text-sm text-ink-soft">Preparando…</p> : borradores.map((b, i) => <Borrador key={i} b={b} />)}
        </SheetContent>
      </Sheet>
    </>
  );
}

// ─── Esta semana ────────────────────────────────────────────────────────────

/** Las etapas como barras acostadas: entran igual en una pantalla de 19", de 22" o en una tablet. */
function EtapasBarras({ etapas }: { etapas: NonNullable<DatosHoy['graficos']>['etapas'] }) {
  const lista = etapas.filter((e) => e.cantidad > 0).length ? etapas.filter((e) => e.cantidad > 0) : etapas;
  const max = Math.max(1, ...lista.map((e) => e.cantidad));
  return (
    <ul className="flex flex-col gap-2">
      {lista.slice(0, 6).map((e) => (
        <li key={e.id} className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)_2rem] items-center gap-3 text-2sm">
          <span className="truncate text-ink-soft">{e.nombre}</span>
          <span className="h-1.5 overflow-hidden rounded-full bg-paper-2" aria-hidden="true">
            <span className="block h-full rounded-full bg-violeta/60" style={{ width: `${(e.cantidad / max) * 100}%` }} />
          </span>
          <span className="text-right font-semibold tabular-nums">{e.cantidad}</span>
        </li>
      ))}
    </ul>
  );
}

function ConsultasPorEtapa({ etapas, textos }: { etapas: NonNullable<DatosHoy['graficos']>['etapas']; textos: ReturnType<typeof useTextos> }) {
  if (!etapas.length) return null;
  const total = etapas.reduce((s, e) => s + e.cantidad, 0);
  const max = Math.max(1, ...etapas.map((e) => e.cantidad));
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-titulo font-semibold">{textos.oportunidades} por etapa</h2>
      <div className="flex items-stretch gap-6 rounded-2xl border border-borde-suave bg-panel shadow-apoyado px-6 py-4">
        <div className="grid flex-1 gap-6" style={{ gridTemplateColumns: `repeat(${etapas.length}, minmax(0, 1fr))` }}>
          {etapas.map((e, i) => (
            <div key={e.id} className="flex min-w-0 flex-col gap-1">
              <span className="truncate text-2sm text-ink-soft">{e.nombre}</span>
              <span className="text-base font-semibold tabular-nums">{e.cantidad}</span>
              <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-paper-2" aria-hidden="true">
                <span className="block h-full rounded-full bg-ink" style={{ width: `${(e.cantidad / max) * 100}%`, opacity: 0.25 + (i / Math.max(1, etapas.length - 1)) * 0.6 }} />
              </span>
            </div>
          ))}
        </div>
        <div className="flex flex-col justify-center border-s border-line ps-6">
          <span className="text-2sm text-ink-soft">Total</span>
          <span className="flex items-baseline gap-1.5">
            <span className="text-2xl font-semibold">{total}</span>
            <span className="text-2sm text-ink-soft">{textos.oportunidades.toLowerCase()}</span>
          </span>
        </div>
      </div>
    </section>
  );
}

// ─── Las pantallas ──────────────────────────────────────────────────────────

export function filasDeOportunidades(d: DatosHoy): Fila[] {
  return [
    ...d.oportunidades.atrasadas.map((o) => ({ o, motivo: 'atrasada' as const })),
    ...(d.oportunidades.hoy ?? []).map((o) => ({ o, motivo: 'hoy' as const })),
    ...d.oportunidades.sin_paso.map((o) => ({ o, motivo: 'sin_paso' as const })),
    ...d.oportunidades.quietas.map((o) => ({ o, motivo: 'quieta' as const })),
  ];
}

export function HoyVentas({ d, onTareaHecha, conReportes }: { d: DatosHoy; textos: ReturnType<typeof useTextos>; onTareaHecha: (id: string) => void; conReportes: boolean }) {
  const filas = filasDeOportunidades(d);
  const enSeguimiento = (d.graficos?.etapas ?? []).reduce((s, e) => s + (e.monto || 0), 0);
  const conMontos = filas.some((f) => f.o.monto != null) || enSeguimiento > 0;
  return (
    <>
      {/* Compu */}
      <div className="hidden items-start gap-8 lg:grid xl:grid-cols-[minmax(0,1fr)_340px] xl:gap-10 2xl:grid-cols-[minmax(0,1fr)_400px]">
        <div className="flex min-w-0 flex-col gap-8">
          <ParaAvanzar esperan={d.esperan} />
          <OportunidadesSeguimiento filas={filas} />
          <section className="flex flex-col gap-3">
            <TituloBloque titulo="Esta semana" grande link={conReportes ? '/crm/reportes?periodo=7d' : undefined} textoLink="Ver reporte" />
            {/* 04/10: cifras que se acomodan solas (19", 22", tablet) y las etapas como barras debajo */}
            <div className="rounded-2xl border border-borde-suave bg-panel shadow-apoyado">
              <dl className="flex flex-wrap gap-x-8 gap-y-4 px-5 py-4">
                {[
                  { valor: String(d.numeros.charlas_semana), etiqueta: d.numeros.charlas_semana === 1 ? 'charla nueva' : 'charlas nuevas' },
                  { valor: String(d.numeros.abiertas), etiqueta: d.numeros.abiertas === 1 ? 'oportunidad abierta' : 'oportunidades abiertas' },
                  ...(conMontos && enSeguimiento > 0 ? [{ valor: montoAr(enSeguimiento), etiqueta: 'en seguimiento' }] : []),
                ].map((c) => (
                  <div key={c.etiqueta} className="flex min-w-[7rem] flex-col">
                    <dd className="order-1 text-xl leading-7 font-semibold whitespace-nowrap tabular-nums">{c.valor}</dd>
                    <dt className="order-2 text-2sm text-ink-soft">{c.etiqueta}</dt>
                  </div>
                ))}
              </dl>
              {(d.graficos?.etapas.length ?? 0) > 0 && (
                <div className="flex flex-col gap-2.5 border-t border-line-soft px-5 py-4">
                  <p className="text-2sm font-medium">Oportunidades por etapa</p>
                  <EtapasBarras etapas={d.graficos!.etapas} />
                </div>
              )}
            </div>
          </section>
        </div>
        <div className="flex flex-col gap-7">
          <TarjetaPasos datos={d.primeros_pasos} />
          <TuAgenda reuniones={d.reuniones} />
          <PipoSeguimientos filas={filas} titulo="Pipo te ayuda a preparar el próximo paso" texto="Revisa los mensajes antes de mandarlos." />
          <TareasDeHoy d={d} onHecha={onTareaHecha} />
        </div>
      </div>

      {/* Celular */}
      <div className="flex flex-col gap-7 lg:hidden">
        <ParaAvanzar esperan={d.esperan} />
        <TuAgenda reuniones={d.reuniones} />
        <TarjetaPasos datos={d.primeros_pasos} />
        <PipoSeguimientos filas={filas} titulo="Pipo te ayuda a preparar el próximo paso" texto="Revisa los mensajes antes de mandarlos." />
        <section className="flex items-end justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-titulo font-semibold">Resumen semanal</h2>
            {conMontos && enSeguimiento > 0 && (
              <p className="text-base">
                <span className="font-semibold">{montoAr(enSeguimiento)}</span> en seguimiento
              </p>
            )}
            <p className="text-2sm text-ink-soft">{plural(d.numeros.abiertas, 'oportunidad activa', 'oportunidades activas')}</p>
          </div>
          {conReportes && (
            <Button asChild variant="outline" className="shrink-0">
              <Link to="/crm/reportes">
                Ver resumen <ChevronRight />
              </Link>
            </Button>
          )}
        </section>
      </div>
    </>
  );
}

export function HoyInmobiliaria({ d, textos, conReportes }: { d: DatosHoy; textos: ReturnType<typeof useTextos>; conReportes: boolean }) {
  const todas = filasDeOportunidades(d);
  // I5: cada consulta en una sola lista. Las quietas van a "Para recuperar"
  const mover = todas.filter((f) => f.motivo !== 'quieta');
  const recuperar = todas.filter((f) => f.motivo === 'quieta');
  return (
    <>
      {/* Compu */}
      <div className="hidden flex-col gap-8 lg:flex">
        <div className="grid items-start gap-8 xl:grid-cols-[minmax(0,1fr)_340px] 2xl:grid-cols-[minmax(0,1fr)_380px]">
          <div className="flex min-w-0 flex-col gap-8">
            <ConsultasParaMover filas={mover} textos={textos} />
            <ParaRecuperar filas={recuperar} textos={textos} />
          </div>
          <div className="flex flex-col gap-6">
            <TarjetaPasos datos={d.primeros_pasos} />
            <VisitasDeHoy reuniones={d.reuniones} />
            <PipoSeguimientos filas={todas} titulo="Preparar seguimientos con Pipo" texto="Te propone un mensaje por cliente. Vos lo revisás." enlace />
            <section className="flex flex-col gap-3">
              <TituloBloque titulo="Esta semana" grande link={conReportes ? '/crm/reportes?periodo=7d' : undefined} textoLink="Ver reporte" />
              <Cifras className="sm:grid-cols-2">
                <Cifra icono={Target} tono="azul" valor={d.numeros.abiertas} etiqueta={`${textos.oportunidades.toLowerCase()} en total`} />
                <Cifra icono={CalendarDays} tono="violeta" valor={d.numeros.reuniones_semana} etiqueta={`${textos.reuniones.toLowerCase()} agendadas`} />
              </Cifras>
            </section>
          </div>
        </div>
        <ConsultasPorEtapa etapas={d.graficos?.etapas ?? []} textos={textos} />
      </div>

      {/* Celular */}
      <div className="flex flex-col gap-7 lg:hidden">
        <ConsultasParaMover filas={mover} textos={textos} />
        <TarjetaPasos datos={d.primeros_pasos} />
        <VisitasDeHoy reuniones={d.reuniones} celular titulo={`${textos.reuniones} de hoy`} detalle={plural(d.reuniones.length, `${textos.reunion} agendada`, `${textos.reuniones.toLowerCase()} agendadas`) + '.'} />
        <PipoSeguimientos filas={todas} titulo="Preparar seguimientos con Pipo" texto="Te propone un mensaje por cliente. Vos lo revisás." />
      </div>
    </>
  );
}
