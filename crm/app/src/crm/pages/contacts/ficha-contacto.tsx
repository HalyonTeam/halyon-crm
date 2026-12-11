/**
 * La ficha de un contacto (rediseño del 04/10, maquetas de Maxi). Una sola
 * pieza para los dos lugares:
 *   - "panel": a la derecha de la lista de Contactos, en la compu;
 *   - "pagina": la ficha entera (/crm/contactos/:id). En el celular, con las
 *     pestañas Resumen, Historial y Notas; en la compu, en dos columnas.
 * Arriba, las iniciales grandes, el nombre, el negocio, "Abrir chat" y
 * "Editar". Después, sin cajas y separados por líneas finas y por prioridad
 * (CV-117, 10/10): lo que sugiere Pipo, el próximo paso o turno, lo último,
 * las tareas, la tarjeta y, al final, los datos, el historial y "Agregar nota".
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AtSign, CalendarDays, CalendarPlus, Check, CheckSquare, ChevronLeft, FileText, Globe, Mail, MapPin, MessageCircle, MoreHorizontal, Pencil, Phone, Plus, SquareArrowOutUpRight, StickyNote, Trash2, Video } from '@/components/iconos';
import { toast } from 'sonner';
import { preguntar } from '@/lib/preguntar';
import { ElegirFecha } from '@/components/halyon/fecha';
import { LogoCanal } from '@/components/halyon/logos-canales';
import { Vacio } from '@/components/halyon/piezas';
import { Segmentado } from '@/components/halyon/pestanas';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Avatar } from '@/crm/layout/components/user-menu';
import { useWorkspace } from '@/crm/hooks/use-workspace';
import { useWorkspaceFeatures } from '@/crm/hooks/use-workspace-features';
import { nombreCanal } from '@/crm/lib/canales';
import { etapaPorId, etapasDe } from '@/crm/lib/embudo';
import { mayuscula, useTextos, vacioDeReuniones } from '@/crm/lib/rubro';
import { useTipoNegocio } from '@/crm/lib/turnos-tipo';
import { ejemploTarea } from '@/crm/lib/pipo-rubro';
import { refrescarAlertas } from '@/crm/lib/alertas-store';
import { textoActividad } from '@/crm/lib/actividad';
import { avance } from '@/crm/lib/proyectos';
import { textoMensaje } from '@/crm/pages/conversaciones/util';
import { useEquipo } from '@/crm/pages/conversaciones/panel-lateral';
import { FijosDelCliente } from '../turnos/fijos';
import { GustosDelCliente, TarjetaDelCliente, TurnosDelCliente } from './turnos-del-cliente';
import {
  contactsApi,
  iaTodosApi,
  leadsApi,
  notasApi,
  tasksApi,
  type ApiActividad,
  type ApiFichaContacto,
  type ApiLead,
  type ApiMensajeCorto,
  type ApiNota,
  type ApiReunion,
  type ApiTask,
  type MemoriaContacto,
} from '@/lib/crm-api';
import { cuando, diaLargo, diaRelativo, hora, linkInstagram, linkWeb, linkWhatsapp, monto, telefono, vencido } from '@/lib/formato';
import { useEsCompu } from '@/lib/pantalla';
import { cn } from '@/lib/utils';
import { linkMapa, lugarDePropiedad, mapaEmbebido } from '@/crm/lib/mapas';
import { CuentaDelCliente } from './cuenta-del-cliente';

const mayus = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const dfDiaMes = new Intl.DateTimeFormat('es-AR', { day: 'numeric', month: 'long' });
/** "5 de octubre" */
const diaMes = (v: string) => dfDiaMes.format(new Date(v));
/** "Martes 6 de octubre · 10:00" */
const diaYHora = (v: string) => `${mayus(diaLargo(v).replace(',', ''))} · ${hora(v)}`;

// ─── Cargar ───────────────────────────────────────────────────────────────────

export function useFichaContacto(id: string | null | undefined) {
  const [ficha, setFicha] = useState<ApiFichaContacto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const cargar = useCallback(async () => {
    if (!id) return;
    try {
      setFicha(await contactsApi.ficha(id));
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    }
  }, [id]);
  useEffect(() => {
    setFicha(null);
    setError(null);
    cargar();
  }, [cargar]);
  return { ficha, error, cargar };
}

// ─── Piezas ───────────────────────────────────────────────────────────────────

/** Un bloque de la ficha: título y contenido, separado del anterior por una línea fina. */
function Bloque({ titulo, accion, children, className }: { titulo: React.ReactNode; accion?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn('flex flex-col gap-3 border-t border-line-soft py-4 first:border-t-0 first:pt-0', className)}>
      <div className="flex min-h-8 items-center justify-between gap-3">
        <h3 className="text-base font-semibold">{titulo}</h3>
        {accion}
      </div>
      {children}
    </section>
  );
}

/** Una fila con su ícono a la izquierda, el dato y, abajo, el detalle en gris. */
function Fila({ icono, titulo, detalle, href, accion }: { icono: React.ReactNode; titulo: React.ReactNode; detalle?: React.ReactNode; href?: string | null; accion?: React.ReactNode }) {
  const cuerpo = (
    <div className="min-w-0 flex-1">
      <p className="truncate text-sm">{titulo}</p>
      {detalle && <p className="truncate text-2sm text-ink-soft">{detalle}</p>}
    </div>
  );
  return (
    <div className="flex items-center gap-3">
      <span className="flex size-7 shrink-0 items-center justify-center">{icono}</span>
      {href ? (
        <a href={href} target={href.startsWith('http') ? '_blank' : undefined} rel="noopener noreferrer" className="min-w-0 flex-1 hover:[&_p:first-child]:underline">
          {cuerpo}
        </a>
      ) : (
        cuerpo
      )}
      {accion}
    </div>
  );
}

/** V6: cómo escribirle, por el canal que tenga (teléfono, Instagram, Facebook o mail), con su logo. */
function DatosDeContacto({ ficha, onEditar }: { ficha: ApiFichaContacto; onEditar?: () => void }) {
  const c = ficha.contact;
  const { workspace } = useWorkspace();
  // CV-163: la dirección en el mapa (con su ciudad, o la de la empresa si no tiene)
  const lugar = lugarDePropiedad({ direccion: c.direccion, localidad: c.ciudad }, workspace?.negocio?.ciudad as string | undefined);
  const filas: React.ReactNode[] = [];
  if (c.phone) filas.push(<Fila key="wa" icono={<LogoCanal canal="whatsapp" className="size-6" />} titulo="WhatsApp" detalle={telefono(c.phone)} href={linkWhatsapp(c.phone)} />);
  if (c.instagram) filas.push(<Fila key="ig" icono={<LogoCanal canal="instagram" className="size-6" />} titulo="Instagram" detalle={`@${c.instagram.replace(/^@/, '')}`} href={linkInstagram(c.instagram)} />);
  if (c.email) filas.push(<Fila key="mail" icono={<LogoCanal canal="email" className="size-6" />} titulo="Mail" detalle={c.email} href={`mailto:${c.email}`} />);
  // Escribió por una red y no tenemos otro dato: se le responde desde Chats
  const red = ficha.charla?.canal ?? c.source;
  if (!filas.length && red && red !== 'whatsapp' && red !== 'directo' && red !== 'otro' && nombreCanal(red) !== red)
    filas.push(<Fila key="red" icono={<LogoCanal canal={red} className="size-6" />} titulo={nombreCanal(red)} detalle={`Escribió por ${nombreCanal(red)}`} />);
  if (c.website) filas.push(<Fila key="web" icono={<Globe className="size-5 text-ink-soft" />} titulo="Web" detalle={c.website.replace(/^https?:\/\//, '')} href={linkWeb(c.website)} />);
  const conDatos = filas.length > 0;
  if (lugar && c.direccion)
    filas.push(
      <div key="dir" className="flex flex-col gap-2" data-mapa-contacto>
        <Fila icono={<MapPin className="size-5 text-ink-soft" />} titulo="Dirección" detalle={[c.direccion, c.ciudad].filter(Boolean).join(', ')} href={linkMapa(lugar)} />
        <div className="overflow-hidden rounded-xl border border-line-soft bg-paper-2">
          <iframe title={`Mapa: ${lugar}`} src={mapaEmbebido(lugar)} loading="lazy" referrerPolicy="no-referrer-when-downgrade" className="block h-40 w-full border-0" />
        </div>
      </div>,
    );
  // "Sin datos para escribirle" va arriba (antes del mapa)
  if (!conDatos)
    filas.splice(
      0,
      0,
      <Fila
        key="nada"
        icono={<AtSign className="size-5 text-ink-faint" />}
        titulo="Sin datos para escribirle"
        detalle="Agregá su WhatsApp o su mail."
        accion={
          onEditar && (
            <Button variant="outline" size="sm" onClick={onEditar}>
              Agregar
            </Button>
          )
        }
      />,
    );
  return <div className="flex flex-col gap-3">{filas}</div>;
}

function PastillaEtapa({ lead }: { lead: ApiLead }) {
  const { workspace } = useWorkspace();
  const e = etapaPorId(lead.stage, etapasDe(workspace));
  return (
    <span
      className={cn(
        'inline-flex h-5 items-center rounded-sm px-1.5 text-2xs font-medium',
        e.tipo === 'perdida' ? 'bg-rojo-bg text-rojo' : e.tipo === 'ganada' ? 'bg-verde text-white' : 'bg-verde-bg text-verde',
      )}
    >
      {e.nombre}
    </span>
  );
}

function ProximoPaso({ lead }: { lead: ApiLead | null }) {
  const equipo = useEquipo();
  if (!lead) return null;
  const atrasado = vencido(lead.proxima_accion_at);
  const quien = equipo.find((m) => m.id === lead.assigned_to);
  return (
    <Fila
      icono={<CalendarDays className="size-5 text-ink-soft" />}
      titulo={lead.proxima_accion ? lead.proxima_accion : <span className="font-medium text-ambar">Sin próximo paso</span>}
      detalle={
        lead.proxima_accion ? (
          <>
            {lead.proxima_accion_at && <span className={cn(atrasado && 'text-rojo')}>{atrasado ? `Venció ${diaRelativo(lead.proxima_accion_at)}` : diaYHora(lead.proxima_accion_at)}</span>}
            {quien && <> · {(quien.name || quien.email).split(' ')[0]}</>}
          </>
        ) : (
          'Definilo para que no se enfríe.'
        )
      }
      href={null}
    />
  );
}

function FilaOportunidad({ lead, conBoton }: { lead: ApiLead; conBoton: boolean }) {
  const ruta = `/crm/embudo?oportunidad=${lead.id}`;
  return (
    <div className="flex items-center gap-3">
      <span className="flex size-7 shrink-0 items-center justify-center">
        <FileText className="size-5 text-ink-soft" />
      </span>
      <Link to={ruta} className="min-w-0 flex-1 hover:[&_p:first-child]:underline">
        <p className="truncate text-sm">{lead.title}</p>
        <p className="flex flex-wrap items-center gap-1.5 text-2sm text-ink-soft tabular-nums">
          {lead.monto != null && (
            <>
              {monto(lead.monto, lead.moneda ?? 'ARS')}
              <span aria-hidden="true">·</span>
            </>
          )}
          <PastillaEtapa lead={lead} />
        </p>
      </Link>
      {conBoton && (
        <Button asChild variant="outline" size="sm">
          <Link to={ruta}>Ver ficha</Link>
        </Button>
      )}
    </div>
  );
}

function NuevaOportunidad({ contactId, empresa, onCreada }: { contactId: string; empresa?: string | null; onCreada: () => void }) {
  const t = useTextos();
  const [abierto, setAbierto] = useState(false);
  const [titulo, setTitulo] = useState('');
  const [guardando, setGuardando] = useState(false);
  if (!abierto)
    return (
      <Button variant="ghost" size="sm" onClick={() => setAbierto(true)}>
        <Plus /> {mayuscula(t.oportunidad)}
      </Button>
    );
  return (
    <form
      className="flex w-full gap-2"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!titulo.trim()) return;
        setGuardando(true);
        try {
          await leadsApi.create({ title: titulo.trim(), contact_id: contactId, company: empresa ?? null, stage: 'nuevo' });
          toast.success(`${mayuscula(t.oportunidad)} creada`);
          setTitulo('');
          setAbierto(false);
          onCreada();
        } catch (err) {
          toast.error(`No se pudo crear: ${(err as Error).message}`);
        } finally {
          setGuardando(false);
        }
      }}
    >
      <Input autoFocus value={titulo} onChange={(e) => setTitulo(e.target.value)} placeholder={t.oportunidad === 'consulta' ? 'Qué busca. Ej: Alquilar 2 ambientes en el centro' : 'Qué busca. Ej: Web con catálogo'} />
      <Button type="submit" disabled={guardando || !titulo.trim()}>
        Crear
      </Button>
      <Button type="button" variant="ghost" onClick={() => setAbierto(false)}>
        Cancelar
      </Button>
    </form>
  );
}

// ─── Historial ────────────────────────────────────────────────────────────────

type Evento =
  | { clave: string; fecha: string; tipo: 'nota'; nota: ApiNota }
  | { clave: string; fecha: string; tipo: 'actividad'; act: ApiActividad }
  | { clave: string; fecha: string; tipo: 'mensaje'; msg: ApiMensajeCorto };

export function useEventos(ficha: ApiFichaContacto) {
  return useMemo(() => {
    const out: Evento[] = [
      ...ficha.notas.map((n) => ({ clave: `n${n.id}`, fecha: n.created_at, tipo: 'nota' as const, nota: n })),
      ...ficha.actividad.filter((a) => a.tipo !== 'nota').map((a) => ({ clave: `a${a.id}`, fecha: a.created_at, tipo: 'actividad' as const, act: a })),
      ...ficha.mensajes.map((m) => ({ clave: `m${m.id}`, fecha: m.sent_at || m.created_at, tipo: 'mensaje' as const, msg: m })),
    ];
    return out.sort((a, b) => new Date(b.fecha).getTime() - new Date(a.fecha).getTime()).slice(0, 80);
  }, [ficha]);
}

/** La línea de tiempo: un punto por cosa que pasó; las notas internas, con su ícono. */
export function LineaDeTiempo({ ficha, eventos }: { ficha: ApiFichaContacto; eventos: Evento[] }) {
  const { workspace } = useWorkspace();
  const textos = useTextos();
  const etapas = etapasDe(workspace);
  // T1: en un negocio de turnos el vacío no habla de ventas (antes, por error, todos lo decían así)
  const features = useWorkspaceFeatures();
  const soloTurnos = features.hasAppointments && !features.hasSales;
  if (!eventos.length)
    return <p className="text-2sm text-ink-soft">{soloTurnos ? 'Todavía no hay notas ni movimientos.' : 'Todavía no pasó nada con este contacto. Anotá lo que te respondió o agendá un próximo paso.'}</p>;
  return (
    <ol className="flex flex-col">
      {eventos.map((e, i) => {
        const ultimo = i === eventos.length - 1;
        return (
          <li key={e.clave} className="relative flex gap-3 pb-4 last:pb-0">
            {/* El riel: una línea fina que une los puntos */}
            {!ultimo && <span className="absolute top-3 bottom-0 left-[13.5px] w-px bg-line" aria-hidden="true" />}
            <span className="relative flex w-7 shrink-0 justify-center pt-1">
              {e.tipo === 'nota' ? (
                <span className="-mt-1 flex size-7 items-center justify-center rounded-full bg-ambar-bg text-ambar">
                  <StickyNote className="size-3.5" />
                </span>
              ) : (
                <span className="mt-0.5 size-2 rounded-full bg-ink" aria-hidden="true" />
              )}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-2xs text-ink-soft">
                {e.tipo === 'nota' ? (
                  <>
                    Nota interna{e.nota.autor_nombre ? ` de ${e.nota.autor_nombre.split(' ')[0]}` : ''} · {diaMes(e.fecha)}
                  </>
                ) : e.tipo === 'mensaje' ? (
                  <>
                    {diaMes(e.fecha)} · {e.msg.direction === 'inbound' ? 'Escribió' : e.msg.sent_by === 'bot' ? 'Respondió el agente' : 'Le escribieron'} por {nombreCanal(e.msg.channel)}
                  </>
                ) : (
                  <>
                    {diaMes(e.fecha)}
                    {e.act.autor_nombre ? ` · ${e.act.autor_nombre.split(' ')[0]}` : ''}
                  </>
                )}
              </p>
              <p className={cn('text-sm', e.tipo === 'mensaje' ? 'line-clamp-2' : 'whitespace-pre-wrap')}>
                {e.tipo === 'nota' ? e.nota.texto : e.tipo === 'mensaje' ? textoMensaje(e.msg.type, e.msg.body, e.msg.media_nombre) : textoActividad(e.act, ficha.leads, etapas, textos)}
              </p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/** "Pedirle a Pipo" / "Actualizar": Pipo lee la charla (solo lo nuevo, como "Ponerme al día" en Chats) y lo cuenta en dos líneas. */
export function ResumirHistorial({ ficha, onResumen, actualizar = false }: { ficha: ApiFichaContacto; onResumen: (m: MemoriaContacto) => void; actualizar?: boolean }) {
  const [pensando, setPensando] = useState(false);
  if (!ficha.charla) return null;
  return (
    <Button
      variant="outline"
      size="sm"
      disabled={pensando}
      onClick={async () => {
        setPensando(true);
        try {
          const r = await iaTodosApi.ponermeAlDia(ficha.charla!.id);
          onResumen(r.memoria);
        } catch (err) {
          toast.error((err as Error).message);
        } finally {
          setPensando(false);
        }
      }}
    >
      {/* Maxi (11/10): sin la carita, Pipo ya está en el título y flotando abajo */}
      {pensando ? 'Leyendo la charla…' : actualizar ? 'Actualizar' : 'Pedirle a Pipo'}
    </Button>
  );
}

/** CV-117 (10/10): lo que sugiere Pipo, arriba de la ficha: qué hacer primero y, abajo, el resumen y lo pendiente. */
export function SugerenciaDePipo({ m }: { m: MemoriaContacto }) {
  // Sin repetir lo que ya dice "Qué hacer"
  const igual = (x: string) => x.toLowerCase().replace(/[.\s]+$/, '').trim();
  const pendientes = m.pendientes.filter((x) => !m.proximo_paso || igual(x.texto) !== igual(m.proximo_paso)).slice(0, 3);
  return (
    <div className="flex flex-col gap-2.5 rounded-xl bg-caja-2 p-3.5 text-sm" data-sugerencia-pipo>
      {m.proximo_paso && (
        <p className="font-semibold text-ink">
          <span className="me-1.5 inline-block rounded-full bg-acento-suave px-2 py-px text-2xs font-semibold text-violeta">Qué hacer</span>
          {m.proximo_paso}
        </p>
      )}
      <p className="whitespace-pre-wrap text-ink-soft">{m.resumen}</p>
      {pendientes.length > 0 && (
        <ul className="flex flex-col gap-1.5 border-t border-line-soft pt-2.5">
          {pendientes.map((x) => (
            <li key={x.texto} className="flex items-start gap-2 text-2sm">
              <span className={cn('mt-1.5 size-1.5 shrink-0 rounded-full', x.urgente ? 'bg-rojo-punto' : 'bg-ink-faint')} aria-hidden="true" />
              <span>
                {x.texto}
                {x.de && <span className="text-ink-faint"> · {x.de === 'nosotros' ? 'te toca a vos' : 'le toca al cliente'}</span>}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ─── Agregar nota ─────────────────────────────────────────────────────────────

function AgregarNota({ contactId, leadId, onListo, conTarea = false }: { contactId: string; leadId?: string | null; onListo: () => void; conTarea?: boolean }) {
  // A7: el ejemplo de la tarea es del rubro
  const { workspace } = useWorkspace();
  const { tipo } = useTipoNegocio();
  const [modo, setModo] = useState<'nota' | 'tarea'>('nota');
  const [texto, setTexto] = useState('');
  const [vence, setVence] = useState('');
  const [guardando, setGuardando] = useState(false);

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    if (!texto.trim()) return;
    setGuardando(true);
    try {
      if (modo === 'nota') {
        await notasApi.create({ texto: texto.trim(), contact_id: contactId, lead_id: leadId ?? null });
      } else {
        await tasksApi.create({
          title: texto.trim(),
          contact_id: contactId,
          lead_id: leadId ?? null,
          due_date: vence ? new Date(`${vence}T09:00:00`).toISOString() : null,
          status: 'pendiente',
          priority: 'media',
        });
        refrescarAlertas();
      }
      setTexto('');
      setVence('');
      onListo();
    } catch (err) {
      toast.error(`No se pudo guardar: ${(err as Error).message}`);
    } finally {
      setGuardando(false);
    }
  }

  return (
    <form onSubmit={guardar} className="flex flex-col gap-2" data-agregar-nota>
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-medium">{modo === 'nota' ? 'Agregar nota' : 'Agregar tarea'}</h3>
        {conTarea && (
          <Segmentado
            etiqueta="Qué querés anotar"
            rol="tab"
            opciones={[
              { id: 'nota', nombre: 'Nota' },
              { id: 'tarea', nombre: 'Tarea' },
            ]}
            actual={modo}
            onCambio={setModo}
          />
        )}
      </div>
      <Textarea
        value={texto}
        onChange={(e) => setTexto(e.target.value)}
        rows={3}
        className="resize-none bg-sheet"
        placeholder={modo === 'nota' ? 'Qué querés anotar sobre este contacto…' : `Qué hay que hacer. Ej: ${ejemploTarea({ plantillas: workspace?.plantillas, tipo })}`}
        aria-label={modo === 'nota' ? 'Texto de la nota' : 'Tarea'}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) guardar(e);
        }}
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        {modo === 'tarea' ? (
          <label className="flex items-center gap-2 text-2sm text-ink-soft">
            Para el
            <ElegirFecha value={vence} onChange={setVence} className="w-44" aria-label="Para el" />
          </label>
        ) : (
          <span className="text-2xs text-ink-soft">Solo lo ve tu equipo.</span>
        )}
        <Button type="submit" size="sm" disabled={guardando || !texto.trim()}>
          {guardando ? 'Guardando…' : modo === 'nota' ? 'Guardar nota' : 'Crear tarea'}
        </Button>
      </div>
    </form>
  );
}

// ─── Tareas, reuniones y proyectos (la ficha entera) ──────────────────────────

export function Tareas({ tareas, onCambio }: { tareas: ApiTask[]; onCambio: () => void }) {
  const pendientes = tareas.filter((t) => t.status !== 'hecho');
  const hechas = tareas.filter((t) => t.status === 'hecho').slice(0, 3);
  async function marcar(t: ApiTask) {
    try {
      await tasksApi.update(t.id, { status: t.status === 'hecho' ? 'pendiente' : 'hecho' });
      refrescarAlertas();
      onCambio();
    } catch (err) {
      toast.error(`No se pudo actualizar: ${(err as Error).message}`);
    }
  }
  if (!tareas.length) return <p className="text-2sm text-ink-soft">Sin tareas. Las de este contacto aparecen acá.</p>;
  return (
    <ul className="flex flex-col gap-2.5">
      {[...pendientes, ...hechas].map((t) => {
        const hecha = t.status === 'hecho';
        const atrasada = !hecha && vencido(t.due_date);
        return (
          <li key={t.id} className="flex items-start gap-3">
            <span className="flex w-7 shrink-0 justify-center">
              <button
                type="button"
                onClick={() => marcar(t)}
                className={cn('mt-0.5 flex size-[1.125rem] items-center justify-center rounded-sm border transition-colors', hecha ? 'border-primario bg-primario text-primario-texto' : 'border-borde-fuerte hover:border-tinta')}
                aria-label={hecha ? `Marcar "${t.title}" como pendiente` : `Marcar "${t.title}" como hecha`}
              >
                {hecha && <Check className="size-3" strokeWidth={3} />}
              </button>
            </span>
            <div className="min-w-0">
              <p className={cn('text-sm', hecha && 'text-ink-soft line-through')}>{t.title}</p>
              {t.due_date && !hecha && (
                <p className={cn('text-2sm', atrasada ? 'text-rojo' : 'text-ink-soft')}>
                  {atrasada ? 'Venció ' : 'Para '}
                  {diaRelativo(t.due_date)}
                </p>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function Reuniones({ reuniones }: { reuniones: ApiReunion[] }) {
  const t = useTextos();
  const activas = reuniones.filter((r) => r.estado !== 'cancelada');
  // I3: en la inmobiliaria son visitas (en persona, sin invitación por mail)
  if (!activas.length) return <p className="text-2sm text-ink-soft">{vacioDeReuniones(t)}</p>;
  const ahora = Date.now();
  const proximas = activas.filter((r) => new Date(r.fin).getTime() >= ahora).sort((a, b) => a.inicio.localeCompare(b.inicio));
  const pasadas = activas.filter((r) => new Date(r.fin).getTime() < ahora).slice(0, 3);
  return (
    <ul className="flex flex-col gap-2.5">
      {[...proximas, ...pasadas].map((r) => {
        const pasada = new Date(r.fin).getTime() < ahora;
        return (
          <li key={r.id}>
            <Fila
              icono={<Video className={cn('size-5', pasada ? 'text-ink-faint' : 'text-ink-soft')} />}
              titulo={<span className={cn(pasada && 'text-ink-soft')}>{r.titulo}</span>}
              // I4: cuándo, a qué propiedad y quién va
              detalle={[mayus(cuando(r.inicio)), r.propiedad && !r.titulo.includes(r.propiedad.nombre) ? r.propiedad.nombre : null, r.responsable ? `va ${r.responsable.name}` : null].filter(Boolean).join(' · ')}
              accion={
                r.meet_url && !pasada ? (
                  <Button asChild variant="outline" size="sm">
                    <a href={r.meet_url} target="_blank" rel="noopener noreferrer">
                      Entrar
                    </a>
                  </Button>
                ) : undefined
              }
            />
          </li>
        );
      })}
    </ul>
  );
}

// ─── La ficha ─────────────────────────────────────────────────────────────────

export function FichaContacto({
  ficha,
  onCambio,
  onEditar,
  onAgendar,
  variante,
}: {
  ficha: ApiFichaContacto;
  onCambio: () => void;
  onEditar: () => void;
  /** Agendar una reunión (solo en negocios que venden) */
  onAgendar?: () => void;
  variante: 'panel' | 'pagina';
}) {
  const navigate = useNavigate();
  const t = useTextos();
  const esCompu = useEsCompu();
  const { role, accesos } = useWorkspace();
  const features = useWorkspaceFeatures();
  const conTurnos = features.hasAppointments && accesos.turnos !== 'no';
  const soloMira = role === 'viewer' || accesos.turnos === 'ver';
  // T3 (Bloque 15): un negocio solo de turnos no habla de oportunidades ni de reuniones
  const soloTurnos = features.hasAppointments && !features.hasSales;
  const { textos: deTurnos, tipo: tipoTurnos } = useTipoNegocio();
  const eventos = useEventos(ficha);
  const [resumen, setResumen] = useState<MemoriaContacto | null>(null);
  const [pestana, setPestana] = useState<'resumen' | 'historial' | 'notas'>('resumen');
  useEffect(() => {
    setResumen(null);
    setPestana('resumen');
  }, [ficha.contact.id]);

  const c = ficha.contact;
  const abiertas = ficha.leads.filter((l) => !l.cerrada_at);
  const principal = abiertas[0] ?? ficha.leads[0] ?? null;
  const panel = variante === 'panel';
  const conPestanas = !panel && !esCompu;
  const canalChat = ficha.charla?.canal ?? (c.phone ? 'whatsapp' : null);
  const rutaChat = ficha.charla ? `/crm/chats?charla=${ficha.charla.id}` : c.phone ? `/crm/chats?contacto=${encodeURIComponent(c.phone)}` : null;
  const wa = linkWhatsapp(c.phone);

  async function borrar() {
    if (!(await preguntar(`¿Borrar a ${c.name}? Sus ${soloTurnos ? deTurnos.varios : t.oportunidades.toLowerCase()} y notas quedan guardadas pero sin ${t.contacto}.`))) return;
    try {
      await contactsApi.delete(c.id);
      toast.success('Contacto borrado');
      navigate('/crm/contactos');
    } catch (err) {
      toast.error(`No se pudo borrar: ${(err as Error).message}`);
    }
  }

  // ── Cabecera
  const cabecera = (
    // En el celular los botones van en su propia fila, a todo el ancho (al lado de la foto no entraban y "Editar" quedaba abajo de "Abrir chat")
    <header className={cn('relative grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-4 gap-y-3 pe-9', !panel && 'sm:items-start')}>
      <Avatar nombre={c.name} className={cn('text-xl font-semibold', panel ? 'size-16' : 'size-16 sm:row-span-2 sm:size-20 sm:text-2xl')} />
      <div className="min-w-0">
        <h2 className={cn('truncate font-semibold tracking-[-0.02em]', panel ? 'text-titulo' : 'text-titulo sm:text-[1.75rem] sm:leading-[2.125rem]')}>{c.name}</h2>
        <p className="truncate text-sm text-ink-soft">{[c.company !== c.name ? c.company : null, c.rubro, c.ciudad].filter(Boolean).join(' · ') || (soloTurnos ? telefono(c.phone) || 'Sin teléfono' : 'Sin datos del negocio')}</p>
      </div>
      <div className={cn('col-span-2 -me-9 flex gap-2', !panel && 'sm:col-span-1 sm:col-start-2 sm:me-0')}>
        {rutaChat && (
          <Button asChild className={cn('flex-1', !panel && 'sm:flex-none')}>
            <Link to={rutaChat}>
              {canalChat ? <LogoCanal canal={canalChat} mono titulo={false} className="size-4" /> : <MessageCircle />} Abrir chat
            </Link>
          </Button>
        )}
        <Button variant="outline" onClick={onEditar} className={cn('flex-1', !panel && 'sm:flex-none')}>
          <Pencil /> Editar
        </Button>
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" className="absolute -top-1 right-0" aria-label="Más acciones">
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          {panel && (
            <DropdownMenuItem asChild>
              <Link to={`/crm/contactos/${c.id}`}>
                <SquareArrowOutUpRight className="size-4" /> Ver la ficha completa
              </Link>
            </DropdownMenuItem>
          )}
          {onAgendar && (
            <DropdownMenuItem onSelect={onAgendar}>
              <CalendarPlus className="size-4" /> Agendar {t.reunion}
            </DropdownMenuItem>
          )}
          {c.phone && (
            <DropdownMenuItem asChild>
              <a href={`tel:${c.phone}`}>
                <Phone className="size-4" /> Llamar
              </a>
            </DropdownMenuItem>
          )}
          {wa && (
            <DropdownMenuItem asChild>
              <a href={wa} target="_blank" rel="noopener noreferrer">
                <MessageCircle className="size-4" /> Abrir en WhatsApp
              </a>
            </DropdownMenuItem>
          )}
          {c.email && (
            <DropdownMenuItem asChild>
              <a href={`mailto:${c.email}`}>
                <Mail className="size-4" /> Mandar mail
              </a>
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={borrar} className="text-rojo focus:text-rojo">
            <Trash2 className="size-4" /> Borrar contacto
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </header>
  );

  // ── Bloques
  // CV-117 (10/10, Maxi): primero lo que sugiere Pipo; si todavía no leyó la charla, el botón para pedírselo
  const memoria = resumen ?? c.memoria ?? null;
  const pipo = (memoria || ficha.charla) && (
    <Bloque
      key="pipo"
      titulo={
        // Maxi (11/10): sin la carita (se repetía con el botón y el Pipo flotante)
        'Lo que sugiere Pipo'
      }
      accion={<ResumirHistorial ficha={ficha} onResumen={setResumen} actualizar={!!memoria} />}
    >
      {memoria ? <SugerenciaDePipo m={memoria} /> : <p className="text-2sm text-ink-soft">Pipo lee la charla con esta persona y te dice qué hacer ahora.</p>}
    </Bloque>
  );
  const datos = (
    <Bloque key="datos" titulo="Datos de contacto">
      <DatosDeContacto ficha={ficha} onEditar={onEditar} />
      {c.notes && <p className="text-2sm whitespace-pre-wrap text-ink-soft">{c.notes}</p>}
    </Bloque>
  );
  const proximo = !soloTurnos && abiertas[0] && (
    <Bloque key="proximo" titulo="Próximo paso">
      <ProximoPaso lead={abiertas[0]} />
    </Bloque>
  );
  const oportunidad =
    soloTurnos ? null : panel ? (
      principal && (
        <Bloque key="op" titulo={`${mayuscula(t.oportunidad)} asociada`}>
          <FilaOportunidad lead={principal} conBoton={false} />
        </Bloque>
      )
    ) : (
      <Bloque key="op" titulo={ficha.leads.length > 1 ? t.oportunidades : mayuscula(t.oportunidad)} accion={<NuevaOportunidad contactId={c.id} empresa={c.company} onCreada={onCambio} />}>
        {ficha.leads.length ? (
          <div className="flex flex-col gap-3">
            {ficha.leads.map((l) => (
              <FilaOportunidad key={l.id} lead={l} conBoton={!esCompu} />
            ))}
          </div>
        ) : (
          <p className="text-2sm text-ink-soft">Todavía no tiene {t.oportunidades.toLowerCase()}. Creá una cuando haya interés: así aparece en el embudo.</p>
        )}
      </Bloque>
    );
  // Fidelización (decisión del 04/10): su tarjeta, en la ficha del cliente
  const tarjeta = conTurnos && (
    <div key="tarjeta" className="border-t border-line-soft py-4 first:border-t-0 first:pt-0">
      <TarjetaDelCliente contactoId={c.id} nombre={c.name} soloLectura={soloMira} />
    </div>
  );
  // CV-189: la cuenta corriente (con Pedidos)
  const cuenta = !panel && features.pedidos && (
    <CuentaDelCliente key="cuenta" contactoId={c.id} nombre={c.name} soloLectura={role === 'viewer'} />
  );
  const turnos = !panel && conTurnos && (
    <Bloque key="turnos" titulo={`Sus ${deTurnos.varios}`}>
      <TurnosDelCliente contactoId={c.id} soloLectura={soloMira} />
    </Bloque>
  );
  const extrasTurnos = !panel && conTurnos && (
    <div key="gustos" className="flex flex-col gap-3 border-t border-line-soft py-4 first:border-t-0 first:pt-0">
      {tipoTurnos === 'clases' && <FijosDelCliente contactoId={c.id} soloLectura={soloMira} />}
      <GustosDelCliente contactoId={c.id} soloLectura={soloMira} />
    </div>
  );
  const pendientes = ficha.tasks.filter((x) => x.status !== 'hecho').length;
  const tareas = !panel && (
    <Bloque key="tareas" titulo={<>Tareas{pendientes > 0 && <span className="ms-1.5 font-normal text-ink-soft tabular-nums">{pendientes}</span>}</>}>
      <Tareas tareas={ficha.tasks} onCambio={onCambio} />
    </Bloque>
  );
  const reuniones = !panel && (!soloTurnos || ficha.reuniones.length > 0) && (
    <Bloque
      key="reuniones"
      titulo={t.reuniones}
      accion={
        onAgendar && (
          <Button variant="ghost" size="sm" onClick={onAgendar}>
            <CalendarPlus /> Agendar
          </Button>
        )
      }
    >
      <Reuniones reuniones={ficha.reuniones} />
    </Bloque>
  );
  const proyectos = !panel && ficha.projects.length > 0 && (
    <Bloque key="proyectos" titulo="Proyectos">
      <ul className="flex flex-col gap-2.5">
        {ficha.projects.map((p) => (
          <li key={p.id}>
            <Fila
              icono={<CheckSquare className="size-5 text-ink-soft" />}
              titulo={
                <Link to={`/crm/proyectos?proyecto=${p.id}`} className="hover:underline">
                  {p.name}
                </Link>
              }
              detalle={avance(p.entregables) !== null ? `${avance(p.entregables)}% hecho` : undefined}
            />
          </li>
        ))}
      </ul>
    </Bloque>
  );
  // T1: en un negocio de turnos se llama "Notas y movimientos" (los turnos tienen su propio historial)
  const historial = (cuantos?: number, titulo = soloTurnos ? 'Notas y movimientos' : 'Historial') => (
    <Bloque key="historial" titulo={titulo}>
      <LineaDeTiempo ficha={ficha} eventos={cuantos ? eventos.slice(0, cuantos) : eventos} />
      {cuantos && eventos.length > cuantos && (
        <button type="button" onClick={() => (conPestanas ? setPestana('historial') : navigate(`/crm/contactos/${c.id}`))} className="self-start text-2sm font-medium text-violeta hover:underline">
          Ver todo el historial ({eventos.length})
        </button>
      )}
    </Bloque>
  );
  const nota = (conTarea: boolean) => (
    <div key="nota" className="border-t border-line-soft pt-4 first:border-t-0 first:pt-0">
      <AgregarNota contactId={c.id} leadId={principal?.id} onListo={onCambio} conTarea={conTarea} />
    </div>
  );

  // ── Panel de la lista (compu)
  if (panel)
    return (
      <div className="flex flex-col gap-5" data-ficha-contacto="panel">
        {cabecera}
        <div className="flex flex-col">
          {pipo}
          {proximo}
          {oportunidad}
          {tarjeta}
          {datos}
          {historial(6)}
          {nota(false)}
        </div>
      </div>
    );

  // ── Celular: pestañas Resumen, Historial y Notas
  if (conPestanas) {
    const notas = ficha.notas;
    return (
      <div className="flex flex-col" data-ficha-contacto="celular">
        <Link to="/crm/contactos" className="-ms-1 mb-4 inline-flex items-center gap-1 self-start text-base text-ink-soft">
          <ChevronLeft className="size-5" /> {mayuscula(t.contactos)}
        </Link>
        {cabecera}
        <div className="-mx-4 mt-5 grid grid-cols-3 border-b border-line-soft px-4" role="tablist" aria-label="Qué ver">
          {(
            [
              ['resumen', 'Resumen'],
              ['historial', soloTurnos ? 'Movimientos' : 'Historial'],
              ['notas', 'Notas'],
            ] as const
          ).map(([id, nombre]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={pestana === id}
              onClick={() => setPestana(id)}
              className={cn('-mb-px h-11 border-b-2 text-sm font-medium transition-colors', pestana === id ? 'border-ink text-ink' : 'border-transparent text-ink-soft')}
            >
              {nombre}
            </button>
          ))}
        </div>
        <div className="flex flex-col pt-5">
          {pestana === 'resumen' && [pipo, extrasTurnos, proximo, cuenta, oportunidad, turnos, tareas, tarjeta, reuniones, proyectos, datos, historial(3, soloTurnos ? 'Notas y movimientos' : 'Historial reciente')]}
          {pestana === 'historial' && historial()}
          {pestana === 'notas' && (
            <>
              {nota(true)}
              <section className="flex flex-col gap-3 border-t border-line-soft py-4">
                {notas.length ? (
                  <LineaDeTiempo ficha={ficha} eventos={notas.map((n) => ({ clave: `n${n.id}`, fecha: n.created_at, tipo: 'nota' as const, nota: n }))} />
                ) : (
                  <Vacio compacto titulo="Sin notas" texto="Lo que anotes de esta persona queda acá. Solo lo ve tu equipo." />
                )}
              </section>
            </>
          )}
        </div>
      </div>
    );
  }

  // ── Compu: la ficha entera en dos columnas
  return (
    <div className="flex flex-col gap-6" data-ficha-contacto="pagina">
      <Link to="/crm/contactos" className="-ms-1 inline-flex items-center gap-1 self-start text-sm text-ink-soft hover:text-ink">
        <ChevronLeft className="size-4" /> {mayuscula(t.contactos)}
      </Link>
      {cabecera}
      <div className="grid items-start gap-x-10 gap-y-2 lg:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_380px]">
        {/* CV-117: por prioridad: Pipo, lo que viene, lo último, tareas, la tarjeta y, al final, datos, historial y notas */}
        <div className="flex min-w-0 flex-col">
          {pipo}
          {/* En turnos, "Qué le gusta" trae las sugerencias de Pipo (con quién y qué suele pedir): va arriba */}
          {extrasTurnos}
          {proximo}
          {cuenta}
          {oportunidad}
          {turnos}
          {tareas}
          {tarjeta}
          {datos}
          {historial()}
          {nota(true)}
        </div>
        <aside className="flex min-w-0 flex-col lg:border-l lg:border-line-soft lg:ps-8">
          {reuniones}
          {proyectos}
        </aside>
      </div>
    </div>
  );
}
