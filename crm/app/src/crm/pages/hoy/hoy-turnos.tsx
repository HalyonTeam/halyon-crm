/**
 * Hoy de un negocio de turnos de a uno (04/10, maquetas hoy-turnos y
 * 08-hoy-turnos-movil). En la compu: "El día del equipo" con sus números y la
 * grilla por profesional, y abajo Próximos turnos, Para confirmar, Pipo y la
 * asistencia de hoy.
 *
 * 04/10 (Maxi: "la grilla no se entiende", "las tarjetas quedan desordenadas"):
 * la grilla lleva una línea fina por hora (las horas y los bloques quedan
 * alineados), nombres que no se cortan feo y una leyenda de colores; abajo, una
 * grilla de 2 × 2 con tarjetas del mismo alto por fila y vacíos compactos. En el celular: dos números, "Lo que sigue" con la lista
 * del día (los huecos se tocan para agendar) y Pipo.
 */
import { TarjetaPasos } from './primeros-pasos';
import { useMemo, useState } from 'react';
import { Activity, CalendarDays, Check, ChevronRight, Clock, EllipsisVertical, Info, MessageCircle, Plus, UserCheck, UserX, Wallet } from '@/components/iconos';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Cifra, Cifras, Estado, Panel } from '@/components/halyon/piezas';
import { Segmentado } from '@/components/halyon/pestanas';
import { turnosApi, type DatosHoy, type FilaDia, type TuDia as DatosTuDia, type TurnoHoy, type TurnoPorConfirmar } from '@/lib/crm-api';
import { hora, monto } from '@/lib/formato';
import { cn } from '@/lib/utils';
import { ESTADO, PENDIENTE } from '../turnos/util';
import { GrillaDia } from '../turnos/grilla-dia';
import { CajaPipo, TituloBloque } from './comun';
import { duracionCorta, horaDeMinutos, minutosDe } from './tu-dia-util';

const esPendiente = (estado: string) => PENDIENTE.includes(estado as never);
const nombreDe = (t: Pick<TurnoHoy, 'a_nombre_de' | 'contact' | 'contact_name_snapshot'>) => t.a_nombre_de || t.contact?.name || t.contact_name_snapshot || 'Sin nombre';
const linkTurno = (id: string) => `/crm/turnos?turno=${id}`;
const linkChat = (c: { phone?: string | null } | null | undefined) => (c?.phone ? `/crm/chats?contacto=${encodeURIComponent(c.phone)}` : null);

/** El estado de un turno con su punto ("● Confirmado", "● Para confirmar"). */
function EstadoTurno({ estado }: { estado: string }) {
  const e = ESTADO[estado as keyof typeof ESTADO];
  if (!e) return null;
  const tono = e.tono === 'verde' ? 'verde' : e.tono === 'ambar' ? 'ambar' : e.tono === 'rojo' ? 'rojo' : 'gris';
  return <Estado tono={tono}>{e.nombre}</Estado>;
}

/** Los avisos de arriba: lo que está por confirmar, quién espera y lo vencido. */
/** "Próximo turno 10:30 · Sofía Paz con Carla", para el final de la tira. */
/** El próximo turno de hoy que todavía no pasó (o nada). */
export const proximoTurnoDe = (turnos: TurnoHoy[], ahora: number) => turnos.find((x) => new Date(x.start_at).getTime() > ahora && !['completed', 'no_show'].includes(x.status));

export function ProximoTurno({ turnos, ahora }: { turnos: TurnoHoy[]; ahora: number }) {
  const t = proximoTurnoDe(turnos, ahora);
  if (!t) return null;
  return (
    <>
      <CalendarDays className="size-[18px] shrink-0 text-ink-soft" aria-hidden="true" />
      <span className="truncate">
        Próximo turno {hora(t.start_at)} · {nombreDe(t)}
        {t.staff?.name ? ` con ${t.staff.name}` : ''}
      </span>
    </>
  );
}

// ─── Las tablas de abajo (compu) ────────────────────────────────────────────

function Encabezados({ columnas }: { columnas: string[] }) {
  return (
    <thead>
      <tr className="border-b border-line-soft text-left text-2xs text-ink-soft">
        {columnas.map((c) => (
          <th key={c} scope="col" className="py-2 pe-2 font-normal whitespace-nowrap last:pe-0">
            {c}
          </th>
        ))}
      </tr>
    </thead>
  );
}

function ProximosTurnos({ turnos, ahora }: { turnos: TurnoHoy[]; ahora: number }) {
  const proximos = turnos.filter((t) => new Date(t.start_at).getTime() >= ahora && t.status === 'confirmed').slice(0, 5);
  return (
    <Panel className="flex min-w-0 flex-col gap-2 p-4 sm:p-5">
      <TituloBloque titulo="Próximos turnos" link="/crm/turnos" />
      {proximos.length ? (
        <table className="w-full table-fixed text-2xs">
          <colgroup>
            <col className="w-11" />
            <col className="w-[23%]" />
            <col />
            <col className="w-[3.75rem]" />
            <col className="w-[5.75rem]" />
            <col className="w-[3.5rem]" />
          </colgroup>
          <Encabezados columnas={['Hora', 'Cliente', 'Servicio', 'Profesional', 'Estado', '']} />
          <tbody className="divide-y divide-line-soft">
            {proximos.map((t) => (
              <tr key={t.id}>
                <td className="py-3 pe-2 font-medium tabular-nums">{hora(t.start_at)}</td>
                <td className="truncate py-3 pe-2 font-medium">{nombreDe(t)}</td>
                <td className="truncate py-3 pe-2">{t.service?.name}</td>
                <td className="truncate py-3 pe-2">{t.staff?.name}</td>
                <td className="py-3 pe-2 [&>span]:text-2xs">
                  <EstadoTurno estado={t.status} />
                </td>
                <td className="py-3 text-right">
                  <Link to={linkTurno(t.id)} className="whitespace-nowrap underline decoration-line-strong underline-offset-2 hover:decoration-ink">
                    Ver turno
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="text-2sm text-ink-soft">No quedan turnos confirmados por hoy.</p>
      )}
    </Panel>
  );
}

function BotonConfirmar({ id, onListo, chico = false }: { id: string; onListo: () => void; chico?: boolean }) {
  const [trabajando, setTrabajando] = useState(false);
  return (
    <Button
      size="sm"
      className={cn(chico && 'w-full')}
      disabled={trabajando}
      onClick={async () => {
        setTrabajando(true);
        try {
          const r = await turnosApi.cambiarConTarjeta(id, { estado: 'confirmed' });
          toast.success('Turno confirmado');
          if (r.confirmacion?.enviado) toast.success('Se lo confirmamos por WhatsApp, en su charla.');
          onListo();
        } catch (e) {
          toast.error((e as Error).message);
        } finally {
          setTrabajando(false);
        }
      }}
    >
      {trabajando ? 'Confirmando…' : 'Confirmar'}
    </Button>
  );
}

function ParaConfirmar({ lista, onCambio }: { lista: TurnoPorConfirmar[]; onCambio: () => void }) {
  const hoyStr = new Date().toDateString();
  return (
    <Panel id="para-confirmar" className="flex min-w-0 flex-col gap-2 p-4 sm:p-5">
      <TituloBloque titulo="Para confirmar" link="/crm/turnos" />
      {lista.length ? (
        <table className="w-full table-fixed text-2xs">
          <colgroup>
            <col className="w-11" />
            <col className="w-[26%]" />
            <col />
            <col className="w-[4.25rem]" />
            <col className="w-[5.25rem]" />
          </colgroup>
          <Encabezados columnas={['Hora', 'Cliente', 'Servicio', 'Profesional', 'Acción']} />
          <tbody className="divide-y divide-line-soft">
            {lista.slice(0, 4).map((t) => {
              const chat = linkChat(t.contact);
              const otroDia = new Date(t.start_at).toDateString() !== hoyStr;
              return (
                <tr key={t.id}>
                  <td className="py-3 pe-2 font-medium tabular-nums">
                    {hora(t.start_at)}
                    {otroDia && <span className="block text-2xs font-normal text-ink-soft">{new Date(t.start_at).toLocaleDateString('es-AR', { weekday: 'short', day: 'numeric' })}</span>}
                  </td>
                  <td className="truncate py-3 pe-2 font-medium">{t.contact?.name ?? t.contact_name_snapshot ?? 'Sin nombre'}</td>
                  <td className="truncate py-3 pe-2">{t.service?.name}</td>
                  <td className="truncate py-3 pe-2">{t.staff?.name}</td>
                  <td className="py-2.5">
                    <div className="flex flex-col items-stretch gap-1.5 text-center">
                      <BotonConfirmar id={t.id} onListo={onCambio} chico />
                      {chat && (
                        <Link to={chat} className="text-2xs underline decoration-line-strong underline-offset-2 hover:decoration-ink">
                          Abrir chat
                        </Link>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : (
        <p className="text-2sm text-ink-soft">No hay turnos esperando que los confirmes.</p>
      )}
    </Panel>
  );
}

/** Vinieron, faltaron y sin marcar de hoy (T2: lo que pasó y nadie marcó se cuenta aparte). */
export function asistenciaDeHoy(turnos: TurnoHoy[], ahora: number) {
  return {
    vinieron: turnos.filter((t) => t.status === 'completed').length,
    faltaron: turnos.filter((t) => t.status === 'no_show').length,
    sinMarcar: turnos.filter((t) => new Date(t.end_at).getTime() < ahora && (t.status === 'confirmed' || esPendiente(t.status))).length,
  };
}

function Asistencia({ turnos, ahora, conReportes }: { turnos: TurnoHoy[]; ahora: number; conReportes: boolean }) {
  const a = asistenciaDeHoy(turnos, ahora);
  return (
    <Panel className="flex min-w-0 flex-col gap-3 p-4 sm:p-5">
      <TituloBloque titulo="Asistencia de hoy" link={conReportes ? '/crm/reportes' : undefined} textoLink="Ver reportes" />
      <Cifras className="grid-cols-3 sm:grid-cols-3 [&_.text-cifra]:text-lg [&_.text-cifra]:leading-6 [&>*>span:last-child]:whitespace-nowrap">
        <Cifra plana valor={a.vinieron} etiqueta="Vinieron" />
        <Cifra plana valor={a.faltaron} etiqueta="Faltaron" />
        <Cifra plana valor={a.sinMarcar} etiqueta={<Link to="/crm/turnos" className="hover:text-ink">Sin marcar</Link>} />
      </Cifras>
    </Panel>
  );
}

// ─── El celular: "Lo que sigue" ─────────────────────────────────────────────

type Item = { tipo: 'turno'; t: TurnoHoy; inicio: number } | { tipo: 'hueco'; h: FilaDia['huecos'][number]; fila: FilaDia; inicio: number };

/** El ⋮ de un turno en el celular (04/10, Maxi): confirmar, vino, no vino y abrir el chat, sin botones sueltos. */
function MenuTurno({ t, onCambio }: { t: TurnoHoy; onCambio: () => void }) {
  const pendiente = esPendiente(t.status);
  const chat = linkChat(t.contact);
  const empezo = new Date(t.start_at).getTime() <= Date.now();
  async function marcar(estado: 'confirmed' | 'completed' | 'no_show', aviso: string) {
    try {
      const r = await turnosApi.cambiarConTarjeta(t.id, { estado });
      toast.success(aviso);
      if (r.confirmacion?.enviado) toast.success('Se lo confirmamos por WhatsApp, en su charla.');
      onCambio();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={`Más del turno de ${nombreDe(t)}`} className="shrink-0 text-ink-soft">
          <EllipsisVertical className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        {pendiente && (
          <DropdownMenuItem onSelect={() => marcar('confirmed', 'Turno confirmado')}>
            <Check className="size-4" /> Confirmar
          </DropdownMenuItem>
        )}
        {(t.status === 'confirmed' || (pendiente && empezo)) && (
          <>
            <DropdownMenuItem onSelect={() => marcar('completed', 'Marcado: vino')}>
              <UserCheck className="size-4" /> Vino
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => marcar('no_show', 'Marcado: no vino')}>
              <UserX className="size-4" /> No vino
            </DropdownMenuItem>
          </>
        )}
        {chat && (
          <DropdownMenuItem asChild>
            <Link to={chat}>
              <MessageCircle className="size-4" /> Abrir chat
            </Link>
          </DropdownMenuItem>
        )}
        <DropdownMenuItem asChild>
          <Link to={linkTurno(t.id)}>
            <CalendarDays className="size-4" /> Ver el turno
          </Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function FilaTurno({ t, onCambio }: { t: TurnoHoy; onCambio: () => void }) {
  return (
    <li className="flex items-center gap-3 py-4">
      <Link to={linkTurno(t.id)} className="flex min-w-0 flex-1 items-start gap-3">
        <span className="w-12 shrink-0 text-sm leading-5 tabular-nums">
          {hora(t.start_at)}
          <span className="block text-ink-soft">{hora(t.end_at)}</span>
        </span>
        <span className="w-px self-stretch bg-line" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-base font-semibold">{nombreDe(t)}</span>
          <span className="block truncate text-2sm text-ink-soft">
            {[t.service?.name, t.staff?.name].filter(Boolean).join(' · ')}
          </span>
        </span>
      </Link>
      <EstadoTurno estado={t.status} />
      <MenuTurno t={t} onCambio={onCambio} />
    </li>
  );
}

function FilaHueco({ h, fila, dia, puedeAgendar }: { h: FilaDia['huecos'][number]; fila: FilaDia; dia: string; puedeAgendar: boolean }) {
  const ini = minutosDe(h.inicio);
  const fin = minutosDe(h.fin) || 24 * 60;
  const p = new URLSearchParams({ nuevo: '1', dia, hora: horaDeMinutos(ini) });
  if (fila.id) p.set('persona', fila.id);
  const cuerpo = (
    <>
      <span className="w-12 shrink-0 text-sm leading-5 text-ink-soft tabular-nums">
        {horaDeMinutos(ini)}
        <span className="block">{horaDeMinutos(fin)}</span>
      </span>
      <span className="w-px self-stretch bg-line" aria-hidden="true" />
      <Plus className="size-5 shrink-0 text-ink-soft" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="block text-base font-semibold">Agendar en este hueco</span>
        <span className="block truncate text-2sm text-ink-soft">
          {duracionCorta(h.minutos)} libre{fila.nombre ? ` con ${fila.nombre}` : ''}
        </span>
      </span>
      <ChevronRight className="size-5 shrink-0 text-ink-faint" aria-hidden="true" />
    </>
  );
  const clase = 'my-2 flex items-center gap-3 rounded-xl border border-dashed border-line-strong bg-sheet px-4 py-3';
  return (
    <li>
      {puedeAgendar ? (
        <Link to={`/crm/turnos?${p}`} className={cn(clase, 'active:bg-paper-2')}>
          {cuerpo}
        </Link>
      ) : (
        <div className={clase}>{cuerpo}</div>
      )}
    </li>
  );
}

function LoQueSigue({ d, td, puedeAgendar, onCambio, uno }: { d: DatosHoy; td: DatosTuDia | null; puedeAgendar: boolean; onCambio: () => void; uno: string }) {
  const filas = td?.filas.filter((f) => f.nombre && f.id) ?? [];
  const [persona, setPersona] = useState<string>('todos');
  const items = useMemo(() => {
    const turnos = (d.turnos?.hoy ?? []).filter((t) => persona === 'todos' || t.staff?.id === persona);
    const lista: Item[] = turnos.map((t) => ({ tipo: 'turno', t, inicio: new Date(t.start_at).getTime() }));
    // Los huecos, de una persona (la elegida, o la única que se ve en "Lo mío"); con "Todos", solo los turnos
    const deUna = persona !== 'todos' || (td?.filas.length ?? 0) <= 1;
    if (deUna)
      for (const f of td?.filas ?? []) {
        if (persona !== 'todos' && f.id !== persona) continue;
        for (const h of f.huecos) lista.push({ tipo: 'hueco', h, fila: f, inicio: new Date(h.inicio).getTime() });
      }
    return lista.sort((a, b) => a.inicio - b.inicio);
  }, [d.turnos?.hoy, td?.filas, persona]);
  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-titulo text-titulo font-bold">Lo que sigue</h2>
        {puedeAgendar && (
          <Button asChild>
            <Link to="/crm/turnos?nuevo=1">
              <Plus /> {uno.charAt(0).toUpperCase() + uno.slice(1)}
            </Link>
          </Button>
        )}
      </div>
      {filas.length > 1 && (
        <Segmentado
          etiqueta="De quién"
          ancho
          opciones={[{ id: 'todos', nombre: 'Todos' }, ...filas.map((f) => ({ id: f.id!, nombre: f.nombre! }))]}
          actual={persona}
          onCambio={setPersona}
        />
      )}
      {items.length ? (
        // CV-110 (Tours): lo que sigue en un panel blanco apoyado
        <ul className="divide-y divide-borde-suave rounded-2xl border border-borde-suave bg-panel px-4 shadow-apoyado">
          {items.map((x) =>
            x.tipo === 'turno' ? (
              <FilaTurno key={x.t.id} t={x.t} onCambio={onCambio} />
            ) : (
              <FilaHueco key={`${x.fila.id}-${x.h.inicio}`} h={x.h} fila={x.fila} dia={td!.dia} puedeAgendar={puedeAgendar} />
            ),
          )}
        </ul>
      ) : (
        <p className="text-sm text-ink-soft">{td?.cerrado ? `Hoy: ${td.cerrado}.` : 'No hay nada agendado para hoy.'}</p>
      )}
    </section>
  );
}

// ─── La pantalla ────────────────────────────────────────────────────────────

export function HoyTurnos({ d, ahora, puedeAgendar, conReportes, onCambio, textos }: { d: DatosHoy; ahora: Date; puedeAgendar: boolean; conReportes: boolean; onCambio: () => void; textos: { uno: string; varios: string } }) {
  const td = d.tu_dia && d.tu_dia.tipo === 'turnos' ? d.tu_dia : null;
  const r = td?.resumen;
  const estimado = d.plata?.tipo === 'turnos' ? d.plata.hoy.estimado : 0;
  const turnosHoy = d.turnos?.hoy ?? [];
  return (
    <>
      {/* Compu */}
      <div className="hidden flex-col gap-8 lg:flex">
        <section className="flex flex-col gap-5">
          <h2 className="font-titulo text-titulo font-bold">{td && td.filas.length > 1 ? 'El día del equipo' : 'Tu día'}</h2>
          {td?.cerrado && !td.filas.some((f) => f.bloques.length) ? (
            <p className="text-base text-ink-soft">Hoy: {td.cerrado}.</p>
          ) : (
            <>
              <Cifras>
                <Cifra icono={CalendarDays} tono="azul" valor={r?.cantidad ?? 0} etiqueta={(r?.cantidad ?? 0) === 1 ? textos.uno : textos.varios} />
                {r?.ocupacion != null && <Cifra icono={Activity} tono="verde" valor={`${r.ocupacion} %`} etiqueta="del día ocupado" />}
                <Cifra icono={Clock} tono="ambar" valor={r?.huecos ?? 0} etiqueta={r?.huecos === 1 ? 'hueco para ofrecer' : 'huecos para ofrecer'} />
                {estimado > 0 && (
                  <Cifra
                    icono={Wallet}
                    tono="violeta"
                    valor={monto(estimado, 'ARS').replace('$', 'ARS')}
                    etiqueta="Estimado a precio de lista"
                    etiquetaCorta="Estimado"
                    ayuda={
                      <span title="La suma de los turnos de hoy a precio de lista (sin descuentos ni señas)">
                        <Info className="size-4 text-ink-faint" aria-label="La suma de los turnos de hoy a precio de lista" />
                      </span>
                    }
                  />
                )}
              </Cifras>
              {td && td.filas.length > 0 && <GrillaDia td={td} ahora={ahora} puedeAgendar={puedeAgendar} />}
            </>
          )}
        </section>
        {/* Dos por fila y del mismo alto: lo de los turnos arriba, la asistencia y Pipo abajo */}
        <div className="grid grid-cols-2 items-stretch gap-4">
          <ProximosTurnos turnos={turnosHoy} ahora={ahora.getTime()} />
          <ParaConfirmar lista={d.turnos?.por_confirmar_proximos ?? []} onCambio={onCambio} />
          <Asistencia turnos={turnosHoy} ahora={ahora.getTime()} conReportes={conReportes} />
          <TarjetaPasos datos={d.primeros_pasos} />
          <CajaPipo titulo="¿Querés aprovechar los huecos?" texto="Pipo puede sugerir mensajes para llenar tu agenda." accion="Ver opciones con Pipo" botonAlLado />
        </div>
      </div>

      {/* Celular */}
      <div className="flex flex-col gap-6 lg:hidden">
        <section className="flex flex-col gap-3">
          <h2 className="font-titulo text-titulo font-bold">Tu día</h2>
          <Cifras>
          <Cifra icono={CalendarDays} tono="azul" valor={r?.cantidad ?? 0} etiqueta={(r?.cantidad ?? 0) === 1 ? textos.uno : textos.varios} />
          <Cifra icono={Clock} tono="ambar" valor={r?.huecos ?? 0} etiqueta={r?.huecos === 1 ? 'hueco para ofrecer' : 'huecos para ofrecer'} />
          </Cifras>
        </section>
        <LoQueSigue d={d} td={td} puedeAgendar={puedeAgendar} onCambio={onCambio} uno={textos.uno} />
        <TarjetaPasos datos={d.primeros_pasos} />
        <CajaPipo titulo="¿Querés preparar un mensaje?" texto="Pipo puede sugerir mensajes para tus clientes." accion="Pipo" botonAlLado />
      </div>
    </>
  );
}
