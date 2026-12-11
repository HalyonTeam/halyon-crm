import { TEXTOS } from '@/crm/lib/textos';
import { useEffect, useMemo, useState } from 'react';
import { ProximoPaso } from '@/crm/components/proximo-paso';
import { ReunionForm } from '@/crm/components/reunion-form';
import { useWorkspace } from '@/crm/hooks/use-workspace';
import { useWorkspaceFeatures } from '@/crm/hooks/use-workspace-features';
import { detectarCompartido } from '@/crm/lib/detectar-compartido';
import { nombreCanal } from '@/crm/lib/canales';
import { useTipoNegocio } from '@/crm/lib/turnos-tipo';
import { TurnosDelCliente } from '@/crm/pages/contacts/turnos-del-cliente';
import { Avatar } from '@/crm/layout/components/user-menu';
import { refrescarAlertas } from '@/crm/lib/alertas-store';
import { etapaPorId, etapasDe } from '@/crm/lib/embudo';
import {
  Building2,
  CalendarPlus,
  CheckSquare,
  ExternalLink,
  Instagram,
  Mail,
  MapPin,
  Phone,
  Plus,
  Store,
  Target,
  UserPlus,
} from '@/components/iconos';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import {
  conversacionesApi,
  iaTodosApi,
  leadsApi,
  tasksApi,
  teamApi,
  type ApiFichaContacto,
  type ApiLead,
  type Conversacion,
  type MemoriaContacto,
  type MiembroCorto,
} from '@/lib/crm-api';
import { hace, linkWhatsapp, monto, telefono } from '@/lib/formato';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { EtapaChip, SemaforoChip } from '@/components/halyon/embudo';
import { PedidosDeLaCharla } from '@/crm/pages/pedidos/de-la-charla';
import { Dato } from '@/components/halyon/piezas';
import { MarcaIA, PIPO, PipoCara, TarjetaIA } from '@/components/halyon/pipo';
import { nombreCharla } from './util';
import { LineaDeTiempo, SugerenciaDePipo, Tareas, useEventos, useFichaContacto } from '@/crm/pages/contacts/ficha-contacto';

type OportunidadCorta = Pick<
  ApiLead,
  | 'id'
  | 'title'
  | 'stage'
  | 'semaforo'
  | 'necesidad'
  | 'proxima_accion'
  | 'proxima_accion_at'
  | 'monto'
  | 'moneda'
  | 'cerrada_at'
>;

let cacheEquipo: MiembroCorto[] | null = null;
export function useEquipo() {
  const [equipo, setEquipo] = useState<MiembroCorto[]>(cacheEquipo ?? []);
  useEffect(() => {
    if (cacheEquipo) return;
    teamApi
      .corto()
      .then((l) => {
        cacheEquipo = l;
        setEquipo(l);
      })
      .catch(() => {});
  }, []);
  return equipo;
}

function Bloque({
  titulo,
  children,
  accion,
}: {
  titulo: string;
  children: React.ReactNode;
  accion?: React.ReactNode;
}) {
  return (
    // Tanda 2 (10/10): sin líneas entre bloques; cada uno con su título y aire
    <section className="flex flex-col gap-2.5 px-4 pt-5">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-2sm font-semibold">{titulo}</h3>
        {accion}
      </div>
      {children}
    </section>
  );
}

export function TareaRapida({
  contactId,
  leadId,
  nombre,
  onListo,
}: {
  contactId: string | null;
  leadId: string | null;
  nombre: string;
  onListo: () => void;
}) {
  const [titulo, setTitulo] = useState('');
  const [dias, setDias] = useState(1);
  const [guardando, setGuardando] = useState(false);
  return (
    <form
      className="flex flex-col gap-2 rounded-md border border-line bg-sheet p-3"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!titulo.trim()) return;
        setGuardando(true);
        try {
          const d = new Date();
          d.setDate(d.getDate() + dias);
          d.setHours(dias === 0 ? Math.min(d.getHours() + 2, 20) : 10, 0, 0, 0);
          await tasksApi.create({
            title: titulo.trim(),
            contact_id: contactId,
            lead_id: leadId,
            due_date: d.toISOString(),
            status: 'pendiente',
            priority: 'media',
          });
          refrescarAlertas();
          toast.success('Tarea creada');
          onListo();
        } catch (err) {
          toast.error(`No se pudo crear: ${(err as Error).message}`);
        } finally {
          setGuardando(false);
        }
      }}
    >
      <Input
        autoFocus
        value={titulo}
        onChange={(e) => setTitulo(e.target.value)}
        placeholder={`Ej: Llamar a ${nombre.split(' ')[0]}`}
        aria-label="Tarea"
      />
      <div
        className="flex flex-wrap gap-1.5"
        role="group"
        aria-label="Para cuándo"
      >
        {[
          ['Hoy', 0],
          ['Mañana', 1],
          ['En 3 días', 3],
          ['En una semana', 7],
        ].map(([n, v]) => (
          <button
            key={n}
            type="button"
            onClick={() => setDias(v as number)}
            className={cn(
              'inline-flex h-8 items-center rounded-full px-3 text-2sm font-medium transition-colors lg:h-7',
              dias === v
                ? 'pastilla-elegida'
                : 'bg-paper-2 text-ink-soft hover:text-ink',
            )}
          >
            {n}
          </button>
        ))}
      </div>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={onListo}>
          Cancelar
        </Button>
        <Button type="submit" size="sm" disabled={guardando || !titulo.trim()}>
          Crear tarea
        </Button>
      </div>
    </form>
  );
}

const DIAS_CUANDO: Record<string, number> = {
  hoy: 0,
  mañana: 1,
  'en 3 días': 3,
  'la semana que viene': 7,
};

export function ResumenIA({
  conv,
  soloLectura,
  onCambio,
  autoPedir = false,
}: {
  conv: Conversacion;
  soloLectura: boolean;
  onCambio: () => void;
  /** Lo pide solo al mostrarse (cuando la persona abrió el resumen plegado). */
  autoPedir?: boolean;
}) {
  // "Ponerme al día" (PR-2): la memoria del contacto se actualiza solo con lo nuevo
  const [estado, setEstado] = useState<'nada' | 'pensando' | 'listo'>('nada');
  const [m, setM] = useState<MemoriaContacto | null>(null);
  const [leidos, setLeidos] = useState(0);
  const [aplicado, setAplicado] = useState<string | null>(null);
  const [fallo, setFallo] = useState<string | null>(null);

  useEffect(() => {
    setEstado('nada');
    setM(null);
    setAplicado(null);
    setFallo(null);
  }, [conv.id]);
  useEffect(() => {
    if (autoPedir) void pedir();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoPedir, conv.id]);

  async function pedir(forzar = false) {
    setEstado('pensando');
    try {
      const x = await iaTodosApi.ponermeAlDia(conv.id, forzar);
      setM(x.memoria);
      setLeidos(x.nuevos_leidos);
      setEstado('listo');
    } catch (e) {
      toast.error((e as Error).message);
      setEstado('nada');
    }
  }

  async function aplicar() {
    if (!m?.oportunidad_id) return;
    const d = new Date();
    const dias = DIAS_CUANDO[m.cuando] ?? 1;
    d.setDate(d.getDate() + dias);
    d.setHours(dias === 0 ? Math.min(d.getHours() + 2, 19) : 10, 0, 0, 0);
    try {
      await leadsApi.update(m.oportunidad_id, {
        ...(m.semaforo ? { semaforo: m.semaforo } : {}),
        ...(m.proximo_paso
          ? {
              proxima_accion: m.proximo_paso,
              proxima_accion_at: d.toISOString(),
            }
          : {}),
      });
      setAplicado(new Date().toISOString());
      setFallo(null);
      toast.success('Oportunidad actualizada');
      onCambio();
    } catch (e) {
      setFallo((e as Error).message);
    }
  }

  if (estado !== 'listo' || !m) {
    return (
      <button
        type="button"
        onClick={() => pedir()}
        disabled={estado === 'pensando'}
        data-ponerme-al-dia
        className="flex w-full items-center gap-2.5 rounded-md border border-line-soft px-3 py-2.5 text-left text-2sm transition-colors hover:border-line-strong hover:bg-paper-2 disabled:opacity-70"
      >
        <PipoCara
          tamano="md"
          className={cn('size-7', estado === 'pensando' && 'animate-pulse')}
        />
        <span className="flex flex-col">
          <span className="font-medium">
            {estado === 'pensando'
              ? `${PIPO} está juntando lo que sabe…`
              : '¿Quién es esta persona?'}
          </span>
          <span className="text-2xs text-ink-soft">
            {`Lo que sabe ${PIPO} de todas sus charlas: qué busca, en qué quedaron y qué sigue`}
          </span>
        </span>
      </button>
    );
  }
  const urgentes = m.pendientes.filter((p) => p.urgente);
  return (
    <div data-memoria>
      <TarjetaIA
        estado={aplicado ? 'aplicado' : 'sugerencia'}
        className="gap-2.5"
      >
        <MarcaIA
          estado={aplicado ? 'aplicado' : 'sugerencia'}
          cuando={aplicado}
        />
        <p className="text-sm leading-snug">{m.resumen}</p>
        <dl className="flex flex-col gap-1.5 text-2sm">
          {m.busca && (
            <div>
              <dt className="text-2xs font-medium text-ink-soft uppercase tracking-wide">
                Qué busca
              </dt>
              <dd>{m.busca}</dd>
            </div>
          )}
          {m.ultimo_acuerdo && (
            <div>
              <dt className="text-2xs font-medium text-ink-soft uppercase tracking-wide">
                Último acuerdo
              </dt>
              <dd>{m.ultimo_acuerdo}</dd>
            </div>
          )}
          {m.pendientes.length > 0 && (
            <div>
              <dt className="text-2xs font-medium text-ink-soft uppercase tracking-wide">
                Pendiente
              </dt>
              <dd>
                <ul className="flex flex-col gap-0.5">
                  {m.pendientes.map((p, i) => (
                    <li
                      key={i}
                      className={cn(
                        'flex items-start gap-1.5',
                        p.urgente && 'font-medium text-rojo',
                      )}
                    >
                      <span
                        className={cn(
                          'mt-1.5 size-2 shrink-0 rounded-full',
                          p.urgente ? 'bg-rojo-punto' : 'bg-ambar',
                        )}
                        aria-hidden="true"
                      />
                      <span>
                        {p.texto}
                        {p.de && (
                          <span className="font-normal text-ink-soft">
                            {' '}
                            ({p.de === 'cliente' ? 'del cliente' : 'nuestro'})
                          </span>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              </dd>
            </div>
          )}
          {m.compromisos.length > 0 && (
            <div>
              <dt className="text-2xs font-medium text-ink-soft uppercase tracking-wide">
                Compromisos
              </dt>
              <dd>
                {m.compromisos
                  .map((c) => `${c.texto}${c.cuando ? ` (${c.cuando})` : ''}`)
                  .join(' · ')}
              </dd>
            </div>
          )}
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            {m.ultimo_contacto_at && (
              <span>
                <span className="text-ink-soft">Último contacto:</span>{' '}
                {hace(m.ultimo_contacto_at)}
              </span>
            )}
            {m.semaforo && (
              <span className="flex items-center gap-1.5">
                <span className="text-ink-soft">Semáforo:</span>{' '}
                <SemaforoChip valor={m.semaforo} />
              </span>
            )}
          </div>
          {m.proximo_paso && (
            <div>
              <dt className="text-2xs font-medium text-ink-soft uppercase tracking-wide">
                Próxima acción sugerida
              </dt>
              <dd>
                {m.proximo_paso} ({m.cuando})
              </dd>
            </div>
          )}
        </dl>
        <div className="flex flex-wrap gap-2">
          {m.oportunidad_id &&
            !soloLectura &&
            !aplicado &&
            (m.semaforo || m.proximo_paso) && (
              <Button size="sm" onClick={aplicar}>
                Aplicar a la oportunidad
              </Button>
            )}
          <Button size="sm" variant="ghost" onClick={() => pedir()}>
            Actualizar
          </Button>
          <Button size="sm" variant="ghost" onClick={() => pedir(true)}>
            Releer todo
          </Button>
        </div>
        {fallo && <MarcaIA estado="fallo" motivo={fallo} />}
        <p className="text-2xs text-ink-soft">
          Memoria de {PIPO}: actualizada {hace(m.actualizado_at)}
          {leidos
            ? ` con ${leidos === 1 ? '1 mensaje nuevo' : `${leidos} mensajes nuevos`}`
            : ' (nada nuevo, sin gastar IA)'}{' '}
          · {m.fuentes.mensajes} mensajes y {m.fuentes.notas} notas leídos en
          total
          {urgentes.length
            ? ` · ${urgentes.length === 1 ? '1 pendiente urgente' : `${urgentes.length} pendientes urgentes`}`
            : ''}
          . Revisalo antes de usarlo.
        </p>
      </TarjetaIA>
    </div>
  );
}

/** Quien escribe todavía no está en contactos (o solo tiene el número como nombre). */
export function sinContacto(conv: Conversacion) {
  const c = conv.contact;
  return (
    !c ||
    !c.name ||
    c.name.trim() === conv.contacto_ref ||
    c.name.replace(/\D/g, '') === conv.contacto_ref.replace(/\D/g, '')
  );
}

/**
 * Agregar a contactos desde la charla (P18). CV-08: viene completo con lo que
 * se sabe: el nombre del perfil, por dónde escribió (número o usuario) y lo
 * que Pipo detectó en la charla (negocio, ciudad, rubro, mail). Solo queda
 * revisar y confirmar.
 */
export function AgregarAContactos({
  conv,
  onGuardado,
}: {
  conv: Conversacion;
  onGuardado: () => void;
}) {
  const { workspace } = useWorkspace();
  const perfil =
    conv.contact?.name && !sinContacto(conv)
      ? conv.contact.name
      : (conv.nombre_sugerido ?? '');
  const [nombre, setNombre] = useState(perfil);
  const [negocio, setNegocio] = useState(conv.contact?.company ?? '');
  const [ciudad, setCiudad] = useState('');
  const [rubro, setRubro] = useState('');
  const [email, setEmail] = useState('');
  const [dePipo, setDePipo] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const esMail = conv.canal === 'email';

  // Lo que Pipo ya encontró en la charla (la misma detección de "Encontré información nueva")
  useEffect(() => {
    if (!workspace?.ai_features_enabled) return;
    let vivo = true;
    detectarCompartido(conv.id)
      .then((d) => {
        if (!vivo) return;
        const v = (k: string) => d.nuevos[k]?.valor?.trim() ?? '';
        let alguno = false;
        const poner = (k: string, set: (x: string) => void, actual: string) => {
          if (v(k) && !actual) {
            set(v(k));
            alguno = true;
          }
        };
        poner('name', setNombre, perfil);
        poner('company', setNegocio, conv.contact?.company ?? '');
        poner('ciudad', setCiudad, '');
        poner('rubro', setRubro, '');
        if (!esMail) poner('email', setEmail, '');
        setDePipo(alguno);
      })
      .catch(() => {});
    return () => {
      vivo = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conv.id]);

  const por =
    conv.canal === 'whatsapp'
      ? `WhatsApp · ${telefono(conv.contacto_ref)}`
      : esMail
        ? `Mail · ${conv.contacto_ref}`
        : `${nombreCanal(conv.canal)}${conv.nombre_sugerido ? ` · ${conv.nombre_sugerido}` : ''}`;
  // CV-86: sin la caja punteada; cada campo con su etiqueta, uno debajo del otro (antes "centro de estétic" se cortaba)
  const campo = (etiqueta: string, input: React.ReactNode) => (
    <label className="flex flex-col gap-1">
      <span className="text-2xs font-medium text-ink-soft">{etiqueta}</span>
      {input}
    </label>
  );
  return (
    <form
      className="flex flex-col gap-3 border-t border-line-soft px-5 py-4 text-left"
      data-agregar-contacto
      onSubmit={async (e) => {
        e.preventDefault();
        if (!nombre.trim()) return;
        setGuardando(true);
        try {
          await conversacionesApi.guardarContacto(conv.id, {
            nombre: nombre.trim(),
            ...(negocio.trim() ? { negocio: negocio.trim() } : {}),
            ...(ciudad.trim() ? { ciudad: ciudad.trim() } : {}),
            ...(rubro.trim() ? { rubro: rubro.trim() } : {}),
            ...(email.trim() && !esMail ? { email: email.trim() } : {}),
          });
          toast.success('Guardado en contactos');
          onGuardado();
        } catch (err) {
          toast.error((err as Error).message);
        } finally {
          setGuardando(false);
        }
      }}
    >
      <div>
        <h3 className="text-2sm font-semibold">Todavía no está en tus contactos</h3>
        <p className="mt-0.5 text-2xs text-ink-soft">Entró por {por}</p>
      </div>
      {campo('Nombre', <Input value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Cómo se llama" autoFocus={false} />)}
      {campo('Negocio (opcional)', <Input value={negocio} onChange={(e) => setNegocio(e.target.value)} placeholder="Ej: Estética Azul" />)}
      {campo('Ciudad', <Input value={ciudad} onChange={(e) => setCiudad(e.target.value)} placeholder="Ej: Tandil" />)}
      {campo('Rubro', <Input value={rubro} onChange={(e) => setRubro(e.target.value)} placeholder="Ej: centro de estética" />)}
      {!esMail && campo('Mail (opcional)', <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="nombre@mail.com" />)}
      {dePipo && (
        <p className="flex items-start gap-1.5 text-2xs text-ink-soft">
          <PipoCara tamano="xs" className="size-4" />
          <span>
            <span className="font-medium text-violeta">{PIPO}</span> lo completó con lo que dijo en la charla. Revisalo antes de guardar.
          </span>
        </p>
      )}
      <Button type="submit" disabled={guardando || !nombre.trim()} className="w-full">
        <UserPlus /> Agregar a contactos
      </Button>
    </form>
  );
}

/** useEventos necesita la ficha: sin ficha, una lista vacía (los hooks no pueden ir adentro de un if). */
function useEventosSeguro(ficha: ApiFichaContacto | null) {
  const vacia = useMemo(() => ({ notas: [], actividad: [], mensajes: [] }) as unknown as ApiFichaContacto, []);
  return useEventos(ficha ?? vacia);
}

export function PanelLateral({
  conv,
  oportunidades,
  soloLectura,
  onCambio,
}: {
  conv: Conversacion;
  oportunidades: OportunidadCorta[];
  soloLectura: boolean;
  onCambio: () => void;
}) {
  const { workspace, accesos, permisos } = useWorkspace();
  const features = useWorkspaceFeatures();
  // T3 (Bloque 15): en un negocio solo de turnos no hay "oportunidad": se ven sus turnos
  const soloTurnos = features.hasAppointments && !features.hasSales;
  // CV-191: sin el Embudo (con Pedidos viene apagado) no se muestra lo de oportunidades
  const conEmbudo = features.hasSales && features.embudo !== false;
  const { textos: deTurnos } = useTipoNegocio();
  const etapas = etapasDe(workspace);
  const [tarea, setTarea] = useState(false);
  const [reunion, setReunion] = useState(false);
  const [nuevaOp, setNuevaOp] = useState(false);
  const [tituloOp, setTituloOp] = useState('');
  const nombre = nombreCharla(conv);
  const c = conv.contact;
  const abierta = oportunidades.find((o) => !o.cerrada_at) ?? null;
  const cerradas = oportunidades.filter((o) => o.cerrada_at);
  const wa = linkWhatsapp(
    conv.canal === 'whatsapp' ? conv.contacto_ref : c?.phone,
  );
  // CV-164: la ficha del contacto (lo que sugiere Pipo, tareas e historial), si ya es contacto
  const { ficha, cargar: recargarFicha } = useFichaContacto(c && !sinContacto(conv) ? c.id : null);
  const memoria: MemoriaContacto | null = ficha?.contact.memoria ?? null;
  const eventos = useEventosSeguro(ficha);
  const pendientes = (ficha?.tasks ?? []).filter((t) => t.status !== 'hecho');
  const conPipo = !!workspace?.ai_features_enabled && permisos.asistente !== false;

  useEffect(() => {
    setTarea(false);
    setNuevaOp(false);
  }, [conv.id]);

  return (
    <div className="flex flex-col pb-6">
      {/* CV-86: arriba, quién es y lo que se puede hacer con esa persona, todo junto (antes "Tarea" y "Reunión" iban sueltos más abajo) */}
      {/* Tanda 2 (10/10, como el inbox de baked): avatar grande, el nombre y la etapa en píldora */}
      <div className="flex flex-col items-center gap-3 px-4 pt-6 text-center">
        <Avatar nombre={nombre} className="size-20 text-2xl" />
        <div className="flex min-w-0 max-w-full flex-col items-center">
          <p className="text-lg font-semibold break-words">{nombre}</p>
          {c?.company && <p className="text-2sm text-ink-soft">{c.company}</p>}
          {abierta && conEmbudo && (
            <span className="mt-2">
              <EtapaChip etapa={abierta.stage} etapas={etapas} />
            </span>
          )}
          {c && !sinContacto(conv) && (
            <Link to={`/crm/contactos/${c.id}`} className="mt-1 inline-flex items-center gap-1 text-2sm font-medium text-ink underline decoration-line-strong underline-offset-2 hover:decoration-ink" data-ir-a-ficha>
              {TEXTOS.fichaCompleta} <ExternalLink className="size-3.5" />
            </Link>
          )}
        </div>
        {!soloLectura && !tarea && (
          // C1 (auditoría): en turnos, "Sacar turno" ya está en "Sus turnos"; acá no se repite
          <div className="flex flex-wrap justify-center gap-2" role="group" aria-label="Acciones">
            <button type="button" onClick={() => setTarea(true)} className="inline-flex h-9 items-center gap-1.5 rounded-full border border-borde px-3.5 text-2sm font-medium transition-colors hover:bg-caja lg:h-8" data-accion-tarea>
              <CheckSquare className="size-4 text-ink-soft" /> Nueva tarea
            </button>
            {!soloTurnos && (
              <button type="button" onClick={() => setReunion(true)} className="inline-flex h-9 items-center gap-1.5 rounded-full border border-borde px-3.5 text-2sm font-medium transition-colors hover:bg-caja lg:h-8" data-accion-reunion>
                <CalendarPlus className="size-4 text-ink-soft" /> Reunión
              </button>
            )}
          </div>
        )}
        {!soloLectura && tarea && (
          <div className="w-full text-left">
            <TareaRapida contactId={c?.id ?? null} leadId={abierta?.id ?? null} nombre={nombre} onListo={() => setTarea(false)} />
          </div>
        )}
      </div>
      {!soloLectura && sinContacto(conv) && <AgregarAContactos key={conv.id} conv={conv} onGuardado={onCambio} />}

      {/* CV-170: los pedidos del cliente y "Cargar pedido" desde la charla */}
      {conv.canal !== 'email' && accesos.proyectos !== 'no' && (
        <PedidosDeLaCharla contacto={c && !sinContacto(conv) ? { id: c.id, name: c.name ?? null, phone: c.phone ?? null } : null} conversacionId={conv.id} canal={conv.canal} soloLectura={soloLectura || accesos.proyectos === 'ver'} />
      )}

      {/* 04/10: el resumen de Pipo vive arriba del campo para escribir (plegado), no acá */}

      {soloTurnos ? (
        <Bloque titulo={`Sus ${deTurnos.varios}`}>
          {c ? (
            accesos.turnos !== 'no' ? <TurnosDelCliente contactoId={c.id} compacto soloLectura={soloLectura || accesos.turnos === 'ver'} recargar={conv.ultimo_mensaje_at} /> : null
          ) : (
            <p className="text-2sm text-ink-soft">Guardala como contacto para darle un {deTurnos.uno}.</p>
          )}
        </Bloque>
      ) : !conEmbudo ? null : (
      <Bloque
        titulo="Oportunidad"
        accion={
          abierta ? (
            <Link
              to={`/crm/embudo?oportunidad=${abierta.id}`}
              className="text-2xs font-medium text-ink underline decoration-line-strong underline-offset-2 hover:decoration-ink"
            >
              Ver en el embudo
            </Link>
          ) : undefined
        }
      >
        {abierta ? (
          <div className="flex flex-col gap-2.5">
            <p className="text-sm font-medium">{abierta.title}</p>
            <div className="flex flex-wrap items-center gap-1.5">
              <EtapaChip etapa={abierta.stage} etapas={etapas} />
              <SemaforoChip valor={abierta.semaforo} />
              {abierta.monto != null && (
                <span className="text-2sm font-medium tabular-nums">
                  {monto(abierta.monto, abierta.moneda)}
                </span>
              )}
            </div>
            {!soloLectura && (
              <label className="flex items-center gap-2 text-2sm">
                <span className="text-ink-soft">Etapa</span>
                <select
                  value={abierta.stage}
                  onChange={async (e) => {
                    try {
                      await leadsApi.updateStage(abierta.id, e.target.value);
                      toast.success(
                        `Pasó a ${etapaPorId(e.target.value, etapas).nombre}`,
                      );
                      onCambio();
                    } catch (err) {
                      toast.error((err as Error).message);
                    }
                  }}
                  className="h-9 flex-1 rounded-md border border-line bg-sheet px-2 text-2sm lg:h-8"
                >
                  {etapas.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.nombre}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <div className="flex flex-col gap-1">
              <span className="text-2xs font-medium text-ink-soft">
                Próximo paso
              </span>
              {soloLectura ? (
                <p className="text-2sm">
                  {abierta.proxima_accion ?? 'Sin definir'}
                </p>
              ) : (
                <ProximoPaso
                  leadId={abierta.id}
                  accion={abierta.proxima_accion ?? null}
                  fecha={abierta.proxima_accion_at ?? null}
                  onGuardado={onCambio}
                />
              )}
            </div>
          </div>
        ) : nuevaOp ? (
          <form
            className="flex gap-2"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!tituloOp.trim()) return;
              try {
                await leadsApi.create({
                  title: tituloOp.trim(),
                  contact_id: c?.id ?? null,
                  company: c?.company ?? null,
                  stage: 'contactado',
                });
                toast.success('Oportunidad creada');
                setTituloOp('');
                setNuevaOp(false);
                onCambio();
              } catch (err) {
                toast.error((err as Error).message);
              }
            }}
          >
            <Input
              autoFocus
              value={tituloOp}
              onChange={(e) => setTituloOp(e.target.value)}
              placeholder="Qué busca. Ej: Web con catálogo"
            />
            <Button type="submit" size="md" disabled={!tituloOp.trim()}>
              Crear
            </Button>
          </form>
        ) : (
          <div className="flex flex-col items-start gap-2">
            <p className="text-2sm text-ink-soft">
              {cerradas.length
                ? 'Sus oportunidades anteriores están cerradas.'
                : 'Todavía no hay una oportunidad para esta persona.'}
            </p>
            {!soloLectura && c && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => setNuevaOp(true)}
              >
                <Target /> Crear oportunidad
              </Button>
            )}
          </div>
        )}
      </Bloque>
      )}

      {/* CV-164 (11/10): después de lo que importa ahora, lo que sugiere Pipo, las tareas pendientes, los datos y lo último que pasó */}
      {/* Lo que Pipo ya dejó anotado de esta persona (el resumen nuevo se pide arriba del campo para escribir, no se repite acá) */}
      {conPipo && memoria && (
        <Bloque titulo="Lo que sugiere Pipo">
          <SugerenciaDePipo m={memoria} />
        </Bloque>
      )}
      {ficha && pendientes.length > 0 && (
        <Bloque titulo={`Tareas (${pendientes.length})`}>
          <Tareas tareas={pendientes.slice(0, 4)} onCambio={recargarFicha} />
        </Bloque>
      )}
      {/* C4: los datos de la persona (CV-164: después de lo que importa ahora) */}
      <Bloque titulo="Datos">
        {/* Tanda 2: los datos en una caja gris con renglones */}
        <div className="flex flex-col divide-y divide-borde-suave rounded-xl bg-caja px-3.5 py-0.5">
          {conv.canal === 'whatsapp' || c?.phone ? (
            <Dato icon={Phone} etiqueta="WhatsApp" href={wa}>
              {telefono(c?.phone ?? conv.contacto_ref)}
            </Dato>
          ) : conv.canal === 'instagram' ? (
            <Dato icon={Instagram} etiqueta="Instagram">
              {conv.nombre_sugerido
                ? `@${conv.nombre_sugerido.replace(/^@/, '')}`
                : 'Mensaje directo'}
            </Dato>
          ) : null}
          {conv.canal === 'email' && !c?.email && (
            <Dato
              icon={Mail}
              etiqueta="Mail"
              href={`mailto:${conv.contacto_ref}`}
            >
              {conv.contacto_ref}
            </Dato>
          )}
          {c?.email && (
            <Dato icon={Mail} etiqueta="Mail" href={`mailto:${c.email}`}>
              {c.email}
            </Dato>
          )}
          {c?.rubro && (
            <Dato icon={Store} etiqueta="Rubro">
              {c.rubro}
            </Dato>
          )}
          {c?.ciudad && (
            <Dato icon={MapPin} etiqueta="Ciudad">
              {c.ciudad}
            </Dato>
          )}
          {c?.company && (
            <Dato icon={Building2} etiqueta="Negocio">
              {c.company}
            </Dato>
          )}
        </div>
        {c && !c.rubro && !c.ciudad && !c.email && (
          <Link
            to={`/crm/contactos/${c.id}?editar=1`}
            className="inline-flex items-center gap-1.5 text-2sm text-ink underline decoration-line-strong underline-offset-2 hover:decoration-ink"
          >
            <Plus className="size-3.5" /> Completar datos
          </Link>
        )}
      </Bloque>

      {ficha && (
        <Bloque
          titulo="Lo último"
          accion={
            c && !sinContacto(conv) ? (
              <Link to={`/crm/contactos/${c.id}`} className="text-2xs font-medium text-ink underline decoration-line-strong underline-offset-2 hover:decoration-ink">
                Ver todo
              </Link>
            ) : undefined
          }
        >
          <LineaDeTiempo ficha={ficha} eventos={eventos.filter((e) => e.tipo !== 'mensaje').slice(0, 5)} />
        </Bloque>
      )}

      {/* CV-86: el agente en esta charla se ve y se cambia en la línea de arriba de los mensajes (una sola vez, con texto corto) */}

      <ReunionForm
        open={reunion}
        onOpenChange={setReunion}
        contactId={c?.id ?? null}
        leadId={abierta?.id ?? null}
        nombre={nombre}
        email={c?.email ?? null}
        origen="charla"
        onCreada={() => onCambio()}
      />
    </div>
  );
}
