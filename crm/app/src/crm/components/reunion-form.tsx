import { useEffect, useState } from 'react';
import { ElegirFecha, ElegirHora } from '@/components/halyon/fecha';
import { Video } from '@/components/iconos';
import { toast } from 'sonner';
import { esInmobiliaria, mayuscula, useTextos } from '@/crm/lib/rubro';
import { useWorkspace } from '@/crm/hooks/use-workspace';
import { etapasProyectoDe } from '@/crm/lib/proyectos';
import { Eleccion } from '@/components/halyon/eleccion';
import {
  contactsApi,
  projectsApi,
  reunionesApi,
  teamApi,
  type ApiContact,
  type ApiReunion,
  type MiembroCorto,
} from '@/lib/crm-api';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';

function hoyMas(dias: number) {
  const d = new Date();
  d.setDate(d.getDate() + dias);
  return d.toISOString().slice(0, 10);
}

/** Próxima media hora redonda, como mínimo en una hora. */
function horaSugerida() {
  const d = new Date(Date.now() + 60 * 60 * 1000);
  d.setMinutes(d.getMinutes() < 30 ? 30 : 60, 0, 0);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

const DURACIONES = [15, 30, 45, 60, 90];

/** Una propiedad para elegir en la visita (I4). */
export interface PropiedadParaVisita {
  id: string;
  nombre: string;
}

/**
 * I4: el título de la visita dice qué propiedad es ("Visita a Depto San
 * Martín 845 con Juan"), como la agenda el agente.
 */
export function tituloDeCita(cita: string, nombre?: string | null, propiedad?: string | null) {
  return `${cita}${propiedad ? ` a ${propiedad}` : ''}${nombre ? ` con ${nombre}` : ''}`;
}

/**
 * Las propiedades para elegir: primero las que le pueden servir (en ese
 * orden), después el resto de la cartera que no está cerrada ni pausada.
 */
export function opcionesDePropiedad(sugeridas: PropiedadParaVisita[], cartera: PropiedadParaVisita[]) {
  const vistas = new Set(sugeridas.map((p) => p.id));
  return [...sugeridas, ...cartera.filter((p) => !vistas.has(p.id))];
}

/**
 * Agendar una reunión con un contacto (u oportunidad). Si la empresa conectó
 * Google Calendar, se crea allá con link de Meet y se invita al contacto por mail.
 */
export function ReunionForm({
  open,
  onOpenChange,
  contactId,
  leadId,
  nombre,
  email,
  origen = 'manual',
  onCreada,
  inicio: inicioSugerido,
  elegirContacto = false,
  propiedadesSugeridas = [],
  responsableSugerido = null,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  contactId?: string | null;
  leadId?: string | null;
  nombre?: string | null;
  email?: string | null;
  origen?: 'manual' | 'charla' | 'oportunidad';
  onCreada?: (r: ApiReunion) => void;
  /** Día y hora que se proponen (al tocar un hueco de la agenda). */
  inicio?: Date | null;
  /** Desde la agenda: se elige con quién es la reunión. */
  elegirContacto?: boolean;
  /** I4: las propiedades que le pueden servir (van primero para elegir a cuál es la visita). */
  propiedadesSugeridas?: PropiedadParaVisita[];
  /** I3: quién va, si ya se sabe (quien tiene la consulta). Si no, quien la agenda. */
  responsableSugerido?: string | null;
}) {
  const t = useTextos();
  const { workspace, me } = useWorkspace();
  const inmo = esInmobiliaria(workspace);
  const [equipo, setEquipo] = useState<MiembroCorto[]>([]);
  const Cita = mayuscula(t.reunion);
  const [cartera, setCartera] = useState<PropiedadParaVisita[] | null>(null);
  const [propiedadId, setPropiedadId] = useState<string | null>(null);
  const [responsableId, setResponsableId] = useState<string | null>(null);
  // El título se arma solo (con la propiedad) hasta que la persona lo cambia
  const [tituloTocado, setTituloTocado] = useState(false);
  // Las visitas (inmobiliaria) son en persona: sin Meet de entrada
  const enPersona = t.reunion !== 'reunión';
  const [contacto, setContacto] = useState<{
    id: string;
    name: string;
    email: string | null;
  } | null>(null);
  const [contactos, setContactos] = useState<ApiContact[] | null>(null);
  const [buscar, setBuscar] = useState('');
  const [titulo, setTitulo] = useState('');
  const [dia, setDia] = useState(hoyMas(1));
  const [horaIni, setHoraIni] = useState('10:00');
  const [duracion, setDuracion] = useState(30);
  const [conMeet, setConMeet] = useState(true);
  const [invitados, setInvitados] = useState('');
  const [descripcion, setDescripcion] = useState('');
  const [guardando, setGuardando] = useState(false);

  // I4: la cartera de la inmobiliaria (sin las cerradas ni pausadas), una vez por apertura
  useEffect(() => {
    if (!open || !inmo) return;
    const terminadas = new Set(etapasProyectoDe(workspace).filter((e) => e.tipo === 'terminada').map((e) => e.id));
    projectsApi
      .list()
      .then((ps) => setCartera(ps.filter((p) => !terminadas.has(p.stage)).map((p) => ({ id: p.id, nombre: p.name }))))
      .catch(() => setCartera([]));
  }, [open, inmo, workspace]);
  // Quién va: el equipo (una vez por apertura)
  useEffect(() => {
    if (!open) return;
    teamApi
      .corto()
      .then(setEquipo)
      .catch(() => setEquipo([]));
  }, [open]);
  const propiedades = opcionesDePropiedad(propiedadesSugeridas, cartera ?? []);
  const propiedadElegida = propiedades.find((p) => p.id === propiedadId) ?? null;

  useEffect(() => {
    if (!open) return;
    setTitulo(tituloDeCita(Cita, nombre));
    setTituloTocado(false);
    // Si hay una sola que le sirve, ya viene elegida
    setPropiedadId(propiedadesSugeridas.length === 1 ? propiedadesSugeridas[0]!.id : null);
    setResponsableId(responsableSugerido ?? me?.id ?? null);
    const p2 = (n: number) => String(n).padStart(2, '0');
    if (inicioSugerido) {
      setDia(
        `${inicioSugerido.getFullYear()}-${p2(inicioSugerido.getMonth() + 1)}-${p2(inicioSugerido.getDate())}`,
      );
      setHoraIni(
        `${p2(inicioSugerido.getHours())}:${p2(inicioSugerido.getMinutes())}`,
      );
    } else {
      setDia(hoyMas(1));
      setHoraIni(horaSugerida());
    }
    setContacto(null);
    setBuscar('');
    if (elegirContacto && !contactId)
      contactsApi
        .paraElegir()
        .then(setContactos)
        .catch(() => setContactos([]));
    setDuracion(30);
    setConMeet(!enPersona);
    setInvitados(email ?? '');
    setDescripcion('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, nombre, email]);

  // El título acompaña a la propiedad elegida (si no lo escribió a mano)
  useEffect(() => {
    if (!open || tituloTocado) return;
    setTitulo(tituloDeCita(Cita, contacto?.name ?? nombre, propiedadElegida?.nombre));
  }, [open, tituloTocado, Cita, contacto?.name, nombre, propiedadElegida?.nombre]);

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    const inicio = new Date(`${dia}T${horaIni}:00`);
    if (Number.isNaN(inicio.getTime())) {
      toast.error('Revisá el día y la hora.');
      return;
    }
    const fin = new Date(inicio.getTime() + duracion * 60_000);
    const mails = invitados
      .split(/[\s,;]+/)
      .map((m) => m.trim())
      .filter(Boolean);
    const malo = mails.find((m) => !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(m));
    if (malo) {
      toast.error(`"${malo}" no parece un mail válido.`);
      return;
    }
    setGuardando(true);
    try {
      const r = await reunionesApi.create({
        titulo: titulo.trim() || Cita,
        inicio: inicio.toISOString(),
        fin: fin.toISOString(),
        descripcion: descripcion.trim() || null,
        contact_id: contactId ?? contacto?.id ?? null,
        lead_id: leadId ?? null,
        project_id: propiedadId,
        responsable_id: responsableId,
        invitados: mails,
        con_meet: conMeet,
        origen,
      });
      const aviso =
        r.google === 'google'
          ? `${Cita} agendada en Google Calendar. Le llega la invitación por mail.`
          : r.google === 'simulado'
            ? `${Cita} agendada (Google simulado en esta compu).`
            : enPersona
              ? `${Cita} agendada.`
              : `${Cita} agendada en el CRM. Conectá Google Calendar para que se cree allá con Meet.`;
      toast.success(aviso);
      onCreada?.(r.reunion);
      onOpenChange(false);
    } catch (err) {
      toast.error(`No se pudo agendar: ${(err as Error).message}`);
    } finally {
      setGuardando(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <form onSubmit={guardar} className="flex flex-col gap-5">
          <DialogHeader>
            <DialogTitle className="text-lg">Agendar {t.reunion}</DialogTitle>
            <DialogDescription className="text-2sm text-ink-soft">
              {enPersona
                ? 'Queda en la agenda y en la ficha. Si tiene mail, le llega la invitación.'
                : 'Se invita por mail y queda en la agenda y en la ficha.'}
            </DialogDescription>
          </DialogHeader>

          {elegirContacto && !contactId && (
            <div className="flex flex-col gap-1.5">
              <span className="text-2sm font-medium">Con quién</span>
              {contacto ? (
                <div className="flex h-9 items-center justify-between gap-2 rounded-md border border-line-strong bg-sheet px-3 text-sm lg:h-8">
                  <span className="truncate font-medium">{contacto.name}</span>
                  <button
                    type="button"
                    onClick={() => setContacto(null)}
                    className="text-2xs text-ink-soft hover:text-ink"
                  >
                    Cambiar
                  </button>
                </div>
              ) : (
                <>
                  <Input
                    value={buscar}
                    onChange={(e) => setBuscar(e.target.value)}
                    placeholder="Buscar un contacto (opcional)"
                    aria-label="Buscar contacto"
                  />
                  {buscar.trim().length > 1 && (
                    <ul className="flex max-h-40 flex-col overflow-y-auto rounded-md border border-line-soft p-1">
                      {(contactos ?? [])
                        .filter((c) =>
                          [c.name, c.company, c.phone].some((x) =>
                            x
                              ?.toLowerCase()
                              .includes(buscar.trim().toLowerCase()),
                          ),
                        )
                        .slice(0, 6)
                        .map((c) => (
                          <li key={c.id}>
                            <button
                              type="button"
                              onClick={() => {
                                setContacto({
                                  id: c.id,
                                  name: c.name,
                                  email: c.email,
                                });
                                if (!tituloTocado) setTitulo(tituloDeCita(Cita, c.name, propiedadElegida?.nombre));
                                if (c.email && !invitados)
                                  setInvitados(c.email);
                              }}
                              className="flex w-full flex-col rounded-md px-2 py-1.5 text-left hover:bg-paper-2"
                            >
                              <span className="text-sm">{c.name}</span>
                              {c.company && (
                                <span className="text-2xs text-ink-soft">
                                  {c.company}
                                </span>
                              )}
                            </button>
                          </li>
                        ))}
                    </ul>
                  )}
                </>
              )}
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="r-titulo" className="text-2sm">
              Título
            </Label>
            <Input
              id="r-titulo"
              value={titulo}
              onChange={(e) => {
                setTitulo(e.target.value);
                setTituloTocado(true);
              }}
            />
          </div>

          {/* I4: a qué propiedad es la visita (queda en la agenda, en la consulta y en el recordatorio) */}
          {inmo && (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="r-propiedad" className="text-2sm">
                Propiedad
              </Label>
              <Eleccion
                id="r-propiedad"
                valor={propiedadId}
                onCambio={setPropiedadId}
                vacio={cartera === null && !propiedadesSugeridas.length ? 'Cargando…' : 'Sin elegir'}
                opciones={propiedades.map((p, i) => ({ valor: p.id, nombre: i < propiedadesSugeridas.length ? `${p.nombre} · le puede servir` : p.nombre }))}
              />
            </div>
          )}

          <div className="grid grid-cols-[1.3fr_1fr] gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="r-dia" className="text-2sm">
                Día
              </Label>
              <ElegirFecha id="r-dia" value={dia} desde={hoyMas(0)} onChange={setDia} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="r-hora" className="text-2sm">
                Hora
              </Label>
              <ElegirHora id="r-hora" paso={15} value={horaIni} onChange={setHoraIni} />
            </div>
          </div>

          {/* I3: quién va (le llega el recordatorio a esa persona) */}
          {equipo.length > 1 && (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="r-quien" className="text-2sm">
                Quién va
              </Label>
              <Eleccion
                id="r-quien"
                valor={responsableId}
                onCambio={setResponsableId}
                vacio="Sin elegir"
                opciones={equipo.map((m) => ({ valor: m.id, nombre: m.id === me?.id ? `${m.name ?? m.email} (vos)` : (m.name ?? m.email) }))}
              />
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            <span className="text-2sm font-medium">Duración</span>
            <div
              className="flex flex-wrap gap-2"
              role="radiogroup"
              aria-label="Duración"
            >
              {DURACIONES.map((m) => (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={duracion === m}
                  onClick={() => setDuracion(m)}
                  className={
                    'inline-flex h-8 items-center rounded-full px-3 text-2sm font-medium tabular-nums transition-colors lg:h-7 ' +
                    (duracion === m
                      ? 'pastilla-elegida'
                      : 'bg-paper-2 text-ink-soft hover:text-ink')
                  }
                >
                  {m < 60 ? `${m} min` : m === 60 ? '1 h' : '1 h 30'}
                </button>
              ))}
            </div>
          </div>

          <label className="flex items-center justify-between gap-3 rounded-md border border-line px-3 py-2.5">
            <span className="flex items-center gap-2.5 text-sm">
              <Video className="size-4 text-ink-soft" /> Con link de Google Meet
            </span>
            <Switch checked={conMeet} onCheckedChange={setConMeet} />
          </label>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="r-invitados" className="text-2sm">
              Invitar por mail
            </Label>
            <Input
              id="r-invitados"
              value={invitados}
              onChange={(e) => setInvitados(e.target.value)}
              placeholder="mail@cliente.com, otro@mail.com"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="r-desc" className="text-2sm">
              Para qué es (opcional)
            </Label>
            <Textarea
              id="r-desc"
              rows={2}
              value={descripcion}
              onChange={(e) => setDescripcion(e.target.value)}
              placeholder={inmo ? 'Ej: quiere ver si el patio le sirve para el perro' : 'Ver qué necesita para la web del local'}
            />
          </div>

          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              Cancelar
            </Button>
            <Button type="submit" disabled={guardando}>
              {guardando ? 'Agendando…' : 'Agendar'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
