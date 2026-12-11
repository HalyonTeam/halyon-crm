import { useEffect, useMemo, useState } from 'react';
import { Avatar } from '@/crm/layout/components/user-menu';
import type { Etapa } from '@/crm/lib/embudo';
import { useWorkspace } from '@/crm/hooks/use-workspace';
import { esInmobiliaria, mayuscula, useTextos } from '@/crm/lib/rubro';
import { Search, UserPlus, X, Target, CalendarCheck } from '@/components/iconos';
import { toast } from 'sonner';
import {
  contactsApi,
  leadsApi,
  type ApiContact,
  type ApiLead,
} from '@/lib/crm-api';
import { leerNumero, telefono } from '@/lib/formato';
import { Button } from '@/components/ui/button';
import { Agregar, Campo, CLASE_CAMPO, TituloGrande, VentanaCrear } from '@/components/halyon/ventana-crear';
import { cn } from '@/lib/utils';
import { ElegirFechaHora } from '@/components/halyon/fecha';
import { Eleccion } from '@/components/halyon/eleccion';
import type { Moneda } from '@/lib/monedas';
import { OPCIONES_MONEDA } from '@/lib/monedas';

export function NuevaOportunidad({
  open,
  onOpenChange,
  etapas,
  etapaInicial,
  onCreada,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  etapas: Etapa[];
  etapaInicial?: string;
  onCreada: (l: ApiLead) => void;
}) {
  const abiertas = etapas.filter((e) => e.tipo === 'abierta');
  const textos = useTextos();
  const { workspace } = useWorkspace();
  const inmo = esInmobiliaria(workspace);
  const [error, setError] = useState('');
  const [detalle, setDetalle] = useState(false);
  const [paso, setPaso] = useState('');
  const [cuandoPaso, setCuandoPaso] = useState('');
  const [errorContactos, setErrorContactos] = useState(false);
  const [titulo, setTitulo] = useState('');
  const [etapa, setEtapa] = useState(abiertas[0]?.id ?? 'nuevo');
  const [monto, setMonto] = useState('');
  const [moneda, setMoneda] = useState<Moneda>('ARS');
  const [contactos, setContactos] = useState<ApiContact[] | null>(null);
  const [q, setQ] = useState('');
  const [elegido, setElegido] = useState<ApiContact | null>(null);
  const [nuevo, setNuevo] = useState<{ name: string; phone: string } | null>(
    null,
  );
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTitulo(''); setError(''); setDetalle(false); setPaso(''); setCuandoPaso(''); setContactos(null); setErrorContactos(false);
    setMonto('');
    setMoneda(workspace?.moneda ?? 'ARS');
    setQ('');
    setElegido(null);
    setNuevo(null);
    setEtapa(etapaInicial ?? abiertas[0]?.id ?? 'nuevo');
    contactsApi
      .paraElegir()
      .then(setContactos)
      .catch(() => { setContactos([]); setErrorContactos(true); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const filtrados = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (!t) return [];
    const d = t.replace(/\D/g, '');
    return (contactos ?? [])
      .filter(
        (c) =>
          c.name.toLowerCase().includes(t) ||
          c.company?.toLowerCase().includes(t) ||
          (d.length >= 3 && c.phone?.replace(/\D/g, '').includes(d)),
      )
      .slice(0, 6);
  }, [q, contactos]);

  async function crear() {
    if (guardando || !titulo.trim()) return;
    setError('');
    const n = monto.trim() ? leerNumero(monto) : null;
    if (n !== null && (!Number.isFinite(n) || n < 0)) { setError('Revisá el monto: usá un número igual o mayor a cero.'); return; }
    if (nuevo && !nuevo.name.trim()) { setError('Escribí el nombre del contacto nuevo.'); return; }
    if (cuandoPaso && !paso.trim()) { setError('Escribí qué vas a hacer en el próximo paso.'); return; }
    setGuardando(true);
    try {
      const l = await leadsApi.create({
        title: titulo.trim(),
        stage: etapa,
        ...(paso.trim() ? { proxima_accion: paso.trim(), proxima_accion_at: cuandoPaso ? new Date(cuandoPaso).toISOString() : null } : {}),
        monto: n !== null && Number.isFinite(n) ? n : null,
        ...(n !== null ? { moneda } : {}),
        ...(elegido
          ? { contact_id: elegido.id, company: elegido.company ?? null }
          : {}),
        ...(nuevo?.name.trim()
          ? {
              contacto: {
                name: nuevo.name.trim(),
                phone: nuevo.phone.trim() || null,
              },
            }
          : {}),
      });
      toast.success(`${mayuscula(textos.oportunidad)} creada`);
      onCreada(l);
      onOpenChange(false);
    } catch (err) {
      setError((err as Error).message);
      toast.error((err as Error).message);
    } finally {
      setGuardando(false);
    }
  }

  // CV-156: el mismo estilo que "Nuevo contacto" (ventana-crear.tsx)
  return (
    <VentanaCrear
      open={open}
      onOpenChange={onOpenChange}
      icono={Target}
      titulo={`${mayuscula(textos.oportunidad)} nueva`}
      descripcion={inmo ? 'Registrá qué propiedad busca la persona y cómo seguir la consulta.' : 'Registrá lo que necesita el cliente y dejá listo el próximo paso.'}
      onGuardar={crear}
      guardando={guardando}
      textoGuardando="Creando…"
      textoBoton={`Crear ${textos.oportunidad}`}
      deshabilitado={!titulo.trim() || (!!nuevo && !nuevo.name.trim())}
      error={error}
      data-nueva-oportunidad
    >
      <TituloGrande
        id="nueva-titulo"
        etiqueta={inmo ? 'Qué busca' : 'Qué necesita el cliente'}
        icono={Target}
        valor={titulo}
        onCambio={setTitulo}
        placeholder={inmo ? 'Qué busca' : '¿Qué necesita?'}
        maxLength={200}
        ayuda={inmo ? 'Ej: un departamento de 3 ambientes. Lo demás se completa en la ficha.' : 'Ej: una web para su negocio. Lo demás se completa en la ficha.'}
      />

      <Campo label="Cliente" opcional>
        {elegido ? (
          <div className="flex items-center gap-3 rounded-xl border border-borde-suave bg-panel px-3 py-2">
            <Avatar nombre={elegido.name} className="size-8" />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate text-sm font-medium">{elegido.name}</span>
              <span className="truncate text-2xs text-ink-soft">{[telefono(elegido.phone), elegido.company].filter(Boolean).join(' · ')}</span>
            </span>
            <button type="button" onClick={() => setElegido(null)} className="flex size-9 shrink-0 items-center justify-center rounded-full text-ink-soft hover:bg-paper-2" aria-label="Elegir otro contacto">
              <X className="size-4" />
            </button>
          </div>
        ) : nuevo ? (
          <div className="flex flex-col gap-2">
            <div className="grid gap-2 sm:grid-cols-2">
              <input value={nuevo.name} onChange={(e) => setNuevo({ ...nuevo, name: e.target.value })} placeholder="Nombre" aria-label="Nombre del contacto nuevo" autoComplete="off" className={CLASE_CAMPO} />
              <input value={nuevo.phone} onChange={(e) => setNuevo({ ...nuevo, phone: e.target.value })} placeholder="WhatsApp (ej: 249 400-0123)" inputMode="tel" aria-label="WhatsApp" autoComplete="off" className={CLASE_CAMPO} />
            </div>
            <button type="button" onClick={() => setNuevo(null)} className="self-start text-2xs text-ink-soft hover:text-ink">
              Buscar uno que ya existe
            </button>
          </div>
        ) : (
          <>
            <div className="flex gap-2">
              <label className="relative block min-w-0 flex-1">
                <span className="sr-only">Buscar contacto</span>
                <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-faint" />
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por nombre, negocio o número" autoComplete="off" className={cn(CLASE_CAMPO, 'ps-9')} />
              </label>
              <Button type="button" variant="outline" onClick={() => setNuevo({ name: q, phone: '' })} className="h-10 shrink-0 gap-1.5 rounded-xl">
                <UserPlus className="size-4" /> <span className="hidden sm:inline">Nuevo</span>
                <span className="sr-only sm:hidden">Crear un contacto nuevo</span>
              </Button>
            </div>
            {contactos === null && <p className="text-2xs text-ink-soft" role="status">Cargando contactos…</p>}
            {errorContactos && <button type="button" className="text-left text-2sm text-rojo underline" onClick={() => { setErrorContactos(false); setContactos(null); contactsApi.paraElegir().then(setContactos).catch(() => { setErrorContactos(true); setContactos([]); }); }}>No pudimos cargar los contactos. Reintentar</button>}
            {!errorContactos && contactos !== null && q.trim() && filtrados.length === 0 && <p className="text-2xs text-ink-soft">No encontramos coincidencias. Podés crearlo con “Nuevo”.</p>}
            {filtrados.length > 0 && (
              <ul className="flex max-h-40 flex-col overflow-y-auto rounded-xl border border-borde-suave p-1">
                {filtrados.map((c) => (
                  <li key={c.id}>
                    <button type="button" onClick={() => setElegido(c)} className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-paper-2">
                      <Avatar nombre={c.name} className="size-7" />
                      <span className="flex min-w-0 flex-col">
                        <span className="truncate text-sm">{c.name}</span>
                        <span className="truncate text-2xs text-ink-soft">{[telefono(c.phone), c.company].filter(Boolean).join(' · ')}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </Campo>

      <div className="grid gap-4 sm:grid-cols-2">
        <Campo label="Etapa">
          <Eleccion valor={etapa} onCambio={(v) => v && setEtapa(v)} etiqueta="Etapa" opciones={abiertas.map((e) => ({ valor: e.id, nombre: e.nombre }))} />
        </Campo>
        <Campo id="nueva-monto" label="Monto" opcional>
          <div className="flex gap-1.5">
            <Eleccion valor={moneda} onCambio={(v) => v && setMoneda(v)} etiqueta="Moneda" className="w-[84px] shrink-0" opciones={OPCIONES_MONEDA} />
            <input id="nueva-monto" inputMode="decimal" value={monto} onChange={(e) => setMonto(e.target.value)} placeholder="0" autoComplete="off" className={CLASE_CAMPO} />
          </div>
        </Campo>
      </div>

      {detalle && (
        <div className="grid gap-4 sm:grid-cols-2">
          <Campo id="nueva-paso" label="Próximo paso" onSacar={() => { setDetalle(false); setPaso(''); setCuandoPaso(''); }}>
            <input id="nueva-paso" autoFocus value={paso} onChange={(e) => setPaso(e.target.value)} placeholder={inmo ? 'Ej: Coordinar una visita' : 'Ej: Mandar el presupuesto'} autoComplete="off" className={CLASE_CAMPO} />
          </Campo>
          <Campo label="Cuándo" opcional>
            <ElegirFechaHora value={cuandoPaso} onChange={setCuandoPaso} />
          </Campo>
        </div>
      )}
      <Agregar opciones={detalle ? [] : [{ k: 'paso', nombre: 'Próximo paso', icono: CalendarCheck }]} onSumar={() => setDetalle(true)} />
    </VentanaCrear>
  );
}
