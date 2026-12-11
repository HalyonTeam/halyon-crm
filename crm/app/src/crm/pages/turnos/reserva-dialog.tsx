/**
 * Reserva nueva (T2, Bloque 12): quién, cuántos son, qué día y a qué hora.
 * Se muestran solo los horarios con mesa para esa cantidad; la mesa la elige
 * el CRM (la más justa que esté libre) o la persona a mano.
 */
import { useEffect, useState } from 'react';
import { Loader2 } from '@/components/iconos';
import { toast } from 'sonner';
import { ApiError, contactsApi, salonApi, type ApiContact, type Mesa, type ReservaMesa } from '@/lib/crm-api';
import { ElegirFecha } from '@/components/halyon/fecha';
import { plural } from '@/lib/formato';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { diaISO } from './util';

const PERSONAS = [1, 2, 3, 4, 5, 6, 7, 8, 10, 12];

export function ElegirPersonas({ valor, onCambio }: { valor: number; onCambio: (n: number) => void }) {
  const opciones = [...new Set([...PERSONAS, valor])].sort((a, b) => a - b);
  return (
    <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Cuántas personas">
      {opciones.map((n) => (
        <button
          key={n}
          type="button"
          role="radio"
          aria-checked={valor === n}
          data-personas={n}
          onClick={() => onCambio(n)}
          className={cn('h-9 min-w-10 rounded-md border px-3 text-2sm font-medium tabular-nums lg:h-8', valor === n ? 'opcion-elegida' : 'border-line-strong bg-sheet hover:bg-paper-2')}
        >
          {n}
        </button>
      ))}
    </div>
  );
}

/** Horarios del día con mesa para esa cantidad, como botones. */
/** M2: un día cerrado dice por qué ("Los lunes no abre"), no "no queda mesa". */
export function textoSinHorarios({ cerrado, personas }: { cerrado: string | null; personas: number }): string {
  if (cerrado) return `${cerrado}. Elegí otro día.`;
  return `Ese día no queda mesa para ${plural(personas, 'persona', 'personas')}. Probá otro día u otra cantidad.`;
}

export function ElegirHorarioDeMesa({ dia, personas, ignorar, valor, onElegir }: { dia: string; personas: number; ignorar?: string | null; valor: string | null; onElegir: (inicio: string | null) => void }) {
  const [horarios, setHorarios] = useState<{ inicio: string; hora: string; mesas: number }[] | null>(null);
  const [cerrado, setCerrado] = useState<string | null>(null);
  const [fallo, setFallo] = useState(false);
  useEffect(() => {
    if (!dia) return;
    setHorarios(null);
    setCerrado(null);
    setFallo(false);
    let vigente = true;
    salonApi
      .horariosDelDia({ dia, personas, ignorar })
      .then((r) => {
        if (!vigente) return;
        setHorarios(r.horarios);
        setCerrado(r.cerrado ?? null);
      })
      .catch(() => {
        // AU-56: si falla la conexión no se dice "no queda mesa"
        if (!vigente) return;
        setHorarios([]);
        setFallo(true);
      });
    return () => {
      vigente = false;
    };
  }, [dia, personas, ignorar]);

  if (horarios === null)
    return (
      <p className="flex items-center gap-2 text-2sm text-ink-soft">
        <Loader2 className="size-4 animate-spin" /> Buscando mesas libres…
      </p>
    );
  if (fallo) return <p className="rounded-lg bg-ambar-bg px-3 py-2 text-2sm text-ambar">No pudimos buscar las mesas libres. Puede ser la conexión: probá de nuevo en un momento.</p>;
  if (!horarios.length) return <p className="rounded-lg bg-paper-2 px-3 py-2 text-2sm text-ink-soft" data-sin-horarios>{textoSinHorarios({ cerrado, personas })}</p>;
  return (
    <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-5" role="radiogroup" aria-label="Horario">
      {horarios.map((h) => {
        const elegido = valor === h.inicio;
        return (
          <button
            key={h.inicio}
            type="button"
            role="radio"
            aria-checked={elegido}
            data-horario={h.hora}
            onClick={() => onElegir(h.inicio)}
            className={cn('flex h-12 flex-col items-center justify-center rounded-md border text-2sm font-medium tabular-nums transition-colors', elegido ? 'opcion-elegida' : 'border-line-strong bg-sheet hover:bg-paper-2')}
          >
            {h.hora}
            <span className={cn('text-2xs font-normal', elegido ? 'text-violeta/80' : 'text-ink-soft')}>{plural(h.mesas, 'mesa', 'mesas')}</span>
          </button>
        );
      })}
    </div>
  );
}

/** Qué mesa: la más justa (por defecto) o una de las libres a esa hora. */
export function ElegirMesa({ dia, inicio, personas, ignorar, valor, onElegir }: { dia: string; inicio: string | null; personas: number; ignorar?: string | null; valor: string | null; onElegir: (id: string | null) => void }) {
  const [libres, setLibres] = useState<Mesa[] | null>(null);
  useEffect(() => {
    if (!inicio) {
      setLibres(null);
      return;
    }
    let vigente = true;
    const d = new Date(inicio);
    const hora = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    salonApi
      .mesasLibres({ dia, hora, personas, ignorar })
      .then((r) => vigente && setLibres(r.mesas))
      .catch(() => vigente && setLibres([]));
    return () => {
      vigente = false;
    };
  }, [dia, inicio, personas, ignorar]);

  if (!inicio || !libres?.length) return null;
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-2sm font-medium">Mesa</span>
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Mesa">
        <button
          type="button"
          role="radio"
          aria-checked={valor === null}
          onClick={() => onElegir(null)}
          className={cn('h-9 rounded-md border px-3 text-2sm lg:h-8', valor === null ? 'opcion-elegida' : 'border-line-strong bg-sheet hover:bg-paper-2')}
        >
          La más justa ({libres[0].nombre})
        </button>
        {libres.map((m) => (
          <button
            key={m.id}
            type="button"
            role="radio"
            aria-checked={valor === m.id}
            data-mesa={m.nombre}
            onClick={() => onElegir(m.id)}
            className={cn('h-9 rounded-md border px-3 text-2sm lg:h-8', valor === m.id ? 'opcion-elegida' : 'border-line-strong bg-sheet hover:bg-paper-2')}
          >
            {m.nombre} <span className={cn('text-2xs', valor === m.id ? 'text-violeta/80' : 'text-ink-soft')}>· {m.capacidad} · {m.zona}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

export function NuevaReserva({
  open,
  onOpenChange,
  diaInicial,
  inicial,
  contactoId = null,
  onCreada,
}: {
  /** CV-28: si viene de la ficha de un cliente, ya queda elegido. */
  contactoId?: string | null;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  diaInicial: string;
  /** Si se tocó una mesa libre del salón: ya viene la mesa y la hora. */
  inicial?: { mesaId: string; inicio: string; personas: number } | null;
  onCreada: (r: ReservaMesa) => void;
}) {
  const [contactos, setContactos] = useState<ApiContact[] | null>(null);
  const [contacto, setContacto] = useState<ApiContact | null>(null);
  const [nombre, setNombre] = useState('');
  const [telefono, setTelefono] = useState('');
  const [personas, setPersonas] = useState(2);
  const [dia, setDia] = useState(diaInicial);
  const [inicio, setInicio] = useState<string | null>(null);
  const [mesaId, setMesaId] = useState<string | null>(null);
  const [notas, setNotas] = useState('');
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    if (!open) return;
    setContacto(null);
    setNombre('');
    setTelefono('');
    setPersonas(inicial?.personas ?? 2);
    setDia(diaInicial);
    setInicio(inicial?.inicio ?? null);
    setMesaId(inicial?.mesaId ?? null);
    setNotas('');
    contactsApi
      .paraElegir()
      .then((cs) => {
        setContactos(cs);
        const elegido = contactoId ? cs.find((c) => c.id === contactoId) : null;
        if (elegido) {
          setContacto(elegido);
          setNombre(elegido.name ?? '');
          setTelefono(elegido.phone ?? '');
        }
      })
      .catch(() => setContactos([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const busqueda = nombre.trim().toLowerCase();
  const sugeridos = !contacto && busqueda.length > 1 ? (contactos ?? []).filter((c) => [c.name, c.phone?.replace(/\D/g, '')].some((x) => x?.toLowerCase().includes(busqueda.replace(/^\+/, '')))).slice(0, 5) : [];

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    if (!inicio) return;
    if (!contacto && !nombre.trim()) {
      toast.error('Escribí a nombre de quién es la reserva.');
      return;
    }
    setGuardando(true);
    try {
      const r = await salonApi.reservar({
        inicio,
        personas,
        mesa_id: mesaId,
        contacto_id: contacto?.id ?? null,
        ...(contacto ? {} : { nombre: nombre.trim(), ...(telefono.trim() ? { telefono: telefono.trim() } : {}) }),
        notas: notas.trim() || null,
      });
      toast.success(`Reserva para ${plural(r.personas, 'persona', 'personas')} en ${r.mesa?.nombre ?? 'la mesa'}`);
      onCreada(r);
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof ApiError && err.code === 'ocupado' ? 'Esa mesa se reservó recién. Elegí otro horario.' : (err as Error).message);
    } finally {
      setGuardando(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] max-w-lg overflow-y-auto">
        <form onSubmit={guardar} className="flex flex-col gap-5" data-nueva-reserva>
          <DialogHeader>
            <DialogTitle className="text-lg">Reservar una mesa</DialogTitle>
            <DialogDescription className="text-2sm text-ink-soft">Se muestran solo los horarios con mesa libre para esa cantidad de personas.</DialogDescription>
          </DialogHeader>

          <fieldset className="flex flex-col gap-1.5">
            <legend className="mb-1.5 text-2sm font-medium">A nombre de</legend>
            {contacto ? (
              <div className="flex items-center justify-between gap-2 rounded-md border border-line px-3 py-2">
                <span className="flex min-w-0 flex-col">
                  <span className="truncate text-sm font-medium">{contacto.name}</span>
                  {contacto.phone && <span className="text-2xs text-ink-soft">{contacto.phone}</span>}
                </span>
                <button type="button" onClick={() => setContacto(null)} className="text-2xs text-ink-soft hover:text-ink">
                  Cambiar
                </button>
              </div>
            ) : (
              <>
                <Input value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Nombre (o buscá uno que ya esté)" aria-label="A nombre de" autoComplete="off" data-reserva-nombre />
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
                <Input value={telefono} onChange={(e) => setTelefono(e.target.value)} placeholder="Teléfono (para avisarle por WhatsApp)" aria-label="Teléfono" inputMode="tel" data-reserva-telefono />
              </>
            )}
          </fieldset>

          <div className="flex flex-col gap-1.5">
            <span className="text-2sm font-medium">Cuántos son</span>
            <ElegirPersonas
              valor={personas}
              onCambio={(n) => {
                setPersonas(n);
                setInicio(null);
                setMesaId(null);
              }}
            />
          </div>

          <label className="flex flex-col gap-1.5">
            <span className="text-2sm font-medium">Día</span>
            <ElegirFecha
              value={dia}
              desde={diaISO(new Date())}
              onChange={(d) => {
                setDia(d);
                setInicio(null);
                setMesaId(null);
              }}
            />
          </label>

          <div className="flex flex-col gap-1.5">
            <span className="text-2sm font-medium">Horario</span>
            <ElegirHorarioDeMesa
              dia={dia}
              personas={personas}
              valor={inicio}
              onElegir={(i) => {
                setInicio(i);
                setMesaId(null);
              }}
            />
          </div>

          <ElegirMesa dia={dia} inicio={inicio} personas={personas} valor={mesaId} onElegir={setMesaId} />

          <label className="flex flex-col gap-1.5">
            <span className="text-2sm font-medium">
              Notas <span className="font-normal text-ink-soft">(opcional)</span>
            </span>
            <Textarea rows={2} value={notas} onChange={(e) => setNotas(e.target.value)} placeholder="Ej: cumpleaños, silla para bebé, afuera si se puede" />
          </label>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={guardando || !inicio || (!contacto && !nombre.trim())} data-guardar-reserva>
              {guardando ? 'Reservando…' : 'Reservar'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
