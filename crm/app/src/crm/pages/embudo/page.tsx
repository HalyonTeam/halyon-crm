import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BotonConfigurar } from '@/crm/pages/configurar-seccion';
import { useWorkspace } from '@/crm/hooks/use-workspace';
import { useWorkspaceFeatures } from '@/crm/hooks/use-workspace-features';
import { etapaDeCita, etapaPorId, etapasDe, SEMAFORO, tieneCitaPorVenir, type Etapa } from '@/crm/lib/embudo';
import { ReunionForm, type PropiedadParaVisita } from '@/crm/components/reunion-form';
import { Columna, DIAS_CERRADAS, FilaCerrada, Filtrar, SelectorResponsable, type EstadoFiltros, type FiltroResponsable } from './partes';
import { useExchangeRate } from '@/crm/lib/exchange-rate';
import { esInmobiliaria, mayuscula, useTextos } from '@/crm/lib/rubro';
import { useEquipo } from '@/crm/pages/conversaciones/panel-lateral';
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import { Columns3, List, Plus, Search, X } from '@/components/iconos';
import { useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { preguntar } from '@/lib/preguntar';
import {
  iaTodosApi,
  leadsApi,
  projectsApi,
  type ApiLead,
  type Semaforo,
} from '@/lib/crm-api';
import { cuando, monto } from '@/lib/formato';
import { useEsCompu } from '@/lib/pantalla';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { EtapaChip, SemaforoPunto } from '@/components/halyon/embudo';
import { Vacio } from '@/components/halyon/piezas';
import { Segmentado } from '@/components/halyon/pestanas';
import { CerrarDialog, type Cierre } from './cerrar';
import { FichaOportunidadSheet } from './ficha';
import { HojaOportunidad } from './hoja';
import { NuevaOportunidad } from './nueva';
import { ContenidoTarjeta, Tarjeta, type AccionesTarjeta } from './tarjeta';
import { enPesos, estadoPaso, frio, ordenar } from './util';
import { tituloDePagina } from '@/lib/marca';
import { EmbudoArmado } from './embudo-armado';
import { useAlCambiar } from '@/lib/tiempo-real';

const CLAVE_VISTA = 'halyon:embudo-vista';

function leerVista(): 'tablero' | 'lista' {
  try {
    return localStorage.getItem(CLAVE_VISTA) === 'lista' ? 'lista' : 'tablero';
  } catch {
    return 'tablero';
  }
}


// ─── Lista ───────────────────────────────────────────────────────────────────

function Lista({
  leads,
  etapas,
  onAbrir,
}: {
  leads: ApiLead[];
  etapas: Etapa[];
  onAbrir: (id: string) => void;
}) {
  const textos = useTextos();
  if (!leads.length)
    return (
      <Vacio
        titulo={`No hay ${textos.oportunidades.toLowerCase()} con ese filtro`}
      />
    );
  return (
    <div className="overflow-x-auto rounded-2xl border border-borde-suave bg-panel shadow-apoyado">
      <table className="w-full min-w-[760px] text-left text-sm">
        <thead className="border-b border-line-soft text-2xs text-ink-soft">
          <tr>
            <th className="px-4 py-2.5 font-medium">
              {mayuscula(textos.oportunidad)}
            </th>
            <th className="px-3 py-2.5 font-medium">Etapa</th>
            <th className="px-3 py-2.5 font-medium">Próximo paso</th>
            <th className="px-3 py-2.5 text-right font-medium">Monto</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line-soft">
          {leads.map((l) => {
            const paso = estadoPaso(l);
            const e = etapaPorId(l.stage, etapas);
            return (
              <tr
                key={l.id}
                onClick={() => onAbrir(l.id)}
                className="cursor-pointer hover:bg-paper-2"
              >
                <td className="px-4 py-3">
                  <div className="flex items-center gap-2.5">
                    <SemaforoPunto valor={l.semaforo} />
                    <div className="min-w-0">
                      <p className="truncate font-medium">{l.title}</p>
                      <p className="truncate text-2xs text-ink-soft">
                        {[l.contact?.name, l.company || l.contact?.company]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    </div>
                  </div>
                </td>
                <td className="px-3 py-3">
                  <EtapaChip etapa={l.stage} etapas={etapas} />
                </td>
                <td
                  className={cn(
                    'px-3 py-3 text-2sm',
                    e.tipo === 'abierta' && paso === 'atrasado'
                      ? 'text-rojo'
                      : e.tipo === 'abierta' && paso === 'falta'
                        ? 'text-ambar'
                        : 'text-ink-soft',
                  )}
                >
                  {e.tipo !== 'abierta'
                    ? (l.motivo_descarte ?? '')
                    : paso === 'falta'
                      ? 'Sin próximo paso'
                      : `${l.proxima_accion}${l.proxima_accion_at ? ` · ${cuando(l.proxima_accion_at)}` : ''}`}
                </td>
                <td className="px-3 py-3 text-right tabular-nums">
                  {l.monto != null ? monto(l.monto, l.moneda ?? 'ARS') : ''}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// ─── Página ──────────────────────────────────────────────────────────────────

export function EmbudoPage() {
  const { workspace, role, me } = useWorkspace();
  const { hasSales } = useWorkspaceFeatures();
  const textos = useTextos();
  const inmobiliaria = esInmobiliaria(workspace);
  const soloLectura = role === 'viewer';
  const etapas = etapasDe(workspace);
  const abiertas = etapas.filter((e) => e.tipo === 'abierta');
  const cerradas = etapas.filter((e) => e.tipo !== 'abierta');
  const [params, setParams] = useSearchParams();
  const abierta = params.get('oportunidad');
  const cotizacion = useExchangeRate();
  const dolar = cotizacion?.venta ?? null;
  const equipo = useEquipo();
  const [leads, setLeads] = useState<ApiLead[] | null>(null);
  const [q, setQ] = useState('');
  // 14/10: desde Hoy, ?responsable=mio (lo tuyo y lo sin asignar, como "Lo mío")
  const [responsable, setResponsable] = useState<FiltroResponsable>(() => (params.get('responsable') === 'mio' ? 'mio' : 'todos'));
  // "Para poner al día", "Para recuperar" (V3, Bloque 11: las de Hoy) y el semáforo, adentro de "Filtrar"
  // ?recuperar=1 (desde "Qué revisar" en Reportes) abre con ese filtro
  // ?poner=1 (desde "Sin seguimiento" de Hoy) abre con "Para poner al día"
  const [filtros, setFiltros] = useState<EstadoFiltros>(() => ({ aPoner: params.get('poner') === '1', recuperar: params.get('recuperar') === '1', semaforo: null }));
  const { aPoner, recuperar, semaforo } = filtros;
  const [idsRecuperar, setIdsRecuperar] = useState<Set<string> | null>(null);
  useEffect(() => {
    if (idsRecuperar) return;
    iaTodosApi
      .recuperar(true)
      .then((r) => setIdsRecuperar(new Set(r.ids ?? r.grupos.flatMap((g) => g.oportunidades.map((o) => o.id)))))
      .catch(() => setIdsRecuperar(new Set()));
  }, [recuperar, idsRecuperar]);
  const [vista, setVista] = useState(leerVista);
  const [etapaMovil, setEtapaMovil] = useState<string | null>(null);
  // CV-145: el buscador abre "nueva oportunidad" con ?nueva=1
  const [nueva, setNueva] = useState<{ etapa?: string } | null>(() => (params.get('nueva') === '1' ? {} : null));
  // También si ya estaba en el Embudo (la pantalla no se vuelve a armar): abre y saca el ?nueva de la dirección
  useEffect(() => {
    if (params.get('nueva') !== '1') return;
    setNueva({});
    const p = new URLSearchParams(params);
    p.delete('nueva');
    setParams(p, { replace: true });
  }, [params, setParams]);
  // I3: al pasar a "Visita agendada" sin una visita por venir, se abre el formulario para agendarla
  const [visita, setVisita] = useState<{ lead: ApiLead; propiedades: PropiedadParaVisita[] } | null>(null);
  // Para que la ficha abierta muestre la visita recién agendada
  const [versionFicha, setVersionFicha] = useState(0);
  // Celular: tocar una tarjeta abre la hoja chica (maqueta); la ficha, desde ahí
  const [hoja, setHoja] = useState<string | null>(null);
  const [arrastrando, setArrastrando] = useState<ApiLead | null>(null);
  const [cierre, setCierre] = useState<{ lead: ApiLead; etapa: Etapa } | null>(
    null,
  );
  const esCompu = useEsCompu();
  // Si hay más etapas de las que entran, el borde derecho se esfuma (se ve que hay más)
  const tablero = useRef<HTMLDivElement>(null);
  const [hayMas, setHayMas] = useState(false);
  const medirTablero = useCallback(() => {
    const t = tablero.current;
    setHayMas(!!t && t.scrollWidth - t.clientWidth - t.scrollLeft > 4);
  }, []);
  useEffect(() => {
    const t = tablero.current;
    if (!t) return;
    medirTablero();
    const ro = new ResizeObserver(medirTablero);
    ro.observe(t);
    return () => ro.disconnect();
  }, [medirTablero, leads, vista, esCompu]);
  const sensores = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
  );

  const cargar = useCallback(async () => {
    try {
      setLeads(await leadsApi.list());
    } catch (e) {
      toast.error(`No pudimos traer el embudo: ${(e as Error).message}`);
      setLeads((x) => x ?? []);
    }
  }, []);

  useEffect(() => {
    document.title = tituloDePagina(`${textos.embudo}`);
    cargar();
    const t = setInterval(
      () => document.visibilityState === 'visible' && cargar(),
      30_000,
    );
    return () => clearInterval(t);
  }, [cargar, textos.embudo]);
  // CV-30: lo que cambia se ve al instante (con el canal andando)
  useAlCambiar(['ventas'], () => cargar());

  useEffect(() => {
    try {
      localStorage.setItem(CLAVE_VISTA, vista);
    } catch {
      /* sin almacenamiento */
    }
  }, [vista]);

  const filtrados = useMemo(() => {
    const t = q.trim().toLowerCase();
    const etapasDelEmbudo = etapasDe(workspace);
    const quietaEn = (l: ApiLead) => {
      const e = etapasDelEmbudo.find((x) => x.id === l.stage);
      return !!e && frio(l, e).frio;
    };
    const limite = Date.now() - DIAS_CERRADAS * 86_400_000;
    return (leads ?? []).filter((l) => {
      if (l.cerrada_at && new Date(l.cerrada_at).getTime() < limite)
        return false;
      if (responsable === 'yo' ? l.assigned_to !== me?.id : responsable === 'mio' ? !!l.assigned_to && l.assigned_to !== me?.id : responsable === 'sin' ? !!l.assigned_to : responsable !== 'todos' && l.assigned_to !== responsable) return false;
      if (
        semaforo === 'sin' ? !!l.semaforo : semaforo && l.semaforo !== semaforo
      )
        return false;
      // En inmobiliaria también las quietas (lo mismo que cuenta "Sin seguimiento" en Hoy)
      if (aPoner && (l.cerrada_at || (estadoPaso(l) === 'ok' && !(inmobiliaria && quietaEn(l))))) return false;
      if (recuperar && !idsRecuperar?.has(l.id)) return false;
      if (!t) return true;
      const quien = equipo.find((m) => m.id === l.assigned_to);
      return [
        l.title,
        l.company,
        l.contact?.name,
        l.contact?.company,
        l.contact?.phone,
        quien?.name,
      ].some((x) => x?.toLowerCase().includes(t));
    });
  }, [leads, q, responsable, semaforo, aPoner, me, recuperar, idsRecuperar, equipo, inmobiliaria, workspace]);

  const porEtapa = useMemo(() => {
    const m = new Map<string, ApiLead[]>(etapas.map((e) => [e.id, []]));
    for (const l of filtrados) {
      const e = etapaPorId(l.stage, etapas);
      if (!m.has(e.id)) m.set(e.id, []);
      m.get(e.id)!.push(l);
    }
    for (const lista of m.values()) lista.sort(ordenar);
    return m;
  }, [filtrados, etapas]);

  const enJuego = filtrados.filter((l) => !l.cerrada_at);
  const totalEnJuego = enJuego.reduce((s, l) => s + enPesos(l, dolar), 0);
  const sinPaso = enJuego.filter((l) => estadoPaso(l) !== 'ok').length;

  function abrir(id: string | null) {
    const p = new URLSearchParams(params);
    if (id) p.set('oportunidad', id);
    else p.delete('oportunidad');
    setParams(p, { replace: !!abierta && !!id });
  }

  function reemplazar(l: ApiLead) {
    setLeads((xs) =>
      xs ? xs.map((x) => (x.id === l.id ? { ...x, ...l } : x)) : xs,
    );
  }

  async function mover(l: ApiLead, destino: string) {
    if (destino === l.stage) return;
    const e = etapaPorId(destino, etapas);
    if (e.tipo !== 'abierta') {
      setCierre({ lead: l, etapa: e });
      return;
    }
    const antes = l.stage;
    reemplazar({
      ...l,
      stage: destino,
      etapa_cambiada_at: new Date().toISOString(),
      cerrada_at: null,
    });
    try {
      reemplazar(await leadsApi.updateStage(l.id, destino));
      toast.success(`${l.title} pasó a ${e.nombre}`);
    } catch (err) {
      reemplazar({ ...l, stage: antes });
      toast.error((err as Error).message);
      return;
    }
    // I3: en la inmobiliaria, "Visita agendada" sin una visita por venir abre el formulario
    if (inmobiliaria && etapaDeCita(etapas)?.id === destino) {
      try {
        const f = await leadsApi.get(l.id);
        if (!tieneCitaPorVenir(f.reuniones)) setVisita({ lead: { ...l, stage: destino }, propiedades: (f.propiedades ?? []).map((p) => ({ id: p.id, nombre: p.nombre })) });
      } catch {
        /* sin la ficha, no se ofrece: se agenda desde la ficha */
      }
    }
  }

  async function cambiarSemaforo(l: ApiLead, s: Semaforo | null) {
    const antes = l.semaforo;
    reemplazar({ ...l, semaforo: s });
    try {
      reemplazar(await leadsApi.update(l.id, { semaforo: s }));
      toast.success(
        s
          ? `${l.title}: ${SEMAFORO[s].corto.toLowerCase()}`
          : `${l.title}: sin semáforo`,
      );
    } catch (err) {
      reemplazar({ ...l, semaforo: antes });
      toast.error((err as Error).message);
    }
  }

  const acciones: AccionesTarjeta | undefined = soloLectura
    ? undefined
    : { etapas, onMover: mover, onSemaforo: cambiarSemaforo };

  async function confirmarCierre(c: Cierre) {
    if (!cierre) return;
    const { lead: l, etapa: e } = cierre;
    try {
      const nuevo = await leadsApi.update(l.id, {
        stage: e.id,
        ...(e.tipo === 'perdida' ? { motivo_descarte: c.motivo } : {}),
        ...(e.tipo === 'ganada' && c.monto !== undefined
          ? { monto: c.monto, moneda: c.moneda }
          : {}),
      });
      reemplazar(nuevo);
      setCierre(null);
      if (e.tipo === 'ganada' && c.crearProyecto) {
        try {
          await projectsApi.create({ name: l.title, lead_id: l.id });
          toast.success(
            `¡${mayuscula(textos.venta)} cerrada! Creamos el ${textos.proyecto} para seguir la entrega.`,
            {
              action: {
                label: `Ver ${textos.proyectos.toLowerCase()}`,
                onClick: () => (window.location.href = '/crm/proyectos'),
              },
            },
          );
        } catch {
          toast.success(
            `¡${mayuscula(textos.venta)} cerrada! (No pudimos crear el ${textos.proyecto}; crealo desde ${textos.proyectos}).`,
          );
        }
      } else {
        toast.success(
          e.tipo === 'ganada'
            ? `¡${mayuscula(textos.venta)} cerrada!`
            : `${mayuscula(textos.oportunidad)} descartada. Si vuelve a escribir, la podés reabrir.`,
        );
      }
    } catch (err) {
      toast.error((err as Error).message);
    }
  }

  function alSoltar(ev: DragEndEvent) {
    setArrastrando(null);
    const l = leads?.find((x) => x.id === ev.active.id);
    if (!l || !ev.over) return;
    mover(l, String(ev.over.id));
  }

  const etapaActivaMovil = etapaMovil ?? abiertas[0]?.id ?? null;
  const totalDe = (id: string) => (porEtapa.get(id) ?? []).reduce((s, l) => s + enPesos(l, dolar), 0);
  const nombreOportunidades = (n: number) => (n === 1 ? textos.oportunidad : textos.oportunidades.toLowerCase());
  const filtrar = (
    <Filtrar
      filtros={filtros}
      onCambio={setFiltros}
      cuantosAPoner={sinPaso}
      cuantosRecuperar={idsRecuperar?.size ?? null}
      esCompu={esCompu}
      responsable={esCompu ? undefined : { valor: responsable, onCambio: setResponsable, equipo, yo: me?.id }}
    />
  );

  return (
    <div className="container-fluid flex flex-col gap-5 pt-5 pb-8 lg:gap-6 lg:pt-8">
      {/* CV-143: la primera vez, "Pipo armó este embudo" */}
      <EmbudoArmado />
      <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-4 border-b border-line pb-5">
        <h1 className="sr-only">{textos.embudo}</h1>
        <div className="flex min-w-0 flex-wrap items-center gap-x-5 gap-y-3" data-resumen-embudo>
          {leads ? <>
            <div className="flex items-center gap-3">
              <strong className="text-[2.5rem] leading-none font-semibold tracking-[-0.03em] text-ink tabular-nums">{enJuego.length}</strong>
              <span className="text-sm leading-snug text-ink-soft">{nombreOportunidades(enJuego.length)}<br />{enJuego.length === 1 ? 'abierta' : 'abiertas'}</span>
            </div>
            {totalEnJuego > 0 && <div className="border-l border-line ps-5"><p className="text-xl leading-tight font-semibold tracking-[-0.02em] text-ink tabular-nums">{monto(totalEnJuego)}</p><p className="mt-1 text-2xs text-ink-soft">en juego</p></div>}
          </> : <p className="text-sm text-ink-soft">Cargando…</p>}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {!soloLectura && <Button onClick={() => setNueva({})}><Plus /> {mayuscula(textos.oportunidad)}</Button>}
          <span className="contents lg:hidden"><BotonConfigurar seccion="embudo" soloIcono /></span>
          <span className="hidden lg:contents"><BotonConfigurar seccion="embudo" /></span>
        </div>
      </header>

      {/* Buscar, responsable, filtrar y la vista */}
      <div className="flex items-center gap-2 lg:gap-3">
        <label className="relative min-w-0 flex-1 lg:max-w-[34rem]">
          <span className="sr-only">Buscar {textos.oportunidades.toLowerCase()}</span>
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-faint" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={esCompu ? `Buscar ${textos.oportunidades.toLowerCase()}, clientes o responsables…` : `Buscar ${textos.oportunidades.toLowerCase()}…`}
            className="h-9 w-full rounded-full border border-transparent bg-caja-2 transition-colors hover:bg-presionado/70 focus:bg-panel ps-9 pe-8 text-sm placeholder:text-ink-faint focus:border-borde-fuerte focus:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/30 lg:h-8"
          />
          {q && (
            <button
              type="button"
              onClick={() => setQ('')}
              className="absolute top-1/2 right-1.5 flex size-6 -translate-y-1/2 items-center justify-center rounded text-ink-soft hover:bg-paper-2 after:absolute after:top-1/2 after:left-1/2 after:size-11 after:-translate-1/2 after:content-['']"
              aria-label="Borrar búsqueda"
            >
              <X className="size-3.5" />
            </button>
          )}
        </label>
        {esCompu && <SelectorResponsable valor={responsable} onCambio={setResponsable} equipo={equipo} yo={me?.id} className="w-60" />}
        {filtrar}
        {esCompu && (
          <Segmentado
            etiqueta="Vista"
            className="ms-auto self-center"
            opciones={[
              { id: 'tablero', nombre: 'Tablero', icono: Columns3 },
              { id: 'lista', nombre: 'Lista', icono: List },
            ]}
            actual={vista}
            onCambio={setVista}
          />
        )}
      </div>

      {!leads ? (
        <div className="flex gap-4">
          {Array.from({ length: esCompu ? 4 : 2 }).map((_, i) => (
            <Skeleton key={i} className="h-64 flex-1 rounded-xl" />
          ))}
        </div>
      ) : leads.length === 0 ? (
        <Vacio
          titulo={`Todavía no hay ${textos.oportunidades.toLowerCase()}`}
          texto={
            inmobiliaria
              ? 'Cada persona que pregunta por una propiedad, quiere vender o pide una tasación es una consulta. Cargala y seguila hasta cerrar la operación. El agente de WhatsApp también las crea solo.'
              : hasSales
                ? 'Cuando alguien quiere algo concreto (una web, un catálogo, una tienda), creá una oportunidad y seguila hasta cerrarla. El agente de WhatsApp también las crea solo.'
                : 'Creá una oportunidad para seguir cada venta.'
          }
          accion={!soloLectura && <Button onClick={() => setNueva({})}>Crear la primera</Button>}
        />
      ) : !esCompu ? (
        /* Celular: una etapa por vez, con sus pestañas; Ganadas y Perdidas, abajo */
        <div className="flex flex-col gap-3">
          <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" role="tablist" aria-label="Etapas">
            {abiertas.map((e) => (
              <button
                key={e.id}
                type="button"
                role="tab"
                aria-selected={etapaActivaMovil === e.id}
                onClick={() => setEtapaMovil(e.id)}
                className={cn(
                  'inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-2sm font-medium whitespace-nowrap transition-colors lg:h-7',
                  etapaActivaMovil === e.id ? 'pastilla-elegida' : 'bg-paper-2 text-ink-soft hover:text-ink',
                )}
              >
                {e.nombre}
                <span className="font-normal tabular-nums opacity-70">{porEtapa.get(e.id)?.length ?? 0}</span>
              </button>
            ))}
          </div>
          {etapaActivaMovil && (
            <div className="flex flex-col gap-3">
              {(porEtapa.get(etapaActivaMovil) ?? []).map((l) => (
                <Tarjeta
                  key={l.id}
                  l={l}
                  etapa={etapaPorId(etapaActivaMovil, etapas)}
                  responsable={equipo.find((m) => m.id === l.assigned_to)}
                  onAbrir={setHoja}
                  arrastrable={false}
                  acciones={acciones}
                />
              ))}
              {!(porEtapa.get(etapaActivaMovil) ?? []).length && (
                <Vacio compacto titulo={`No hay ${textos.oportunidades.toLowerCase()} en esta etapa`} />
              )}
            </div>
          )}
          <div className="mt-1 flex flex-col gap-2.5">
            {cerradas.map((e) => (
              <FilaCerrada key={e.id} etapa={e} leads={porEtapa.get(e.id) ?? []} total={totalDe(e.id)} equipo={equipo} onAbrir={abrir} soloLectura={soloLectura} acciones={acciones} celular />
            ))}
          </div>
        </div>
      ) : vista === 'lista' ? (
        <Lista leads={[...filtrados].sort(ordenar)} etapas={etapas} onAbrir={abrir} />
      ) : (
        <DndContext
          sensors={sensores}
          onDragStart={(ev) => setArrastrando(leads.find((l) => l.id === ev.active.id) ?? null)}
          onDragCancel={() => setArrastrando(null)}
          onDragEnd={alSoltar}
        >
          {/* Las etapas abiertas en columnas, sin caja, separadas por una línea fina */}
          <div
            ref={tablero}
            onScroll={medirTablero}
            className={cn('-mx-4 flex gap-3 overflow-x-auto px-4 pb-2 lg:-mx-6 lg:px-6', hayMas && '[mask-image:linear-gradient(to_right,#000_calc(100%-48px),transparent)]')}
          >
            {abiertas.map((e) => (
              <Columna
                key={e.id}
                etapa={e}
                leads={porEtapa.get(e.id) ?? []}
                total={totalDe(e.id)}
                equipo={equipo}
                onAbrir={abrir}
                onNueva={() => setNueva({ etapa: e.id })}
                soloLectura={soloLectura}
                acciones={acciones}
              />
            ))}
          </div>
          {/* Ganadas y Perdidas, plegadas (se puede soltar una tarjeta encima para cerrarla) */}
          <div className="mt-3 flex flex-wrap items-start gap-3">
            {cerradas.map((e) => (
              <FilaCerrada key={e.id} etapa={e} leads={porEtapa.get(e.id) ?? []} total={totalDe(e.id)} equipo={equipo} onAbrir={abrir} soloLectura={soloLectura} acciones={acciones} />
            ))}
          </div>
          <DragOverlay dropAnimation={null}>
            {arrastrando && (
              <div className="w-[272px] rotate-2 rounded-xl border border-line-strong bg-sheet px-3.5 py-3 shadow-pop">
                <ContenidoTarjeta
                  l={arrastrando}
                  etapa={etapaPorId(arrastrando.stage, etapas)}
                  responsable={equipo.find((m) => m.id === arrastrando.assigned_to)}
                />
              </div>
            )}
          </DragOverlay>
        </DndContext>
      )}
      <HojaOportunidad
        lead={hoja ? (leads?.find((l) => l.id === hoja) ?? null) : null}
        onCerrar={() => setHoja(null)}
        onFicha={(id) => {
          setHoja(null);
          abrir(id);
        }}
        soloLectura={soloLectura}
        onEliminar={
          (role === 'owner' || role === 'admin') && hoja && leads?.find((l) => l.id === hoja)?.stage === etapas.find((e) => e.tipo === 'perdida')?.id
            ? async (l) => {
                if (!(await preguntar(`¿Eliminar esta ${textos.oportunidad}? Sale del embudo y de los reportes, y no se puede deshacer.`, { si: 'Eliminar' }))) return;
                try {
                  await leadsApi.delete(l.id);
                  setLeads((xs) => (xs ?? []).filter((x) => x.id !== l.id));
                  setHoja(null);
                  toast.success(`${mayuscula(textos.oportunidad)} eliminada`);
                } catch (e) {
                  toast.error((e as Error).message);
                }
              }
            : undefined
        }
      />
      <FichaOportunidadSheet
        id={abierta}
        etapas={etapas}
        soloLectura={soloLectura}
        onCerrar={() => abrir(null)}
        onCambio={(l) => (l ? reemplazar(l) : cargar())}
        onMover={mover}
        version={versionFicha}
      />
      <ReunionForm
        open={!!visita}
        onOpenChange={(v) => !v && setVisita(null)}
        contactId={visita?.lead.contact_id ?? null}
        leadId={visita?.lead.id ?? null}
        nombre={visita?.lead.contact?.name ?? null}
        email={visita?.lead.contact?.email ?? null}
        origen="oportunidad"
        propiedadesSugeridas={visita?.propiedades ?? []}
        responsableSugerido={visita?.lead.assigned_to ?? null}
        onCreada={() => setVersionFicha((v) => v + 1)}
      />
      <NuevaOportunidad
        open={!!nueva}
        onOpenChange={(v) => !v && setNueva(null)}
        etapas={etapas}
        etapaInicial={nueva?.etapa}
        onCreada={(l) => {
          setLeads((xs) => [l, ...(xs ?? [])]);
          abrir(l.id);
        }}
      />
      <CerrarDialog
        lead={cierre?.lead ?? null}
        etapa={cierre?.etapa ?? null}
        conProyectos={hasSales && !inmobiliaria}
        onConfirmar={confirmarCierre}
        onCancelar={() => setCierre(null)}
      />
    </div>
  );
}
