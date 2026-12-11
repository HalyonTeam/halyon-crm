/**
 * Clases fijas en el CRM (CL1, Bloque 17 bis) y operar una clase entera (AU-50):
 *  - AlumnosFijos: los pedidos para confirmar, quién viene fijo y los lugares
 *    fijos de cada día y hora (Clases → "Alumnos fijos").
 *  - AnotarFijo: anotar fijo a alguien o cambiarle los días (con el plan).
 *    Los horarios sin lugar no se pueden elegir.
 *  - SesionDialog: mover o cancelar una clase puntual entera, avisando a los
 *    anotados por WhatsApp (24 h texto; si no, la plantilla; si no, se
 *    explica a quién no le llegó).
 *  - FijosDelCliente: lo fijo en la ficha del alumno.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { preguntar } from '@/lib/preguntar';
import { CalendarClock, Check, Copy, Loader2, MoreHorizontal, Plus, Repeat, UserMinus, X } from '@/components/iconos';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import {
  ApiError,
  contactsApi,
  fijasApi,
  turnosApi,
  type ApiContact,
  type ClaseDelDia,
  type ClaseDelFijo,
  type InscripcionFija,
  type LugarFijo,
  type PlanFijo,
  type ResultadoSesion,
} from '@/lib/crm-api';
import { DIAS, DIAS_CORTOS, ORDEN_SEMANA, precioDelPlan, sePuedeElegir, tocarHorario, vecesTexto, type Eleccion } from '@/lib/fijas';
import { cuando, linkWhatsapp, monto, plural } from '@/lib/formato';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Chip, Panel, Vacio } from '@/components/halyon/piezas';
import { ElegirFecha, ElegirHora } from '@/components/halyon/fecha';
import { CopiarLink } from '@/components/halyon/link-visible';
import { diaISO } from './util';

const ESTADO_FIJA: Record<InscripcionFija['estado'], { nombre: string; tono: 'verde' | 'ambar' | 'neutro' | 'rojo' }> = {
  pendiente: { nombre: 'Para confirmar', tono: 'ambar' },
  activa: { nombre: 'Confirmada', tono: 'verde' },
  baja: { nombre: 'De baja', tono: 'neutro' },
  rechazada: { nombre: 'Rechazada', tono: 'rojo' },
  cancelada: { nombre: 'Cancelada', tono: 'neutro' },
};

const fechaCorta = (dia: string) => new Intl.DateTimeFormat('es-AR', { day: 'numeric', month: 'long' }).format(new Date(`${dia}T12:00:00`));

/** Lo que dice la baja: hasta cuándo viene. */
const hastaTexto = (f: InscripcionFija) => (f.hasta ? `viene hasta el ${fechaCorta(f.hasta)}` : '');

// ─── Elegir los días y horarios ────────────────────────────────────────────

function ElegirHorarios({ lugares, elegidos, veces, onCambio, propios = [] }: { lugares: LugarFijo[]; elegidos: Eleccion[]; veces: number | null; onCambio: (e: Eleccion[]) => void; propios?: string[] }) {
  const porDia = useMemo(() => {
    const m = new Map<number, LugarFijo[]>();
    for (const h of lugares) m.set(h.dia, [...(m.get(h.dia) ?? []), h]);
    return ORDEN_SEMANA.filter((d) => m.has(d)).map((d) => ({ dia: d, horarios: (m.get(d) ?? []).sort((a, b) => a.hora.localeCompare(b.hora) || a.servicio.localeCompare(b.servicio)) }));
  }, [lugares]);
  const varias = new Set(lugares.map((h) => h.servicio_id)).size > 1;
  if (!lugares.length) return <p className="text-2sm text-ink-soft">Tus clases todavía no tienen días y horas fijas. Cargalas en ⚙️ Configurar.</p>;
  return (
    <div className="flex flex-col gap-2.5">
      {porDia.map(({ dia, horarios }) => (
        <div key={dia} className="flex flex-col gap-1">
          <span className="text-2xs font-medium text-ink-soft first-letter:uppercase">{DIAS[dia]}</span>
          <div className="flex flex-wrap gap-1.5">
            {horarios.map((h) => {
              const k = `${h.servicio_id}|${h.dia}|${h.hora}`;
              const elegido = elegidos.some((e) => `${e.clave}|${e.dia}|${e.hora}` === k);
              const puede = sePuedeElegir(h.lugares, elegido || propios.includes(k));
              return (
                <button
                  key={k}
                  type="button"
                  aria-pressed={elegido}
                  disabled={!puede}
                  onClick={() => onCambio(tocarHorario(elegidos, { clave: h.servicio_id, dia: h.dia, hora: h.hora }, veces))}
                  className={cn(
                    'flex min-w-[84px] flex-col items-center rounded-md border px-2.5 py-1 text-sm font-medium tabular-nums transition-colors',
                    elegido ? 'opcion-elegida' : puede ? 'border-line-strong hover:bg-paper-2' : 'border-transparent bg-paper-2 text-ink-faint',
                  )}
                  data-elegir-fijo={`${DIAS_CORTOS[h.dia]} ${h.hora}`}
                >
                  {h.hora}
                  <span className="text-2xs font-normal opacity-75">
                    {varias ? `${h.servicio} · ` : ''}
                    {h.lugares ? `${h.lugares} ${h.lugares === 1 ? 'lugar' : 'lugares'}` : 'completo'}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

// ─── Anotar fijo (o cambiarle los días) ─────────────────────────────────────

export function AnotarFijo({ open, onOpenChange, editar = null, contactoId = null, onListo }: { open: boolean; onOpenChange: (v: boolean) => void; editar?: InscripcionFija | null; contactoId?: string | null; onListo: (f: InscripcionFija) => void }) {
  const [lugares, setLugares] = useState<LugarFijo[] | null>(null);
  const [planes, setPlanes] = useState<PlanFijo[]>([]);
  const [contactos, setContactos] = useState<ApiContact[] | null>(null);
  const [contacto, setContacto] = useState<ApiContact | null>(null);
  const [nombre, setNombre] = useState('');
  const [telefono, setTelefono] = useState('');
  const [planId, setPlanId] = useState<string | null>(null);
  const [elegidos, setElegidos] = useState<Eleccion[]>([]);
  const [desde, setDesde] = useState(diaISO(new Date()));
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    if (!open) return;
    setLugares(null);
    setContacto(null);
    setNombre('');
    setTelefono('');
    setDesde(diaISO(new Date()));
    setPlanId(editar?.plan?.id ?? null);
    setElegidos(editar ? editar.horarios.map((h) => ({ clave: h.servicio_id, dia: h.dia, hora: h.hora })) : []);
    fijasApi
      .lugares(editar?.id ?? null)
      .then((r) => {
        setLugares(r.horarios);
        setPlanes(r.planes.filter((p) => p.activo !== false));
      })
      .catch((e) => {
        toast.error((e as Error).message);
        setLugares([]);
      });
    if (!editar)
      contactsApi
        .paraElegir()
        .then((l) => {
          setContactos(l);
          if (contactoId) setContacto(l.find((c) => c.id === contactoId) ?? null);
        })
        .catch(() => setContactos([]));
  }, [open, editar, contactoId]);

  const plan = planes.find((p) => p.id === planId) ?? null;
  const busqueda = nombre.trim().toLowerCase();
  const sugeridos = !contacto && busqueda.length > 1 ? (contactos ?? []).filter((c) => [c.name, c.phone?.replace(/\D/g, '')].some((x) => x?.toLowerCase().includes(busqueda.replace(/^\+/, '')))).slice(0, 5) : [];
  const listos = elegidos.length > 0 && (!plan || elegidos.length === plan.veces);
  const propios = editar ? editar.horarios.map((h) => `${h.servicio_id}|${h.dia}|${h.hora}`) : [];

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    if (!listos) return;
    if (!editar && !contacto && !nombre.trim()) return toast.error('Elegí el alumno o escribí su nombre.');
    setGuardando(true);
    try {
      const horarios = elegidos.map((x) => ({ servicio_id: x.clave, dia: x.dia, hora: x.hora }));
      const f = editar
        ? (await fijasApi.cambiar(editar.id, { horarios, plan_id: planId })).fija
        : await fijasApi.alta({ contacto_id: contacto?.id ?? null, ...(contacto ? {} : { nombre: nombre.trim(), ...(telefono.trim() ? { telefono: telefono.trim() } : {}) }), plan_id: planId, horarios, desde });
      toast.success(editar ? 'Días cambiados' : `Anotado fijo: ${f.nombre}, ${f.texto}`);
      onListo(f);
      onOpenChange(false);
    } catch (err) {
      toast.error((err as Error).message);
      if (err instanceof ApiError && err.code === 'sin_lugar') fijasApi.lugares(editar?.id ?? null).then((r) => setLugares(r.horarios)).catch(() => {});
    } finally {
      setGuardando(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] max-w-lg overflow-y-auto">
        <form onSubmit={guardar} className="flex flex-col gap-5" data-anotar-fijo>
          <DialogHeader>
            <DialogTitle className="text-lg">{editar ? `Cambiar los días de ${editar.nombre}` : 'Anotar fijo'}</DialogTitle>
            <DialogDescription className="text-2sm text-ink-soft">Queda anotado todas las semanas en esos días, sin reservar cada clase. Los horarios completos no se pueden elegir.</DialogDescription>
          </DialogHeader>

          {!editar && (
            <fieldset className="flex flex-col gap-1.5">
              <legend className="mb-1.5 text-2sm font-medium">Alumno</legend>
              {contacto ? (
                <div className="flex items-center justify-between gap-2 rounded-md border border-line px-3 py-2">
                  <span className="truncate text-sm font-medium">{contacto.name}</span>
                  <button type="button" onClick={() => setContacto(null)} className="text-2xs text-ink-soft hover:text-ink">
                    Cambiar
                  </button>
                </div>
              ) : (
                <>
                  <Input value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Nombre (o buscá uno que ya esté)" aria-label="Nombre del alumno" autoComplete="off" />
                  {sugeridos.length > 0 && (
                    <ul className="flex flex-col rounded-md border border-line-soft p-1">
                      {sugeridos.map((c) => (
                        <li key={c.id}>
                          <button type="button" onClick={() => setContacto(c)} className="flex w-full items-baseline justify-between gap-2 rounded-md px-2 py-1.5 text-left hover:bg-paper-2">
                            <span className="truncate text-sm">{c.name}</span>
                            {c.phone && <span className="shrink-0 text-2xs text-ink-soft tabular-nums">{c.phone}</span>}
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  <Input value={telefono} onChange={(e) => setTelefono(e.target.value)} placeholder="Teléfono (para avisarle por WhatsApp)" aria-label="Teléfono del alumno" inputMode="tel" />
                </>
              )}
            </fieldset>
          )}

          <fieldset className="flex flex-col gap-1.5">
            <legend className="mb-1.5 text-2sm font-medium">Plan</legend>
            <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Plan">
              {[null, ...planes].map((p) => (
                <button
                  key={p?.id ?? 'sin'}
                  type="button"
                  role="radio"
                  aria-checked={planId === (p?.id ?? null)}
                  onClick={() => {
                    setPlanId(p?.id ?? null);
                    if (p) setElegidos((x) => x.slice(0, p.veces));
                  }}
                  className={cn('inline-flex h-8 items-center rounded-full px-3 text-2sm font-medium lg:h-7', planId === (p?.id ?? null) ? 'pastilla-elegida' : 'bg-paper-2 text-ink-soft hover:text-ink')}
                >
                  {p ? p.nombre : 'Sin plan'}
                </button>
              ))}
            </div>
            {!planes.length && <p className="text-2xs text-ink-soft">Los planes (1, 2 o 3 veces por semana) se arman en ⚙️ Configurar.</p>}
          </fieldset>

          <fieldset className="flex flex-col gap-1.5">
            <legend className="mb-1.5 text-2sm font-medium">
              Días y horarios {plan ? <span className="font-normal text-ink-soft">· {elegidos.length} de {plan.veces}</span> : null}
            </legend>
            {lugares === null ? <Loader2 className="size-5 animate-spin text-ink-faint" /> : <ElegirHorarios lugares={lugares} elegidos={elegidos} veces={plan?.veces ?? null} onCambio={setElegidos} propios={propios} />}
          </fieldset>

          {!editar && (
            <label className="flex flex-col gap-1.5">
              <span className="text-2sm font-medium">Empieza</span>
              <ElegirFecha value={desde} desde={diaISO(new Date())} onChange={setDesde} aria-label="Desde cuándo viene" />
            </label>
          )}

          <div className="flex gap-2">
            <Button type="submit" disabled={guardando || !listos || (!editar && !contacto && !nombre.trim())} data-guardar-fijo>
              {guardando && <Loader2 className="animate-spin" />} {editar ? 'Guardar los días' : 'Anotar fijo'}
            </Button>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ─── Una inscripción (fila) ────────────────────────────────────────────────

function Inscripcion({ f, soloLectura, destacada, onCambio, onEditar }: { f: InscripcionFija; soloLectura: boolean; destacada?: boolean; onCambio: () => void; onEditar: (f: InscripcionFija) => void }) {
  const [trabajando, setTrabajando] = useState(false);
  const [rechazando, setRechazando] = useState(false);
  const [motivo, setMotivo] = useState('');
  const est = ESTADO_FIJA[f.estado];
  const precio = f.plan ? precioDelPlan(f.plan, monto) : null;

  async function hacer(fn: () => Promise<unknown>, texto: string) {
    setTrabajando(true);
    try {
      const r = (await fn()) as { aviso?: { enviado: string | false; explicacion: string | null } } | undefined;
      toast.success(texto);
      if (r?.aviso?.enviado) toast.success('Se lo avisamos por WhatsApp, en su charla.');
      else if (r?.aviso && !r.aviso.enviado) toast.warning(`No le pudimos avisar por WhatsApp: ${r.aviso.explicacion ?? 'no salió'}. Avisale vos.`, { duration: 9000 });
      onCambio();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setTrabajando(false);
    }
  }

  const avisoManual = linkWhatsapp(f.telefono, `Hola ${f.nombre.split(' ')[0]}! Te escribo por tus clases fijas (${f.texto}).`);

  return (
    <li className={cn('flex flex-col gap-2 px-4 py-3', destacada && 'bg-ambar-bg/40')} data-fija={f.nombre}>
      <div className="flex flex-wrap items-start gap-x-3 gap-y-1.5">
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2 text-base font-medium">
            {f.contacto ? (
              <Link to={`/crm/contactos/${f.contacto.id}`} className="hover:underline">
                {f.nombre}
              </Link>
            ) : (
              f.nombre
            )}
            <Chip tono={est.tono}>{est.nombre}</Chip>
            {f.origen === 'web' && <Chip tono="azul">Por tu página</Chip>}
          </p>
          <p className="text-2sm text-ink-soft first-letter:uppercase">{f.texto}</p>
          <p className="text-2xs text-ink-soft">
            {f.plan ? `${f.plan.nombre}${precio ? ` · ${precio}` : ''}` : 'Sin plan'}
            {f.estado === 'baja' ? ` · ${hastaTexto(f)}` : ''}
          </p>
          {f.aviso_fallo && (
            <p className="mt-1 text-2xs text-rojo" data-aviso-fallo>
              No le pudimos avisar por WhatsApp: {f.aviso_fallo}
            </p>
          )}
        </div>
        {!soloLectura && f.estado === 'pendiente' && !rechazando && (
          <div className="flex shrink-0 gap-1.5">
            <Button size="sm" disabled={trabajando} onClick={() => hacer(() => fijasApi.cambiar(f.id, { estado: 'activa' }), `Confirmado: ${f.nombre} viene todas las semanas`)} data-confirmar-fija>
              <Check /> Confirmar
            </Button>
            <Button size="sm" variant="ghost" disabled={trabajando} onClick={() => setRechazando(true)}>
              <X /> Rechazar
            </Button>
          </div>
        )}
        {!soloLectura && ['activa', 'pendiente'].includes(f.estado) && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="icon" variant="ghost" aria-label={`Más opciones de ${f.nombre}`}>
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => onEditar(f)}>
                <CalendarClock /> Cambiar los días
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => navigator.clipboard.writeText(f.link).then(() => toast.success('Link copiado: mandáselo para que avise si falta o se dé de baja'))}>
                <Copy /> Copiar su link
              </DropdownMenuItem>
              {avisoManual && (
                <DropdownMenuItem asChild>
                  <a href={avisoManual} target="_blank" rel="noopener noreferrer">
                    <Repeat /> Escribirle por WhatsApp
                  </a>
                </DropdownMenuItem>
              )}
              <DropdownMenuItem
                className="text-rojo"
                onSelect={async () =>
                  await preguntar(f.estado === 'pendiente' ? `¿Cancelar el pedido de ${f.nombre}?` : `¿Dar de baja a ${f.nombre}? Sigue viniendo esta semana y desde la que viene sus lugares quedan libres.`) &&
                  hacer(() => fijasApi.baja(f.id), f.estado === 'pendiente' ? 'Pedido cancelado' : 'Dada de baja: desde la semana que viene sus lugares quedan libres')
                }
                data-baja-fija
              >
                <UserMinus /> Dar de baja
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
      {rechazando && (
        <form
          className="flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            hacer(() => fijasApi.cambiar(f.id, { estado: 'rechazada', motivo: motivo.trim() || null }), 'Pedido rechazado: sus lugares quedaron libres').then(() => setRechazando(false));
          }}
        >
          <Input autoFocus value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Por qué (opcional, se lo contamos)" className="min-w-0 flex-1" aria-label="Motivo" />
          <Button type="submit" size="sm" variant="destructive" disabled={trabajando}>
            Rechazar
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setRechazando(false)}>
            Volver
          </Button>
        </form>
      )}
    </li>
  );
}

// ─── Alumnos fijos (Clases → "Alumnos fijos") ──────────────────────────────

export function AlumnosFijos({ soloLectura, gestion, abierta = null }: { soloLectura: boolean; gestion: boolean; abierta?: string | null }) {
  const [fijas, setFijas] = useState<InscripcionFija[] | null>(null);
  const [lugares, setLugares] = useState<LugarFijo[]>([]);
  const [planes, setPlanes] = useState<PlanFijo[]>([]);
  const [anotar, setAnotar] = useState(false);
  const [editar, setEditar] = useState<InscripcionFija | null>(null);

  const cargar = useCallback(async () => {
    try {
      const [l, g] = await Promise.all([fijasApi.listar({ ver: 'vigentes' }), fijasApi.lugares()]);
      setFijas(l.fijas);
      setPlanes(l.planes);
      setLugares(g.horarios);
    } catch (e) {
      toast.error((e as Error).message);
      setFijas((x) => x ?? []);
    }
  }, []);
  useEffect(() => {
    cargar();
  }, [cargar]);

  const pendientes = (fijas ?? []).filter((f) => f.estado === 'pendiente');
  const activas = (fijas ?? []).filter((f) => f.estado === 'activa');
  const bajas = (fijas ?? []).filter((f) => f.estado === 'baja');
  const conFijos = lugares.filter((h) => h.fijos > 0);

  if (fijas === null) return <div className="h-[40vh] w-full animate-pulse rounded-xl bg-paper-2" />;

  return (
    <div className="flex flex-col gap-4" data-alumnos-fijos>
      <div className="flex flex-wrap items-center gap-2">
        <p className="me-auto text-2sm text-ink-soft">
          {activas.length ? `${plural(activas.length, 'alumno viene', 'alumnos vienen')} fijos todas las semanas.` : 'Todavía nadie viene fijo.'} Sus lugares quedan tomados en cada clase de sus días.
        </p>
        {!soloLectura && (
          <Button onClick={() => setAnotar(true)} data-nuevo-fijo>
            <Plus /> Anotar fijo
          </Button>
        )}
      </div>
      {!planes.length && gestion && (
        <p className="rounded-lg bg-paper-2 px-3 py-2 text-2sm text-ink-soft">
          Armá tus planes (1, 2 o 3 veces por semana, con precio) en{' '}
          <Link to="/crm/turnos/configurar?pestana=servicios" className="font-medium text-ink underline underline-offset-4">
            ⚙️ Configurar
          </Link>
          : así tus alumnos se anotan fijos solos desde tu página.
        </p>
      )}

      {pendientes.length > 0 && (
        <Panel>
          <h2 className="border-b border-line-soft px-4 py-2.5 text-base font-semibold">
            Para confirmar <span className="ms-1 text-ink-soft tabular-nums">{pendientes.length}</span>
          </h2>
          <ul className="flex flex-col divide-y divide-line-soft">
            {pendientes.map((f) => (
              <Inscripcion key={f.id} f={f} soloLectura={soloLectura} destacada={f.id === abierta} onCambio={cargar} onEditar={setEditar} />
            ))}
          </ul>
        </Panel>
      )}

      {activas.length > 0 ? (
        <Panel>
          <h2 className="border-b border-line-soft px-4 py-2.5 text-base font-semibold">
            Vienen fijos <span className="ms-1 text-ink-soft tabular-nums">{activas.length}</span>
          </h2>
          <ul className="flex flex-col divide-y divide-line-soft">
            {activas.map((f) => (
              <Inscripcion key={f.id} f={f} soloLectura={soloLectura} destacada={f.id === abierta} onCambio={cargar} onEditar={setEditar} />
            ))}
          </ul>
        </Panel>
      ) : (
        !pendientes.length && <Vacio compacto icon={Repeat} titulo="Nadie viene fijo todavía" texto="Anotá a quien viene siempre los mismos días, o compartí tu página: ahí eligen su plan y sus días." />
      )}

      {conFijos.length > 0 && (
        <Panel className="p-4 sm:p-5">
          <h2 className="text-base font-semibold">Lugares fijos por horario</h2>
          <ul className="mt-2 grid gap-1.5 sm:grid-cols-2">
            {conFijos
              .sort((a, b) => ORDEN_SEMANA.indexOf(a.dia) - ORDEN_SEMANA.indexOf(b.dia) || a.hora.localeCompare(b.hora))
              .map((h) => (
                <li key={`${h.servicio_id}-${h.dia}-${h.hora}`} className="flex items-center justify-between gap-2 rounded-md bg-paper-2 px-3 py-1.5 text-2sm" data-lugar-fijo>
                  <span className="truncate">
                    <span className="font-medium">
                      {DIAS_CORTOS[h.dia]} {h.hora}
                    </span>{' '}
                    · {h.servicio}
                  </span>
                  <span className={cn('shrink-0 tabular-nums', h.lugares ? 'text-ink-soft' : 'font-medium text-ambar')}>
                    {plural(h.fijos, 'fijo', 'fijos')} · {h.lugares ? `quedan ${h.lugares}` : 'completo'}
                  </span>
                </li>
              ))}
          </ul>
        </Panel>
      )}

      {bajas.length > 0 && (
        <Panel>
          <h2 className="border-b border-line-soft px-4 py-2.5 text-base font-semibold text-ink-soft">De baja (vienen hasta el domingo)</h2>
          <ul className="flex flex-col divide-y divide-line-soft">
            {bajas.map((f) => (
              <Inscripcion key={f.id} f={f} soloLectura onCambio={cargar} onEditar={setEditar} />
            ))}
          </ul>
        </Panel>
      )}

      <AnotarFijo open={anotar || !!editar} editar={editar} onOpenChange={(v) => !v && (setAnotar(false), setEditar(null))} onListo={() => cargar()} />
    </div>
  );
}

// ─── AU-50 · Mover o cancelar una clase entera ─────────────────────────────

export function SesionDialog({ clase, accion, onCerrar, onListo }: { clase: ClaseDelDia; accion: 'cancelar' | 'mover'; onCerrar: () => void; onListo: () => void }) {
  const [motivo, setMotivo] = useState('');
  const [dia, setDia] = useState(diaISO(new Date(clase.inicio)));
  const [horaNueva, setHoraNueva] = useState(clase.hora);
  const [avisar, setAvisar] = useState(true);
  const [trabajando, setTrabajando] = useState(false);
  const [forzar, setForzar] = useState<string | null>(null);
  const [resultado, setResultado] = useState<ResultadoSesion | null>(null);
  const van = clase.turnos.length + (clase.fijos?.length ?? 0);

  async function hacer(e?: React.FormEvent, conForzar = false) {
    e?.preventDefault();
    setTrabajando(true);
    try {
      // 14/10: en la hora del navegador (la del negocio), no Argentina fija
      const nuevo = accion === 'mover' ? new Date(`${dia}T${horaNueva}:00`).toISOString() : undefined;
      const r = await turnosApi.sesion({ servicio_id: clase.servicio_id, inicio: clase.inicio, accion, nuevo_inicio: nuevo, motivo: motivo.trim() || null, avisar, forzar: conForzar });
      setResultado(r);
      onListo();
    } catch (err) {
      if (err instanceof ApiError && err.code === 'cerrado') setForzar(err.message);
      else toast.error((err as Error).message);
    } finally {
      setTrabajando(false);
    }
  }

  return (
    <Dialog open onOpenChange={(v) => !v && onCerrar()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="text-lg">{accion === 'cancelar' ? `Cancelar ${clase.nombre} de las ${clase.hora}` : `Cambiar el horario de ${clase.nombre}`}</DialogTitle>
          <DialogDescription className="text-2sm text-ink-soft first-letter:uppercase">
            {cuando(clase.inicio)} · {van ? `${plural(van, 'persona anotada', 'personas anotadas')} (con los fijos)` : 'sin anotados'}. Solo esta clase: las otras semanas siguen igual.
          </DialogDescription>
        </DialogHeader>
        {resultado ? (
          <div className="flex flex-col gap-3" data-resultado-sesion>
            <p className="text-base">
              {accion === 'cancelar' ? 'Clase cancelada.' : 'Clase movida.'} {resultado.anotados ? `${plural(resultado.anotados, 'anotado', 'anotados')}.` : ''}
            </p>
            {avisar && resultado.anotados > 0 && (
              <p className="text-2sm text-ink-soft">
                {resultado.avisados ? `Les avisamos por WhatsApp a ${resultado.avisados}.` : 'No le pudimos avisar a nadie por WhatsApp.'}
              </p>
            )}
            {resultado.sin_aviso.length > 0 && (
              <div className="flex flex-col gap-1 rounded-lg bg-ambar-bg px-3 py-2" data-sin-aviso>
                <p className="text-2sm font-medium">Avisales vos a:</p>
                <ul className="flex flex-col gap-0.5 text-2sm">
                  {resultado.sin_aviso.map((x, i) => (
                    <li key={i}>
                      <span className="font-medium">{x.nombre}</span>: <span className="text-ink-soft">{x.explicacion ?? 'no salió'}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <Button onClick={onCerrar}>Listo</Button>
          </div>
        ) : (
          <form className="flex flex-col gap-4" onSubmit={hacer}>
            {accion === 'mover' && (
              <div className="grid grid-cols-2 gap-2">
                <ElegirFecha value={dia} desde={diaISO(new Date())} onChange={setDia} aria-label="Nuevo día" />
                <ElegirHora value={horaNueva} onChange={setHoraNueva} paso={15} desde="06:00" hasta="23:00" aria-label="Nueva hora" />
              </div>
            )}
            <Input value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder={accion === 'cancelar' ? 'Por qué se cancela (va en el aviso)' : 'Por qué se cambia (opcional)'} aria-label="Motivo" />
            <label className="flex items-center justify-between gap-3 text-2sm">
              <span>
                Avisarles por WhatsApp
                <span className="block text-2xs text-ink-soft">A quien escribió en las últimas 24 h le llega un mensaje; al resto, con la plantilla aprobada. Si no se puede, te decimos a quién avisarle.</span>
              </span>
              <Switch checked={avisar} onCheckedChange={setAvisar} aria-label="Avisarles por WhatsApp" />
            </label>
            {forzar && (
              <p className="rounded-lg bg-ambar-bg px-3 py-2 text-2sm">
                {forzar}{' '}
                <button type="button" className="font-medium underline underline-offset-4" onClick={() => hacer(undefined, true)}>
                  Sí, la doy igual
                </button>
              </p>
            )}
            <div className="flex gap-2">
              <Button type="submit" variant={accion === 'cancelar' ? 'destructive' : 'primary'} disabled={trabajando} data-confirmar-sesion>
                {trabajando && <Loader2 className="animate-spin" />} {accion === 'cancelar' ? 'Cancelar la clase' : 'Mover la clase'}
              </Button>
              <Button type="button" variant="ghost" onClick={onCerrar}>
                Volver
              </Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

// ─── En la ficha del alumno ────────────────────────────────────────────────

const ESTADO_CLASE: Record<ClaseDelFijo['estado'], string> = {
  va: 'va',
  falta: 'avisó que falta',
  vino: 'vino',
  no_vino: 'no vino',
  cerrado: 'no hay clase',
  cancelada: 'se canceló la clase',
  movida: 'se movió la clase',
};

export function FijosDelCliente({ contactoId, soloLectura }: { contactoId: string; soloLectura: boolean }) {
  const [fijas, setFijas] = useState<InscripcionFija[] | null>(null);
  const [proximas, setProximas] = useState<Record<string, ClaseDelFijo[]>>({});
  const [anotar, setAnotar] = useState(false);
  const [editar, setEditar] = useState<InscripcionFija | null>(null);

  const cargar = useCallback(() => {
    fijasApi
      .listar({ ver: 'vigentes', contacto: contactoId })
      .then(async (r) => {
        setFijas(r.fijas);
        const p: Record<string, ClaseDelFijo[]> = {};
        for (const f of r.fijas) p[f.id] = (await fijasApi.proximas(f.id).catch(() => [])).slice(0, 4);
        setProximas(p);
      })
      .catch(() => setFijas([]));
  }, [contactoId]);
  useEffect(cargar, [cargar]);

  if (fijas === null) return null;
  return (
    <section className="flex flex-col gap-3" data-fijos-del-cliente>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-semibold">Clases fijas</h2>
        {!soloLectura && !fijas.some((f) => ['pendiente', 'activa'].includes(f.estado)) && (
          <Button variant="ghost" size="sm" onClick={() => setAnotar(true)} data-anotar-fijo-ficha>
            <Plus /> Anotar fijo
          </Button>
        )}
      </div>
      {!fijas.length ? (
        <p className="text-2sm text-ink-soft">No viene fijo. Si viene siempre los mismos días, anotalo fijo y su lugar queda guardado todas las semanas.</p>
      ) : (
        fijas.map((f) => (
          <div key={f.id} className="flex flex-col gap-1.5" data-fija-ficha={f.estado}>
            <p className="flex flex-wrap items-center gap-2 text-sm">
              <Repeat className="size-4 text-ink-faint" />
              <span className="font-medium first-letter:uppercase">Viene {f.texto}</span>
              <Chip tono={ESTADO_FIJA[f.estado].tono}>{ESTADO_FIJA[f.estado].nombre}</Chip>
            </p>
            <p className="text-2xs text-ink-soft">
              {f.plan ? `${f.plan.nombre} (${vecesTexto(f.plan.veces)})` : 'Sin plan'}
              {f.estado === 'baja' ? ` · ${hastaTexto(f)}` : ''}
            </p>
            {(proximas[f.id] ?? []).length > 0 && (
              <ul className="flex flex-col gap-0.5 text-2xs text-ink-soft">
                {(proximas[f.id] ?? []).map((c) => (
                  <li key={c.inicio} className={cn(c.estado === 'falta' && 'text-ambar', c.estado === 'cancelada' && 'text-rojo')}>
                    <span className="first-letter:uppercase">{cuando(c.inicio)}</span> · {c.servicio}: {ESTADO_CLASE[c.estado]}
                  </li>
                ))}
              </ul>
            )}
            <div className="flex flex-wrap gap-1.5">
              {!soloLectura && ['pendiente', 'activa'].includes(f.estado) && (
                <Button size="sm" variant="outline" onClick={() => setEditar(f)}>
                  <CalendarClock /> Cambiar los días
                </Button>
              )}
              {['pendiente', 'activa', 'baja'].includes(f.estado) && <CopiarLink link={f.link} aviso="Link copiado: con él avisa si falta o se da de baja" />}
            </div>
          </div>
        ))
      )}
      <AnotarFijo open={anotar || !!editar} editar={editar} contactoId={contactoId} onOpenChange={(v) => !v && (setAnotar(false), setEditar(null))} onListo={() => cargar()} />
    </section>
  );
}

