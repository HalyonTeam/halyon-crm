import { useEffect, useState } from 'react';
import { preguntar } from '@/lib/preguntar';
import { ElegirFecha, ElegirHora } from '@/components/halyon/fecha';
import {
  CalendarClock,
  Check,
  House,
  Mail,
  UserCheck,
  Target,
  Trash2,
  UserRound,
  UserX,
  Video,
  X,
  XCircle,
} from '@/components/iconos';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { reunionesApi, type ApiReunion } from '@/lib/crm-api';
import { cuando, diaLargo, hora } from '@/lib/formato';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { Chip } from '@/components/halyon/piezas';

const ESTADO: Record<
  string,
  { nombre: string; tono: 'neutro' | 'verde' | 'rojo' | 'ambar' }
> = {
  agendada: { nombre: 'Agendada', tono: 'neutro' },
  hecha: { nombre: 'Hecha', tono: 'verde' },
  no_vino: { nombre: 'No vino', tono: 'ambar' },
  cancelada: { nombre: 'Cancelada', tono: 'rojo' },
};

const p2 = (n: number) => String(n).padStart(2, '0');

export function ReunionSheet({
  reunion,
  onCerrar,
  onCambio,
  soloLectura,
}: {
  reunion: ApiReunion | null;
  onCerrar: () => void;
  onCambio: () => void;
  soloLectura: boolean;
}) {
  const [mover, setMover] = useState(false);
  const [dia, setDia] = useState('');
  const [horaIni, setHoraIni] = useState('');
  const [trabajando, setTrabajando] = useState(false);

  useEffect(() => {
    if (!reunion) return;
    const d = new Date(reunion.inicio);
    setDia(`${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`);
    setHoraIni(`${p2(d.getHours())}:${p2(d.getMinutes())}`);
    setMover(false);
  }, [reunion]);

  if (!reunion) return null;
  const r = reunion;
  const inicio = new Date(r.inicio);
  const fin = new Date(r.fin);
  const pasada = fin.getTime() < Date.now();
  const enCurso = inicio.getTime() <= Date.now() && !pasada;
  const est = ESTADO[r.estado] ?? ESTADO.agendada!;

  async function cambiar(
    c: Parameters<typeof reunionesApi.update>[1],
    aviso: string,
  ) {
    setTrabajando(true);
    try {
      await reunionesApi.update(r.id, c);
      toast.success(aviso);
      onCambio();
      onCerrar();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setTrabajando(false);
    }
  }

  // CV-90: las canceladas, las que ya pasaron y las ya marcadas se pueden sacar de la Agenda
  const borrable = !soloLectura && (r.estado !== 'agendada' || pasada);
  async function borrar() {
    if (!(await preguntar('¿Borrar la reunión de la agenda? No se puede deshacer.', { si: 'Borrar' }))) return;
    setTrabajando(true);
    try {
      await reunionesApi.delete(r.id);
      toast.success('Reunión borrada');
      onCambio();
      onCerrar();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setTrabajando(false);
    }
  }

  return (
    <Sheet open onOpenChange={(v) => !v && onCerrar()}>
      <SheetContent
        side="right"
        close={false}
        className="w-full gap-0 overflow-y-auto p-0 sm:max-w-[440px]"
      >
        <SheetTitle className="sr-only">{r.titulo}</SheetTitle>
        <header className="flex items-start gap-2 border-b border-line-soft px-5 pt-4 pb-4 sm:px-6">
          <div className="min-w-0 flex-1">
            <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
              <Chip tono={est.tono}>{est.nombre}</Chip>
              {r.origen === 'bot' && (
                <Chip tono="violeta">La agendó el agente</Chip>
              )}
              {enCurso && r.estado === 'agendada' && (
                <Chip tono="violeta">Ahora</Chip>
              )}
            </div>
            <h2 className="text-lg leading-snug font-semibold">
              {r.titulo}
            </h2>
            <p className="mt-1 text-sm text-ink-soft first-letter:uppercase">
              {diaLargo(inicio)}, de {hora(inicio)} a {hora(fin)}
            </p>
          </div>
          <Button
            variant="ghost"
            size="icon"
            onClick={onCerrar}
            aria-label="Cerrar"
          >
            <X />
          </Button>
        </header>

        <div className="flex flex-col gap-4 px-5 py-4 sm:px-6">
          {r.meet_url && r.estado === 'agendada' && !pasada && (
            <Button asChild size="lg">
              <a href={r.meet_url} target="_blank" rel="noopener noreferrer">
                <Video /> Entrar a Meet
              </a>
            </Button>
          )}

          <dl className="flex flex-col gap-3 text-sm">
            {r.contact && (
              <div className="flex items-start gap-3">
                <UserRound className="mt-0.5 size-4 shrink-0 text-ink-faint" />
                <dd>
                  <Link
                    to={`/crm/contactos/${r.contact.id}`}
                    className="font-medium hover:underline"
                  >
                    {r.contact.name}
                  </Link>
                  {r.contact.company && (
                    <span className="text-ink-soft">
                      {' '}
                      · {r.contact.company}
                    </span>
                  )}
                </dd>
              </div>
            )}
            {/* I4: a qué propiedad es y quién va */}
            {r.propiedad && (
              <div className="flex items-start gap-3" data-visita-propiedad>
                <House className="mt-0.5 size-4 shrink-0 text-ink-faint" />
                <dd>
                  <Link
                    to={`/crm/proyectos?proyecto=${r.propiedad.id}`}
                    className="font-medium hover:underline"
                  >
                    {r.propiedad.nombre}
                  </Link>
                  {r.propiedad.direccion && !r.propiedad.nombre.includes(r.propiedad.direccion) && (
                    <span className="text-ink-soft"> · {r.propiedad.direccion}</span>
                  )}
                </dd>
              </div>
            )}
            {r.responsable && (
              <div className="flex items-start gap-3">
                <UserCheck className="mt-0.5 size-4 shrink-0 text-ink-faint" />
                <dd className="text-ink-soft">Va {r.responsable.name}</dd>
              </div>
            )}
            {r.invitados.length > 0 && (
              <div className="flex items-start gap-3">
                <Mail className="mt-0.5 size-4 shrink-0 text-ink-faint" />
                <dd className="text-ink-soft">
                  Invitados: {r.invitados.join(', ')}
                </dd>
              </div>
            )}
            {r.lead_id && (
              <div className="flex items-start gap-3">
                <Target className="mt-0.5 size-4 shrink-0 text-ink-faint" />
                <dd>
                  <Link
                    to={`/crm/embudo?oportunidad=${r.lead_id}`}
                    className="hover:underline"
                  >
                    Ver la oportunidad
                  </Link>
                </dd>
              </div>
            )}
            {r.descripcion && (
              <p className="rounded-md bg-paper-2 px-3 py-2 whitespace-pre-wrap">
                {r.descripcion}
              </p>
            )}
            {!r.google_event_id?.length && (
              <p className="text-2xs text-ink-soft">
                Está solo en el CRM: cuando se conecte Google Calendar, las
                reuniones nuevas se crean allá con Meet.
              </p>
            )}
          </dl>

          {!soloLectura && r.estado === 'agendada' && (
            <div className="flex flex-col gap-2 border-t border-line-soft pt-4">
              {pasada || enCurso ? (
                <>
                  <p className="text-2sm font-medium">¿Cómo salió?</p>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="outline"
                      disabled={trabajando}
                      onClick={() =>
                        cambiar(
                          { estado: 'hecha' },
                          'Reunión marcada como hecha',
                        )
                      }
                    >
                      <Check /> Se hizo
                    </Button>
                    <Button
                      variant="outline"
                      disabled={trabajando}
                      onClick={() =>
                        cambiar({ estado: 'no_vino' }, 'Anotado: no vino')
                      }
                    >
                      <UserX /> No vino
                    </Button>
                  </div>
                  {r.lead_id && (
                    <p className="text-2xs text-ink-soft">
                      Después, definí el próximo paso en la oportunidad.
                    </p>
                  )}
                </>
              ) : mover ? (
                <form
                  className="flex flex-col gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const ini = new Date(`${dia}T${horaIni}:00`);
                    if (Number.isNaN(ini.getTime()))
                      return toast.error('Revisá el día y la hora');
                    const dur = fin.getTime() - inicio.getTime();
                    cambiar(
                      {
                        inicio: ini.toISOString(),
                        fin: new Date(ini.getTime() + dur).toISOString(),
                      },
                      `Reunión movida al ${cuando(ini)}. Se avisa a los invitados.`,
                    );
                  }}
                >
                  <div className="grid grid-cols-[1.3fr_1fr] gap-2">
                    <ElegirFecha value={dia} onChange={setDia} aria-label="Día" />
                    <ElegirHora paso={15} value={horaIni} onChange={setHoraIni} aria-label="Hora" />
                  </div>
                  <div className="flex gap-2">
                    <Button type="submit" disabled={trabajando}>
                      Mover
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => setMover(false)}
                    >
                      Cancelar
                    </Button>
                  </div>
                </form>
              ) : (
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="outline"
                    onClick={() => setMover(true)}
                  >
                    <CalendarClock /> Cambiar día u hora
                  </Button>
                  <Button
                    variant="ghost"
                    disabled={trabajando}
                    onClick={async () =>
                      await preguntar(
                        '¿Cancelar la reunión? Se avisa a los invitados.',
                      ) && cambiar({ estado: 'cancelada' }, 'Reunión cancelada')
                    }
                  >
                    <XCircle /> Cancelar la reunión
                  </Button>
                </div>
              )}
            </div>
          )}

          {borrable && (
            <div className="border-t border-line-soft pt-3">
              <Button
                variant="ghost"
                className="-ml-2 text-ink-soft hover:text-rojo"
                disabled={trabajando}
                onClick={borrar}
              >
                <Trash2 /> Borrar de la agenda
              </Button>
            </div>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
