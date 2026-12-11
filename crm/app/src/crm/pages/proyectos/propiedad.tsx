/**
 * Datos de una propiedad (plantilla Inmobiliaria). Viven en rubro_data del
 * proyecto: tipo, operación, dirección, precio, ambientes, m² y los links de
 * los portales donde está publicada.
 */
import { useEffect, useState } from 'react';
import { PERIODOS_PRECIO, periodoDelPrecio, sufijoDelPeriodo } from '@/crm/lib/precio-propiedad';
import {
  INMOBILIARIA_OPERACIONES,
  INMOBILIARIA_TIPOS,
} from '@/crm/lib/rubro-helpers';
import { Copy, ExternalLink, Loader2, MapPin, Plus, Wand2, X } from '@/components/iconos';
import { toast } from 'sonner';
import {
  projectsApi,
  unfurlApi,
  type ApiProject,
  type ProjectRubroData,
} from '@/lib/crm-api';
import { leerNumero, monto, numeroParaEditar } from '@/lib/formato';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { useWorkspace } from '@/crm/hooks/use-workspace';
import { useWorkspaceFeatures } from '@/crm/hooks/use-workspace-features';
import { ApiError, asistenteApi } from '@/lib/crm-api';
import { Eleccion } from '@/components/halyon/eleccion';
import { MapaPropiedad } from './mapa';
import type { Moneda } from '@/lib/monedas';
import { OPCIONES_MONEDA } from '@/lib/monedas';

type Datos = ProjectRubroData & {
  precio?: number | null;
  moneda_precio?: Moneda;
};

const etiqueta = (lista: { value: string; label: string }[], v?: string) =>
  lista.find((x) => x.value === v)?.label ?? null;

/** "Departamento · Venta · USD 95.000" para tarjetas y listas. */
export function resumenPropiedad(p: ApiProject): string | null {
  const d = (p.rubro_data ?? {}) as Datos;
  const partes = [
    etiqueta(INMOBILIARIA_TIPOS, d.tipo),
    etiqueta(INMOBILIARIA_OPERACIONES, d.operacion),
    d.precio ? [monto(d.precio, d.moneda_precio ?? 'USD'), sufijoDelPeriodo(periodoDelPrecio(d.operacion, d.precio_por))].filter(Boolean).join(' ') : null,
  ].filter(Boolean);
  return partes.length ? partes.join(' · ') : null;
}

function Etiqueta({ children }: { children: React.ReactNode }) {
  return <span className="text-2xs font-medium text-ink-soft">{children}</span>;
}

/** Número que se guarda al salir del campo. */
function CampoNumero({
  nombre,
  valor,
  sufijo,
  deshabilitado,
  onGuardar,
}: {
  nombre: string;
  valor: number | null | undefined;
  sufijo?: string;
  deshabilitado: boolean;
  onGuardar: (v: number | null) => void;
}) {
  const [txt, setTxt] = useState(numeroParaEditar(valor));
  useEffect(() => {
    setTxt(numeroParaEditar(valor));
  }, [valor]);
  return (
    <label className="flex flex-col gap-1">
      <Etiqueta>{nombre}</Etiqueta>
      <div className="relative">
        <Input
          inputMode="decimal"
          value={txt}
          disabled={deshabilitado}
          onChange={(e) => setTxt(e.target.value.replace(/[^\d.,]/g, ''))}
          onBlur={() => {
            const n = leerNumero(txt);
            if (n !== null && !Number.isFinite(n)) {
              toast.error(`No entendimos "${txt}". Escribilo así: 1.250,5`);
              setTxt(numeroParaEditar(valor));
              return;
            }
            // Se muestra tal cual se va a guardar
            setTxt(numeroParaEditar(n));
            if (n !== (valor ?? null)) onGuardar(n);
          }}
          className="h-9 pr-9 tabular-nums"
        />
        {sufijo && (
          <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-2xs text-ink-faint">
            {sufijo}
          </span>
        )}
      </div>
    </label>
  );
}

type PropsBloque = {
  p: ApiProject;
  soloLectura: boolean;
  onCambio: (d: Datos) => void;
  /** Cuando la API devuelve la propiedad entera (por ejemplo, al buscar la ubicación). */
  onProyecto?: (p: ApiProject) => void;
};

/** Texto que se guarda al salir del campo (no en cada tecla). */
function useTexto(valor: string | undefined) {
  const [txt, setTxt] = useState(valor ?? '');
  useEffect(() => {
    setTxt(valor ?? '');
  }, [valor]);
  return [txt, setTxt] as const;
}

/** Tipo, operación, precio, ambientes, m² y detalles. */
export function DatosPropiedad({ p, soloLectura, onCambio }: PropsBloque) {
  const d = (p.rubro_data ?? {}) as Datos;
  const [detalles, setDetalles] = useTexto(d.amenities);
  const set = (cambio: Partial<Datos>) => onCambio({ ...d, ...cambio });

  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-3">
        <label className="flex flex-col gap-1">
          <Etiqueta>Tipo</Etiqueta>
          <Eleccion
            valor={d.tipo ?? null}
            deshabilitado={soloLectura}
            onCambio={(v) => set({ tipo: (v ?? undefined) as Datos['tipo'] })}
            etiqueta="Tipo"
            vacio="Elegí"
            opciones={INMOBILIARIA_TIPOS.map((t) => ({
              valor: t.value,
              nombre: t.label,
            }))}
          />
        </label>
        <label className="flex flex-col gap-1">
          <Etiqueta>Operación</Etiqueta>
          <Eleccion
            valor={d.operacion ?? null}
            deshabilitado={soloLectura}
            onCambio={(v) =>
              set({ operacion: (v ?? undefined) as Datos['operacion'] })
            }
            etiqueta="Operación"
            vacio="Elegí"
            opciones={INMOBILIARIA_OPERACIONES.map((o) => ({
              valor: o.value,
              nombre: o.label,
            }))}
          />
        </label>
      </div>

      <div className="grid grid-cols-[1fr_auto] gap-3">
        <CampoNumero
          nombre={d.operacion === 'venta' ? 'Precio de venta' : d.operacion === 'alquiler' ? 'Precio por mes' : 'Precio'}
          valor={d.precio}
          deshabilitado={soloLectura}
          onGuardar={(v) => set({ precio: v })}
        />
        <label className="flex flex-col gap-1">
          <Etiqueta>Moneda</Etiqueta>
          <Eleccion
            valor={d.moneda_precio ?? 'USD'}
            deshabilitado={soloLectura}
            onCambio={(v) => v && set({ moneda_precio: v })}
            etiqueta="Moneda"
            className="w-[120px]"
            opciones={OPCIONES_MONEDA}
          />
        </label>
      </div>

      {/* 09/10: en el temporario se elige si el precio es por noche, semana o mes ("/ mes" si no se toca) */}
      {d.operacion === 'alquiler_temporario' && (
        <label className="flex flex-col gap-1">
          <Etiqueta>El precio es</Etiqueta>
          <Eleccion
            valor={periodoDelPrecio(d.operacion, d.precio_por)}
            deshabilitado={soloLectura}
            onCambio={(v) => v && set({ precio_por: v })}
            etiqueta="El precio es"
            opciones={PERIODOS_PRECIO.map((x) => ({ valor: x.value, nombre: x.label }))}
          />
        </label>
      )}

      <div className="grid grid-cols-3 gap-3">
        <CampoNumero
          nombre="Ambientes"
          valor={d.ambientes}
          deshabilitado={soloLectura}
          onGuardar={(v) => set({ ambientes: v ?? undefined })}
        />
        <CampoNumero
          nombre="Dormitorios"
          valor={d.dormitorios}
          deshabilitado={soloLectura}
          onGuardar={(v) => set({ dormitorios: v ?? undefined })}
        />
        <CampoNumero
          nombre="Baños"
          valor={d.banos}
          deshabilitado={soloLectura}
          onGuardar={(v) => set({ banos: v ?? undefined })}
        />
        <CampoNumero
          nombre="Cubiertos"
          sufijo="m²"
          valor={d.m2_cubiertos}
          deshabilitado={soloLectura}
          onGuardar={(v) => set({ m2_cubiertos: v ?? undefined })}
        />
        <CampoNumero
          nombre="Totales"
          sufijo="m²"
          valor={d.m2_totales}
          deshabilitado={soloLectura}
          onGuardar={(v) => set({ m2_totales: v ?? undefined })}
        />
        <CampoNumero
          nombre="Cocheras"
          valor={d.cocheras}
          deshabilitado={soloLectura}
          onGuardar={(v) => set({ cocheras: v ?? undefined })}
        />
        <CampoNumero
          nombre="Antigüedad"
          sufijo="años"
          valor={d.antiguedad}
          deshabilitado={soloLectura}
          onGuardar={(v) => set({ antiguedad: v ?? undefined })}
        />
        <div className="col-span-2">
          <CampoNumero
            nombre="Expensas por mes"
            sufijo="$"
            valor={d.expensas}
            deshabilitado={soloLectura}
            onGuardar={(v) => set({ expensas: v ?? undefined })}
          />
        </div>
      </div>

      <label className="flex flex-col gap-1">
        <Etiqueta>Detalles</Etiqueta>
        <Input
          value={detalles}
          disabled={soloLectura}
          onChange={(e) => setDetalles(e.target.value)}
          onBlur={() =>
            detalles.trim() !== (d.amenities ?? '') &&
            set({ amenities: detalles.trim() || undefined })
          }
          placeholder="Ej: patio, parrilla, apto crédito"
          className="h-9"
        />
      </label>
    </div>
  );
}

/** Dirección, barrio, localidad, si el aviso muestra la dirección exacta, y el mapa. */
export function UbicacionPropiedad({ p, soloLectura, onCambio, onProyecto }: PropsBloque) {
  const d = (p.rubro_data ?? {}) as Datos;
  const [direccion, setDireccion] = useTexto(d.direccion);
  const [localidad, setLocalidad] = useTexto(d.localidad);
  const [barrio, setBarrio] = useTexto(d.barrio);
  const set = (cambio: Partial<Datos>) => onCambio({ ...d, ...cambio });
  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-[1.6fr_1fr]">
        <label className="flex flex-col gap-1">
          <Etiqueta>Dirección</Etiqueta>
          <Input
            value={direccion}
            disabled={soloLectura}
            onChange={(e) => setDireccion(e.target.value)}
            onBlur={() =>
              direccion.trim() !== (d.direccion ?? '') &&
              set({ direccion: direccion.trim() || undefined })
            }
            placeholder="Ej: San Martín 450, Centro"
            className="h-9"
          />
        </label>
        <label className="flex flex-col gap-1">
          <Etiqueta>Localidad</Etiqueta>
          <Input
            value={localidad}
            disabled={soloLectura}
            onChange={(e) => setLocalidad(e.target.value)}
            onBlur={() =>
              localidad.trim() !== (d.localidad ?? '') &&
              set({ localidad: localidad.trim() || undefined })
            }
            placeholder="Si no, la de tu empresa"
            className="h-9"
          />
        </label>
        <label className="flex flex-col gap-1 sm:col-span-2">
          <Etiqueta>Barrio</Etiqueta>
          <Input
            value={barrio}
            disabled={soloLectura}
            onChange={(e) => setBarrio(e.target.value)}
            onBlur={() =>
              barrio.trim() !== (d.barrio ?? '') &&
              set({ barrio: barrio.trim() || undefined })
            }
            placeholder="Ej: Centro. Es lo que se ve en el aviso si no mostrás la dirección exacta"
            className="h-9"
            data-barrio
          />
        </label>
      </div>
      <label className="flex items-center justify-between gap-3 text-sm">
        <span>
          Mostrar la dirección exacta en el aviso
          <span className="block text-2xs text-ink-soft">
            {d.direccion_exacta
              ? 'Se ve la dirección y el mapa marca el punto.'
              : 'Se ve el barrio y el mapa marca la zona. La dirección se la pasás al que consulta.'}
          </span>
        </span>
        <Switch
          checked={d.direccion_exacta === true}
          disabled={soloLectura}
          onCheckedChange={(v) => set({ direccion_exacta: v })}
          aria-label="Mostrar la dirección exacta en el aviso"
          data-direccion-exacta
        />
      </label>
      <MapaPropiedad p={p} />
      <QueHayCerca p={p} soloLectura={soloLectura} onProyecto={onProyecto} />
    </div>
  );
}

/** Lo que hay cerca (lo mismo que ve el aviso y que usa Pipo), o el botón para buscarlo. */
function QueHayCerca({ p, soloLectura, onProyecto }: { p: ApiProject; soloLectura: boolean; onProyecto?: (p: ApiProject) => void }) {
  const d = (p.rubro_data ?? {}) as Datos;
  const [buscando, setBuscando] = useState(false);
  if (!d.direccion?.trim()) return null;
  async function buscar() {
    setBuscando(true);
    try {
      const nuevo = await projectsApi.ubicar(p.id);
      onProyecto?.(nuevo);
      toast.success(nuevo.rubro_data?.cerca?.length ? 'Listo: encontramos lo que hay cerca' : 'Ubicada. No encontramos lugares cerca para mostrar.');
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBuscando(false);
    }
  }
  if (!d.cerca?.length && d.lat === undefined)
    return soloLectura ? null : (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <Button type="button" variant="outline" onClick={buscar} disabled={buscando} data-buscar-cerca>
          {buscando ? <Loader2 className="animate-spin" /> : <MapPin />} {buscando ? 'Buscando…' : 'Buscar lo que hay cerca'}
        </Button>
        <span className="text-2xs text-ink-soft">Escuelas, plazas, súper, salud y colectivos. Se ve en el aviso.</span>
      </div>
    );
  return (
    <div className="flex flex-col gap-1.5" data-que-hay-cerca>
      <span className="flex items-center justify-between gap-2">
        <Etiqueta>Qué hay cerca (se ve en el aviso)</Etiqueta>
        {!soloLectura && (
          <Button type="button" variant="ghost" size="sm" onClick={buscar} disabled={buscando}>
            {buscando ? 'Buscando…' : 'Buscar de nuevo'}
          </Button>
        )}
      </span>
      {d.cerca_destacado && <p className="text-2sm font-medium">{d.cerca_destacado}</p>}
      <ul className="flex flex-col">
        {(d.cerca ?? []).map((l, i) => (
          <li key={`${l.nombre}-${i}`} className="flex items-baseline justify-between gap-3 border-t border-line-soft py-1.5 text-2sm first:border-t-0">
            <span className="min-w-0 truncate">
              {l.nombre} <span className="text-ink-soft">· {l.detalle}</span>
            </span>
            {typeof l.metros === 'number' && (
              <span className="shrink-0 text-ink-soft tabular-nums">{l.metros >= 1000 ? `${(l.metros / 1000).toLocaleString('es-AR', { maximumFractionDigits: 1 })} km` : `${Math.round(l.metros / 10) * 10} m`}</span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * "Mostrar en mi página" y el link del aviso público. Sin tocar la casilla,
 * se ven las Publicadas; las vendidas, alquiladas o pausadas nunca.
 */
export function EnMiPagina({ p, soloLectura, onCambio, terminada }: PropsBloque & { terminada: boolean }) {
  const d = (p.rubro_data ?? {}) as Datos;
  const en = p.en_pagina ?? false;
  return (
    <div className="flex flex-col gap-3">
      <label className="flex items-center justify-between gap-3 text-sm">
        <span>
          Mostrar en mi página
          <span className="block text-2xs text-ink-soft">
            {terminada
              ? 'Vendida, alquilada o pausada: no se muestra.'
              : d.en_pagina === undefined
                ? 'Se muestra sola cuando está Publicada.'
                : en
                  ? 'Se ve en tu página y se puede compartir.'
                  : 'No se ve en tu página.'}
          </span>
        </span>
        <Switch
          checked={en}
          disabled={soloLectura || terminada}
          onCheckedChange={(v) => onCambio({ ...d, en_pagina: v })}
          aria-label="Mostrar en mi página"
          data-en-pagina
        />
      </label>
      {p.link_publico && (
        <div className="flex flex-wrap items-center gap-2">
          <code data-link-visible className="min-w-0 flex-1 basis-52 rounded-md bg-paper-2 px-2.5 py-1.5 font-mono text-2xs break-all select-all">
            {p.link_publico}
          </code>
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              navigator.clipboard
                .writeText(p.link_publico!)
                .then(() => toast.success('Link del aviso copiado'))
            }
            data-copiar-aviso
          >
            <Copy /> Copiar
          </Button>
          <Button size="sm" variant="ghost" asChild>
            <a href={p.link_publico} target="_blank" rel="noopener noreferrer">
              <ExternalLink /> Ver
            </a>
          </Button>
        </div>
      )}
    </div>
  );
}

/** La descripción del aviso, con el botón para que la escriba Pipo. */
export function DescripcionAviso({ p, soloLectura, onCambio }: PropsBloque) {
  const d = (p.rubro_data ?? {}) as Datos;
  const [descripcion, setDescripcion] = useTexto(d.descripcion);
  const set = (cambio: Partial<Datos>) => onCambio({ ...d, ...cambio });
  // P2 (Bloque 17): "Escribir con Pipo" arma la descripción del aviso con los datos (sin fotos generadas)
  const { hasAI } = useWorkspaceFeatures();
  const { permisos } = useWorkspace();
  const conPipo = !soloLectura && hasAI && permisos.asistente;
  const [escribiendo, setEscribiendo] = useState(false);
  async function escribirConPipo() {
    setEscribiendo(true);
    try {
      const texto = await asistenteApi.escribir({
        tipo: 'propiedad',
        datos: {
          nombre: p.name,
          tipo: d.tipo ?? null,
          operacion: d.operacion ?? null,
          // Si el aviso no muestra la dirección exacta, la descripción tampoco
          direccion: d.direccion_exacta ? (d.direccion ?? null) : null,
          barrio: d.barrio ?? null,
          localidad: d.localidad ?? null,
          cerca: [d.cerca_destacado, ...(d.cerca ?? []).map((l) => `${l.nombre} (${l.detalle}, a ${l.metros} m)`)].filter(Boolean).join('; ').slice(0, 1500) || null,
          ambientes: d.ambientes ?? null,
          dormitorios: d.dormitorios ?? null,
          banos: d.banos ?? null,
          cocheras: d.cocheras ?? null,
          m2_cubiertos: d.m2_cubiertos ?? null,
          m2_totales: d.m2_totales ?? null,
          antiguedad: d.antiguedad ?? null,
          expensas: d.expensas ?? null,
          precio: d.precio ?? null,
          moneda_precio: d.moneda_precio ?? null,
          precio_por: d.precio_por ?? null,
          amenities: d.amenities ?? null,
          descripcion: descripcion.trim() || null,
        },
      });
      setDescripcion(texto);
      set({ descripcion: texto });
      toast.success('Pipo escribió la descripción y quedó guardada. Revisala y cambiala si hace falta.');
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : 'Pipo no pudo escribirla. Probá de nuevo.');
    } finally {
      setEscribiendo(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      {conPipo && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <Button type="button" variant="outline" onClick={escribirConPipo} disabled={escribiendo} data-escribir-pipo>
            {escribiendo ? <Loader2 className="animate-spin" /> : <Wand2 />}
            {escribiendo
              ? 'Pipo está escribiendo…'
              : descripcion.trim()
                ? 'Mejorar la descripción con Pipo'
                : 'Escribir la descripción con Pipo'}
          </Button>
          <span className="text-2xs text-ink-soft">
            Usa los datos que cargaste y lo que hay cerca. Después la revisás y la cambiás.
          </span>
        </div>
      )}
      <Textarea
        value={descripcion}
        disabled={soloLectura}
        rows={5}
        onChange={(e) => setDescripcion(e.target.value)}
        onBlur={() => descripcion.trim() !== (d.descripcion ?? '') && set({ descripcion: descripcion.trim() || undefined })}
        placeholder="Lo que va en el aviso y en el link para mandar"
        aria-label="Descripción del aviso"
        data-descripcion-aviso
      />
    </div>
  );
}

/** Los portales donde está publicada (Zonaprop, Argenprop…). */
export function PortalesPropiedad({ p, soloLectura, onCambio }: PropsBloque) {
  const d = (p.rubro_data ?? {}) as Datos;
  return (
    <Publicaciones
      items={d.external_listings ?? []}
      soloLectura={soloLectura}
      onCambio={(external_listings) => onCambio({ ...d, external_listings })}
    />
  );
}

/** Links a los portales donde está publicada (Zonaprop, Argenprop…). */
function Publicaciones({
  items,
  soloLectura,
  onCambio,
}: {
  items: NonNullable<ProjectRubroData['external_listings']>;
  soloLectura: boolean;
  onCambio: (items: NonNullable<ProjectRubroData['external_listings']>) => void;
}) {
  const [url, setUrl] = useState('');
  const [buscando, setBuscando] = useState(false);

  async function agregar() {
    const limpio = url.trim();
    if (!limpio) return;
    if (!/^https?:\/\//i.test(limpio)) {
      toast.error('Pegá el link completo, que empiece con https://');
      return;
    }
    if (items.some((i) => i.url === limpio)) {
      toast.info('Ese link ya está');
      return;
    }
    setBuscando(true);
    try {
      const v = await unfurlApi.fetch(limpio);
      onCambio([...items, { ...v, url: limpio }]);
    } catch {
      // Sin vista previa igual se guarda el link
      onCambio([...items, { url: limpio }]);
    } finally {
      setUrl('');
      setBuscando(false);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      {items.length > 0 && (
        <ul className="flex flex-col gap-1.5">
          {items.map((i) => {
            let sitio = i.siteName;
            try {
              sitio ||= new URL(i.url).hostname.replace(/^www\./, '');
            } catch {
              sitio ||= i.url;
            }
            return (
              <li
                key={i.url}
                className="group flex items-center gap-2 rounded-md border border-line-soft px-3 py-2"
              >
                <a
                  href={i.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex min-w-0 flex-1 flex-col hover:underline"
                >
                  <span className="text-2sm font-medium">{sitio}</span>
                  {i.title && (
                    <span className="truncate text-2xs text-ink-soft">
                      {i.title}
                    </span>
                  )}
                </a>
                <ExternalLink className="size-3.5 shrink-0 text-ink-faint" />
                {!soloLectura && (
                  <button
                    type="button"
                    onClick={() =>
                      onCambio(items.filter((x) => x.url !== i.url))
                    }
                    className="rounded p-1 text-ink-faint opacity-0 group-hover:opacity-100 hover:text-rojo focus:opacity-100"
                    aria-label={`Sacar ${sitio}`}
                  >
                    <X className="size-3.5" />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {!soloLectura && (
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            agregar();
          }}
        >
          <Input
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="Pegá el link de Zonaprop, Argenprop…"
            className="h-9"
            aria-label="Link de la publicación"
          />
          <Button
            type="submit"
            size="icon"
            variant="outline"
            disabled={!url.trim() || buscando}
            aria-label="Agregar link"
          >
            {buscando ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Plus className="size-4" />
            )}
          </Button>
        </form>
      )}
    </div>
  );
}
