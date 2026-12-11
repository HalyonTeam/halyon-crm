import { Link } from 'react-router-dom';
import { useEffect, useMemo, useState } from 'react';
import { AgendaNoDisponible } from '@/lib/crm-api';
import { ElegirFecha, ElegirHora } from '@/components/halyon/fecha';
import { Loader2 } from '@/components/iconos';
import { toast } from 'sonner';
import {
  ApiError,
  contactsApi,
  turnosApi,
  type ApiContact,
  type ApiTurno,
  type HorarioLibre,
  type PersonaTurno,
  type ServicioTurno,
} from '@/lib/crm-api';
import { monto } from '@/lib/formato';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { diaISO, duracionTexto } from './util';

const CLASE_SELECT =
  'h-9 w-full rounded-md border border-input bg-sheet px-2 text-sm lg:h-8';

/**
 * Horarios libres de un día como botones. "Otro horario" deja poner una hora
 * a mano (sobreturno: se agenda aunque se pise con otro).
 */
export function ElegirHorario({
  servicioId,
  personaId,
  dia,
  ignorar,
  valor,
  onElegir,
  preferida,
}: {
  servicioId: string | null;
  personaId: string | null;
  dia: string;
  ignorar?: string | null;
  valor: { inicio: string; forzar: boolean } | null;
  onElegir: (v: { inicio: string; forzar: boolean } | null) => void;
  /** Hora pedida desde la Agenda (A1, "10:30"): si está libre, queda elegida. */
  preferida?: string | null;
}) {
  const [libres, setLibres] = useState<HorarioLibre[] | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  // Feriado, cierre o vacaciones (T10): se dice por qué no hay horarios
  const [cerrado, setCerrado] = useState<string | null>(null);
  const [aMano, setAMano] = useState(false);
  const [horaMano, setHoraMano] = useState('');

  useEffect(() => {
    setAMano(false);
    setHoraMano('');
    if (!servicioId || !dia) {
      setLibres([]);
      return;
    }
    setLibres(null);
    setCerrado(null);
    let vigente = true;
    turnosApi
      .libresDelDia({ servicio: servicioId, dia, persona: personaId, ignorar })
      .then(({ libres: l, cerrado: c }) => {
        if (!vigente) return;
        setAviso(null);
        setCerrado(c);
        setLibres(l);
        const pedida = preferida ? l.find((h) => h.hora === preferida) : null;
        if (pedida) onElegir({ inicio: pedida.inicio, forzar: false });
        else if (preferida) {
          // 04/10: tocada en el calendario a una hora que no está libre (fuera de horario o pisando otro): queda como sobreturno
          const d = new Date(`${dia}T${preferida}:00`);
          if (!Number.isNaN(d.getTime())) {
            setAMano(true);
            setHoraMano(preferida);
            onElegir({ inicio: d.toISOString(), forzar: true });
          }
        }
      })
      .catch((e) => {
        if (!vigente) return;
        setAviso(e instanceof AgendaNoDisponible ? e.message : null);
        setLibres([]);
      });
    return () => {
      vigente = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [servicioId, personaId, dia, ignorar]);

  const pedidaOcupada = !!preferida && !!libres && !!servicioId && !libres.some((h) => h.hora === preferida);

  return (
    <div className="flex flex-col gap-2">
      {pedidaOcupada && (
        <p className="text-2sm text-ink-soft" data-hora-ocupada>
          A las {preferida} no hay lugar libre: queda como sobreturno (se agenda igual). Si preferís, elegí uno de los libres.
        </p>
      )}
      {libres === null ? (
        <p className="flex items-center gap-2 text-2sm text-ink-soft">
          <Loader2 className="size-4 animate-spin" /> Buscando horarios libres…
        </p>
      ) : !servicioId ? (
        <p className="text-2sm text-ink-soft">
          {preferida ? `Queda a las ${preferida}: elegí el servicio.` : 'Elegí el servicio para ver los horarios.'}
        </p>
      ) : libres.length ? (
        <div
          className="grid grid-cols-4 gap-1.5 sm:grid-cols-5"
          role="radiogroup"
          aria-label="Horario"
        >
          {libres.map((h) => {
            const elegido = !aMano && valor?.inicio === h.inicio;
            return (
              <button
                key={h.inicio}
                type="button"
                role="radio"
                aria-checked={elegido}
                onClick={() => {
                  setAMano(false);
                  onElegir({ inicio: h.inicio, forzar: false });
                }}
                data-horario={h.hora}
                className={cn(
                  'flex flex-col items-center justify-center rounded-md border text-2sm font-medium tabular-nums transition-colors',
                  h.cupo ? 'h-12' : 'h-9 lg:h-8',
                  elegido
                    ? 'opcion-elegida'
                    : 'border-line-strong bg-sheet hover:bg-paper-2',
                )}
              >
                {h.hora}
                {/* En una clase, cuántos lugares quedan (T1) */}
                {h.cupo ? <span className={cn('text-2xs font-normal', elegido ? 'text-violeta/80' : 'text-ink-soft')}>{h.lugares === 1 ? 'queda 1' : `quedan ${h.lugares}`}</span> : null}
              </button>
            );
          })}
        </div>
      ) : aviso ? (
        <p className="rounded-lg bg-ambar-bg px-3 py-2 text-2sm text-ambar" role="status">
          {aviso} Si igual querés anotarlo, usá "Otro horario".
        </p>
      ) : cerrado ? (
        <p className="rounded-lg bg-ambar-bg px-3 py-2 text-2sm" role="status" data-dia-cerrado>
          Ese día está cerrado ({cerrado}). Si igual querés agendarlo, usá "Otro horario".
        </p>
      ) : (
        <p className="text-2sm text-ink-soft">
          No hay horarios libres ese día.
        </p>
      )}
      {servicioId && (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setAMano((v) => !v);
              onElegir(null);
            }}
            className="text-2sm text-ink-soft underline decoration-line-strong underline-offset-4 hover:text-ink"
          >
            {aMano ? 'Elegir de los libres' : 'Otro horario'}
          </button>
          {aMano && (
            <>
              <ElegirHora
                paso={15}
                value={horaMano}
                onChange={(h) => {
                  setHoraMano(h);
                  const d = new Date(`${dia}T${h}:00`);
                  onElegir(
                    Number.isNaN(d.getTime())
                      ? null
                      : { inicio: d.toISOString(), forzar: true },
                  );
                }}
                className="w-32"
                aria-label="Hora"
              />
              <span className="text-2xs text-ink-soft">
                Se agenda aunque se pise con otro turno.
              </span>
            </>
          )}
        </div>
      )}
    </div>
  );
}

export function NuevoTurno({
  open,
  onOpenChange,
  servicios,
  equipo,
  diaInicial,
  inicial,
  horaPreferida,
  personaInicial,
  contactoId,
  onCreado,
}: {
  /** Desde la ficha del cliente (T3, Bloque 15): el turno ya viene con esa persona. */
  contactoId?: string | null;
  /** Desde la Agenda (A1): la hora que se tocó; se elige sola si está libre. */
  horaPreferida?: string | null;
  /** AU-46: si se tocó el hueco en la columna de alguien, ya viene esa persona. */
  personaInicial?: string | null;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  servicios: ServicioTurno[];
  equipo: PersonaTurno[];
  diaInicial: string;
  /** Para anotar a alguien en una clase puntual (T1): ya viene elegida la clase y la hora. */
  inicial?: { servicioId: string; inicio: string } | null;
  onCreado: (t: ApiTurno) => void;
}) {
  const activos = useMemo(() => servicios.filter((s) => s.active), [servicios]);
  const personas = useMemo(() => equipo.filter((p) => p.active), [equipo]);
  const [contactos, setContactos] = useState<ApiContact[] | null>(null);
  const [contacto, setContacto] = useState<ApiContact | null>(null);
  const [nombre, setNombre] = useState('');
  const [telefono, setTelefono] = useState('');
  const [servicioId, setServicioId] = useState<string | null>(null);
  const [personaId, setPersonaId] = useState<string | null>(null);
  const [dia, setDia] = useState(diaInicial);
  const [horario, setHorario] = useState<{
    inicio: string;
    forzar: boolean;
  } | null>(null);
  const [notas, setNotas] = useState('');
  // CV-22: el turno es para otra persona (el cliente es quien lo pidió)
  const [paraOtro, setParaOtro] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    if (!open) return;
    setContacto(null);
    setNombre('');
    setTelefono('');
    setServicioId(inicial?.servicioId ?? (activos.length === 1 ? activos[0].id : null));
    setPersonaId(personaInicial ?? null);
    setDia(diaInicial);
    setHorario(inicial ? { inicio: inicial.inicio, forzar: false } : null);
    setNotas('');
    setParaOtro(null);
    contactsApi
      .paraElegir()
      .then((lista) => {
        setContactos(lista);
        if (contactoId) setContacto(lista.find((c) => c.id === contactoId) ?? null);
      })
      .catch(() => setContactos([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    // Si vino con la clase y la hora elegidas, se respetan hasta que cambie algo
    setHorario((h) => (inicial && h?.inicio === inicial.inicio && servicioId === inicial.servicioId && dia === diaInicial ? h : null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [servicioId, personaId, dia]);

  const elegido = activos.find((s) => s.id === servicioId) ?? null;
  const esClase = (elegido?.cupo ?? 0) > 1;
  const hayClases = activos.some((s) => (s.cupo ?? 0) > 1);

  const busqueda = nombre.trim().toLowerCase();
  const sugeridos =
    !contacto && busqueda.length > 1
      ? (contactos ?? [])
          .filter((c) =>
            [c.name, c.phone?.replace(/\D/g, '')].some((x) =>
              x?.toLowerCase().includes(busqueda.replace(/^\+/, '')),
            ),
          )
          .slice(0, 5)
      : [];

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    if (!servicioId || !horario) return;
    if (!contacto && !nombre.trim()) {
      toast.error('Escribí el nombre del cliente.');
      return;
    }
    setGuardando(true);
    try {
      const t = await turnosApi.crear({
        servicio_id: servicioId,
        inicio: horario.inicio,
        persona_id: esClase ? null : personaId,
        contacto_id: contacto?.id ?? null,
        ...(contacto
          ? {}
          : {
              nombre: nombre.trim(),
              ...(telefono.trim() ? { telefono: telefono.trim() } : {}),
            }),
        notas: notas.trim() || null,
        ...(paraOtro?.trim() ? { a_nombre_de: paraOtro.trim() } : {}),
        forzar: horario.forzar,
      });
      toast.success(`${esClase ? 'Anotado a la clase' : 'Turno agendado'}: ${t.contact?.name ?? nombre}`);
      onCreado(t);
      onOpenChange(false);
    } catch (err) {
      toast.error(
        err instanceof ApiError && err.code === 'ocupado'
          ? esClase
            ? 'Esa clase se acaba de llenar. Elegí otra.'
            : 'Ese horario se ocupó recién. Elegí otro.'
          : (err as Error).message,
      );
    } finally {
      setGuardando(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] max-w-lg overflow-y-auto">
        <form onSubmit={guardar} className="flex flex-col gap-5">
          <DialogHeader>
            <DialogTitle className="text-lg">{esClase || (hayClases && !elegido) ? 'Anotar a una clase' : 'Agendar turno'}</DialogTitle>
            <DialogDescription className="text-2sm text-ink-soft">
              {esClase ? 'Se muestran las clases de ese día que todavía tienen lugar.' : horaPreferida ? `A las ${horaPreferida}, como tocaste en el calendario. Elegí el cliente y el servicio.` : 'Se muestran solo los horarios libres según tus horarios de atención.'}
            </DialogDescription>
          </DialogHeader>

          <fieldset className="flex flex-col gap-1.5">
            <legend className="mb-1.5 text-2sm font-medium">Cliente</legend>
            {contacto ? (
              <div className="flex items-center justify-between gap-2 rounded-md border border-line px-3 py-2">
                <span className="flex min-w-0 flex-col">
                  <span className="truncate text-sm font-medium">
                    {contacto.name}
                  </span>
                  {contacto.phone && (
                    <span className="text-2xs text-ink-soft">
                      {contacto.phone}
                    </span>
                  )}
                </span>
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
                  value={nombre}
                  onChange={(e) => setNombre(e.target.value)}
                  placeholder="Nombre (o buscá uno que ya esté)"
                  aria-label="Nombre del cliente"
                  autoComplete="off"
                />
                {sugeridos.length > 0 && (
                  <ul className="flex flex-col rounded-md border border-line-soft p-1">
                    {sugeridos.map((c) => (
                      <li key={c.id}>
                        <button
                          type="button"
                          onClick={() => setContacto(c)}
                          className="flex w-full items-baseline justify-between gap-2 rounded-md px-2 py-1.5 text-left hover:bg-paper-2"
                        >
                          <span className="truncate text-sm">{c.name}</span>
                          {c.phone && (
                            <span className="shrink-0 text-2xs text-ink-soft tabular-nums">
                              {c.phone}
                            </span>
                          )}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                <Input
                  value={telefono}
                  onChange={(e) => setTelefono(e.target.value)}
                  placeholder="Teléfono (para avisarle por WhatsApp)"
                  aria-label="Teléfono del cliente"
                  inputMode="tel"
                />
              </>
            )}
          </fieldset>

          <fieldset className="flex flex-col gap-1.5">
            <legend className="mb-1.5 text-2sm font-medium">{hayClases ? 'Clase o servicio' : 'Servicio'}</legend>
            {activos.length ? (
              <div
                className="flex flex-col gap-1.5"
                role="radiogroup"
                aria-label="Servicio"
              >
                {activos.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    role="radio"
                    aria-checked={servicioId === s.id}
                    onClick={() => setServicioId(s.id)}
                    className={cn(
                      'flex items-center justify-between gap-3 rounded-md border px-3 py-2 text-left transition-colors',
                      servicioId === s.id
                        ? 'opcion-elegida'
                        : 'border-line-strong hover:bg-paper-2',
                    )}
                  >
                    <span className="text-sm font-medium">{s.name}</span>
                    <span className="shrink-0 text-2xs text-ink-soft tabular-nums">
                      {duracionTexto(s.duration_minutes)}
                      {(s.cupo ?? 0) > 1 ? ` · ${s.cupo} lugares` : ''}
                      {s.price ? ` · ${monto(s.price, s.currency)}` : ''}
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <p className="text-2sm text-ink-soft">
                Todavía no cargaste servicios. Se cargan con el botón{' '}
                <Link to="/crm/turnos/configurar?pestana=servicios" className="font-medium text-ink underline underline-offset-2">
                  Configurar
                </Link>{' '}
                de esta sección.
              </p>
            )}
          </fieldset>

          <div
            className={cn(
              'grid gap-3',
              personas.length > 0 && !esClase ? 'grid-cols-2' : 'grid-cols-1',
            )}
          >
            <label className="flex flex-col gap-1.5">
              <span className="text-2sm font-medium">Día</span>
              <ElegirFecha value={dia} desde={diaISO(new Date())} onChange={setDia} />
            </label>
            {personas.length > 0 && !esClase && (
              <label className="flex flex-col gap-1.5">
                <span className="text-2sm font-medium">Con quién</span>
                <select
                  value={personaId ?? ''}
                  onChange={(e) => setPersonaId(e.target.value || null)}
                  className={CLASE_SELECT}
                >
                  <option value="">Con quien esté libre</option>
                  {personas.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>

          <div className="flex flex-col gap-1.5">
            <span className="text-2sm font-medium">{esClase ? 'Clase' : 'Horario'}</span>
            <ElegirHorario
              servicioId={servicioId}
              personaId={personaId}
              dia={dia}
              valor={horario}
              onElegir={setHorario}
              preferida={dia === diaInicial ? horaPreferida : null}
            />
          </div>

          {paraOtro === null ? (
            <button type="button" onClick={() => setParaOtro('')} className="self-start text-2sm font-medium text-ink-soft underline decoration-line-strong underline-offset-4 hover:text-ink" data-para-otro>
              Es para otra persona
            </button>
          ) : (
            <label className="flex flex-col gap-1.5">
              <span className="text-2sm font-medium">A nombre de</span>
              <Input autoFocus value={paraOtro} onChange={(e) => setParaOtro(e.target.value)} maxLength={120} placeholder="Ej: Marcos, el hijo" />
              <span className="text-2xs text-ink-soft">Los avisos le llegan a quien lo pidió.</span>
            </label>
          )}

          <label className="flex flex-col gap-1.5">
            <span className="text-2sm font-medium">
              Notas{' '}
              <span className="font-normal text-ink-soft">(opcional)</span>
            </span>
            <Textarea
              rows={2}
              value={notas}
              onChange={(e) => setNotas(e.target.value)}
              placeholder="Ej: viene con el nene"
            />
          </label>

          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              onClick={() => onOpenChange(false)}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              disabled={
                guardando ||
                !servicioId ||
                !horario ||
                (!contacto && !nombre.trim())
              }
            >
              {guardando ? 'Guardando…' : esClase ? 'Anotar' : 'Agendar turno'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
