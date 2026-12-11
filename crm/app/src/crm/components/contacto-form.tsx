import { useEffect, useRef, useState } from 'react';
import { useTextos } from '@/crm/lib/rubro';
import { useWorkspaceFeatures } from '@/crm/hooks/use-workspace-features';
import { Building2, Globe, Home, Instagram, MapPin, Plus, SlidersHorizontal, StickyNote, Tag, TriangleAlert, UserRound, X } from '@/components/iconos';
import { toast } from 'sonner';
import { contactsApi, type ApiContact } from '@/lib/crm-api';
import { cn } from '@/lib/utils';
import { Avatar } from '@/crm/layout/components/user-menu';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';

interface Valores {
  name: string;
  company: string;
  phone: string;
  email: string;
  instagram: string;
  website: string;
  rubro: string;
  ciudad: string;
  /** CV-163: para el mapa de la ficha */
  direccion: string;
  notes: string;
}

const VACIO: Valores = {
  name: '',
  company: '',
  phone: '',
  email: '',
  instagram: '',
  website: '',
  rubro: '',
  ciudad: '',
  direccion: '',
  notes: '',
};

function desde(c?: Partial<ApiContact> | null): Valores {
  if (!c) return VACIO;
  return {
    name: c.name ?? '',
    company: c.company ?? '',
    phone: c.phone ?? '',
    email: c.email ?? '',
    instagram: c.instagram ?? '',
    website: c.website ?? '',
    rubro: c.rubro ?? '',
    ciudad: c.ciudad ?? '',
    direccion: c.direccion ?? '',
    notes: c.notes ?? '',
  };
}

/** Normaliza un teléfono argentino a +549…; si no se puede, lo deja como vino. */
export function normalizarTelefono(v: string): string {
  const t = v.trim();
  if (!t) return '';
  const d = t.replace(/[^\d+]/g, '');
  if (d.startsWith('+')) return d;
  const solo = d.replace(/\D/g, '');
  if (solo.startsWith('549')) return `+${solo}`;
  if (solo.startsWith('54')) return `+549${solo.slice(2)}`;
  if (solo.startsWith('0'))
    return `+549${solo.slice(1).replace(/^(\d{2,4})15/, '$1')}`;
  if (solo.length === 10) return `+549${solo}`;
  return t;
}

/** Los campos que se suman con los botones de "Agregar" (CV-137). */
type Extra = 'company' | 'rubro' | 'ciudad' | 'direccion' | 'instagram' | 'website' | 'notes' | 'propio';

const CLASE_CAMPO =
  'h-10 w-full rounded-xl border border-borde-suave bg-panel px-3 text-sm text-ink placeholder:text-ink-faint focus:border-ink/30 focus:outline-none focus:ring-2 focus:ring-ink/10';

/** Un campo chico con su nombre arriba y una cruz para sacarlo (si se agregó con un botón). */
function CampoExtra({ id, label, onSacar, children }: { id: string; label: string; onSacar?: () => void; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="flex items-center justify-between">
        <label htmlFor={id} className="text-2sm font-medium text-ink">
          {label}
        </label>
        {onSacar && (
          <button type="button" onClick={onSacar} aria-label={`Sacar ${label.toLowerCase()}`} className="flex size-6 items-center justify-center rounded-full text-ink-faint hover:bg-paper-2 hover:text-ink">
            <X className="size-3.5" />
          </button>
        )}
      </span>
      {children}
    </div>
  );
}

/**
 * Alta y edición de un contacto. Se usa en Contactos, en la ficha y desde una charla.
 * CV-137 (11/10, referencia HeyBrisa): una ventana corta con el nombre grande, el
 * teléfono y el mail, y una fila "Agregar" que suma cada campo al tocarlo.
 */
export function ContactoForm({
  open,
  onOpenChange,
  contacto,
  inicial,
  onGuardado,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  contacto?: ApiContact | null;
  /** Datos para precargar un contacto nuevo (ej. el teléfono de una charla). */
  inicial?: Partial<ApiContact>;
  onGuardado?: (c: ApiContact) => void;
}) {
  const [v, setV] = useState<Valores>(VACIO);
  const [extras, setExtras] = useState<Extra[]>([]);
  const [propio, setPropio] = useState({ key: '', value: '' });
  const [otro, setOtro] = useState(false);
  // El último campo sumado toma el foco al aparecer
  const [ultimo, setUltimo] = useState<Extra | null>(null);
  const [guardando, setGuardando] = useState(false);
  // El error queda a la vista en el formulario (no solo en un aviso que se va)
  const [error, setError] = useState<string | null>(null);
  const nombreRef = useRef<HTMLInputElement>(null);
  const editando = !!contacto;
  const t = useTextos();
  // T3 (Bloque 15): un negocio de turnos atiende personas, no negocios. Los
  // datos del negocio se ofrecen solo si ya estaban cargados.
  const features = useWorkspaceFeatures();
  const deTurnos = features.hasAppointments && !features.hasSales;
  const conNegocio = !deTurnos || !!(contacto?.company || contacto?.rubro || contacto?.website);

  useEffect(() => {
    if (!open) return;
    const base = desde(contacto ?? (inicial as ApiContact | undefined));
    setV(base);
    // Lo que ya tiene datos arranca abierto
    setExtras((['company', 'rubro', 'ciudad', 'direccion', 'instagram', 'website', 'notes'] as Extra[]).filter((k) => k !== 'propio' && !!base[k as keyof Valores]));
    setPropio({ key: '', value: '' });
    setUltimo(null);
    setError(null);
  }, [open, contacto, inicial]);

  const set =
    (k: keyof Valores) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      setV((prev) => ({ ...prev, [k]: e.target.value }));

  const sumar = (k: Extra) => {
    setExtras((x) => (x.includes(k) ? x : [...x, k]));
    setUltimo(k);
  };
  const sacar = (k: Extra) => {
    setExtras((x) => x.filter((y) => y !== k));
    if (k === 'propio') setPropio({ key: '', value: '' });
    else setV((prev) => ({ ...prev, [k]: '' }));
  };

  async function guardar(e?: React.FormEvent) {
    e?.preventDefault();
    if (!v.name.trim() && !v.company.trim()) {
      setError('Poné al menos el nombre de la persona o del negocio.');
      nombreRef.current?.focus();
      return;
    }
    if (v.email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.email.trim())) {
      setError('El mail no parece válido.');
      return;
    }
    setError(null);
    setGuardando(true);
    try {
      const camposPropios = [...(contacto?.custom_fields ?? []), ...(propio.key.trim() && propio.value.trim() ? [{ key: propio.key.trim(), value: propio.value.trim() }] : [])];
      const datos = {
        name: v.name.trim() || v.company.trim(),
        company: v.company.trim() || null,
        phone: normalizarTelefono(v.phone) || null,
        email: v.email.trim().toLowerCase() || null,
        instagram: v.instagram.trim().replace(/^@/, '') || null,
        website: v.website.trim() || null,
        rubro: v.rubro.trim() || null,
        ciudad: v.ciudad.trim() || null,
        direccion: v.direccion.trim() || null,
        notes: v.notes.trim() || null,
        ...(propio.key.trim() && propio.value.trim() ? { custom_fields: camposPropios } : {}),
      };
      const c = editando ? await contactsApi.update(contacto!.id, datos) : await contactsApi.create(datos);
      toast.success(editando ? 'Cambios guardados' : `${t.contacto.charAt(0).toUpperCase()}${t.contacto.slice(1)} creado`);
      onGuardado?.(c);
      if (!editando && otro) {
        // "Crear otro después": queda la ventana abierta y vacía
        setV(VACIO);
        setExtras([]);
        setPropio({ key: '', value: '' });
        setTimeout(() => nombreRef.current?.focus(), 30);
      } else onOpenChange(false);
    } catch (err) {
      setError(`No se pudo guardar: ${(err as Error).message}. Tus datos siguen acá: probá de nuevo.`);
    } finally {
      setGuardando(false);
    }
  }

  const botones: { k: Extra; nombre: string; icono: React.ComponentType<{ className?: string }> }[] = [
    ...(conNegocio ? [{ k: 'company' as Extra, nombre: 'Negocio', icono: Building2 }, { k: 'rubro' as Extra, nombre: 'Rubro', icono: Tag }] : []),
    { k: 'ciudad', nombre: conNegocio ? 'Ciudad' : 'Ciudad o barrio', icono: MapPin },
    { k: 'direccion', nombre: 'Dirección', icono: Home },
    { k: 'instagram', nombre: 'Instagram', icono: Instagram },
    ...(conNegocio ? [{ k: 'website' as Extra, nombre: 'Web', icono: Globe }] : []),
    { k: 'notes', nombre: 'Nota', icono: StickyNote },
    { k: 'propio', nombre: 'Campo propio', icono: SlidersHorizontal },
  ];
  const pendientes = botones.filter((b) => !extras.includes(b.k));
  const abierto = (k: Extra) => extras.includes(k);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] gap-0 overflow-hidden p-0 sm:max-w-xl" data-contacto-form>
        <form
          onSubmit={guardar}
          onKeyDown={(e) => {
            // ⌘↵ / Ctrl+↵ guarda desde cualquier campo
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              void guardar();
            }
          }}
          className="flex max-h-[92dvh] flex-col"
        >
          <header className="flex items-center gap-2 border-b border-line-soft px-5 py-3.5 pe-12">
            <span className="flex size-7 items-center justify-center rounded-lg bg-paper-2 text-ink-soft">
              <UserRound className="size-4" />
            </span>
            <DialogTitle className="text-base font-semibold">{editando ? `Editar ${t.contacto}` : `Nuevo ${t.contacto}`}</DialogTitle>
            <DialogDescription className="sr-only">
              {conNegocio ? 'La persona y su negocio. Lo demás se completa en la ficha.' : 'Sus datos para escribirle y darle turnos.'}
            </DialogDescription>
          </header>

          <div className="flex flex-1 flex-col gap-5 overflow-y-auto px-5 py-5">
            {/* El nombre grande, con la carita que se arma sola */}
            <div className="flex items-center gap-4">
              {v.name.trim() || v.company.trim() ? (
                <Avatar nombre={v.name || v.company} className="size-14 text-base" />
              ) : (
                <span className="flex size-14 shrink-0 items-center justify-center rounded-full bg-paper-3 text-ink-soft" aria-hidden="true">
                  <UserRound className="size-6" />
                </span>
              )}
              <div className="min-w-0 flex-1">
                <label htmlFor="c-name" className="sr-only">
                  Nombre
                </label>
                <input
                  id="c-name"
                  ref={nombreRef}
                  value={v.name}
                  onChange={set('name')}
                  placeholder="Nombre y apellido"
                  autoComplete="off"
                  autoFocus
                  className="w-full bg-transparent text-2xl font-semibold tracking-tight text-ink placeholder:text-ink-faint focus:outline-none"
                />
                <p className="text-2sm text-ink-soft">{conNegocio ? 'La persona. Lo demás se completa en la ficha.' : 'Sus datos para escribirle y darle turnos.'}</p>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <CampoExtra id="c-phone" label="WhatsApp o teléfono">
                <div className="flex h-10 items-center rounded-xl border border-borde-suave bg-panel focus-within:border-ink/30 focus-within:ring-2 focus-within:ring-ink/10">
                  <span className="flex h-full items-center gap-1 border-e border-line-soft px-2.5 text-2sm text-ink-soft" title="Argentina: se guarda con +54 9">
                    AR +54
                  </span>
                  <input id="c-phone" value={v.phone} onChange={set('phone')} inputMode="tel" placeholder="249 400-0123" autoComplete="off" className="h-full min-w-0 flex-1 bg-transparent px-2.5 text-sm placeholder:text-ink-faint focus:outline-none" />
                </div>
              </CampoExtra>
              <CampoExtra id="c-email" label="Mail">
                <input id="c-email" type="email" value={v.email} onChange={set('email')} placeholder={conNegocio ? 'carla@negocio.com' : 'carla@gmail.com'} autoComplete="off" className={CLASE_CAMPO} />
              </CampoExtra>
            </div>

            {/* Lo que se agregó con los botones */}
            {(abierto('company') || abierto('rubro')) && (
              <div className="grid gap-4 sm:grid-cols-2">
                {abierto('company') && (
                  <CampoExtra id="c-company" label="Negocio" onSacar={() => sacar('company')}>
                    <input id="c-company" autoFocus={ultimo === 'company'} value={v.company} onChange={set('company')} placeholder="Pet Shop Luna" autoComplete="off" className={CLASE_CAMPO} />
                  </CampoExtra>
                )}
                {abierto('rubro') && (
                  <CampoExtra id="c-rubro" label="Rubro" onSacar={() => sacar('rubro')}>
                    <input id="c-rubro" autoFocus={ultimo === 'rubro'} value={v.rubro} onChange={set('rubro')} placeholder="Pet shop" autoComplete="off" className={CLASE_CAMPO} />
                  </CampoExtra>
                )}
              </div>
            )}
            {(abierto('ciudad') || abierto('instagram') || abierto('website')) && (
              <div className="grid gap-4 sm:grid-cols-2">
                {abierto('ciudad') && (
                  <CampoExtra id="c-ciudad" label={conNegocio ? 'Ciudad' : 'Ciudad o barrio'} onSacar={() => sacar('ciudad')}>
                    <input id="c-ciudad" autoFocus={ultimo === 'ciudad'} value={v.ciudad} onChange={set('ciudad')} placeholder="Tandil" autoComplete="off" className={CLASE_CAMPO} />
                  </CampoExtra>
                )}
                {abierto('instagram') && (
                  <CampoExtra id="c-instagram" label="Instagram" onSacar={() => sacar('instagram')}>
                    <input id="c-instagram" autoFocus={ultimo === 'instagram'} value={v.instagram} onChange={set('instagram')} placeholder={conNegocio ? '@petshopluna' : '@carla'} autoComplete="off" className={CLASE_CAMPO} />
                  </CampoExtra>
                )}
                {abierto('website') && (
                  <CampoExtra id="c-website" label="Web" onSacar={() => sacar('website')}>
                    <input id="c-website" autoFocus={ultimo === 'website'} value={v.website} onChange={set('website')} placeholder="petshopluna.com.ar" autoComplete="off" className={CLASE_CAMPO} />
                  </CampoExtra>
                )}
              </div>
            )}
            {/* CV-163: la dirección (aparece en el mapa de la ficha) */}
            {abierto('direccion') && (
              <CampoExtra id="c-direccion" label="Dirección" onSacar={() => sacar('direccion')}>
                <input id="c-direccion" autoFocus={ultimo === 'direccion'} value={v.direccion} onChange={set('direccion')} placeholder="San Martín 450" autoComplete="off" maxLength={200} className={CLASE_CAMPO} />
              </CampoExtra>
            )}
            {abierto('propio') && (
              <CampoExtra id="c-propio" label="Campo propio" onSacar={() => sacar('propio')}>
                <div className="grid gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
                  <input id="c-propio" autoFocus={ultimo === 'propio'} value={propio.key} onChange={(e) => setPropio((p) => ({ ...p, key: e.target.value }))} placeholder="Nombre (ej: Cumpleaños)" autoComplete="off" className={CLASE_CAMPO} />
                  <input aria-label="Valor del campo propio" value={propio.value} onChange={(e) => setPropio((p) => ({ ...p, value: e.target.value }))} placeholder="Valor (ej: 12 de marzo)" autoComplete="off" className={CLASE_CAMPO} />
                </div>
              </CampoExtra>
            )}
            {abierto('notes') && (
              <CampoExtra id="c-notes" label="Nota" onSacar={() => sacar('notes')}>
                <Textarea id="c-notes" autoFocus={ultimo === 'notes'} value={v.notes} onChange={set('notes')} rows={3} placeholder={conNegocio ? 'Algo para recordar de esta persona' : 'Ej: alérgica al amoníaco, prefiere a la mañana'} className="rounded-xl" />
              </CampoExtra>
            )}

            {pendientes.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5" data-agregar-campos>
                <span className="me-1 text-2sm text-ink-soft">Agregar</span>
                {pendientes.map(({ k, nombre, icono: Icono }) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => sumar(k)}
                    data-agregar={k}
                    className="inline-flex h-8 items-center gap-1.5 rounded-full border border-borde-suave bg-panel px-3 text-2sm font-medium text-ink transition-colors hover:bg-paper-2"
                  >
                    <Icono className="size-3.5 text-ink-soft" /> {nombre}
                  </button>
                ))}
              </div>
            )}
          </div>

          {error && (
            <p role="alert" className="mx-5 mb-3 flex items-start gap-2 rounded-md bg-rojo-bg px-3 py-2 text-2sm text-rojo">
              <TriangleAlert className="mt-0.5 size-4 shrink-0" /> {error}
            </p>
          )}
          <footer className="flex flex-wrap items-center gap-2 border-t border-line-soft px-5 py-3.5">
            {!editando && (
              <label className="flex items-center gap-2 text-2sm text-ink-soft">
                <Switch checked={otro} onCheckedChange={setOtro} aria-label="Crear otro después" />
                Crear otro después
              </label>
            )}
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} className="ms-auto">
              Cancelar
            </Button>
            <Button type="submit" disabled={guardando} className={cn('gap-2')}>
              {!guardando && !editando && <Plus className="size-4" />}
              {guardando ? 'Guardando…' : editando ? 'Guardar cambios' : `Crear ${t.contacto}`}
              <kbd className="hidden rounded bg-white/15 px-1.5 text-2xs font-medium sm:inline">⌘↵</kbd>
            </Button>
          </footer>
        </form>
      </DialogContent>
    </Dialog>
  );
}
