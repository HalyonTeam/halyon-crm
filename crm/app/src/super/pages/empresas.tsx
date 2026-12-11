/**
 * Super Admin → Empresas (CV-71): la tabla de siempre, más limpia. Por
 * empresa: nombre, plan, estado, la última vez que entraron y un punto de
 * color si algo anda mal (rojo = problema, ámbar = atención, con el detalle
 * abajo). Filtros rápidos en pastillas (?filtro=prueba|pagando|gratis|
 * problemas|archivadas), búsqueda, rubro y orden. En el celular, tarjetas.
 */
import { useEffect, useMemo, useState } from 'react';
import { Building2, LifeBuoy, Plus, Search } from '@/components/iconos';
import { Link, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { colores } from '@/lib/color-marca';
import { precioDePlan, superApi, type AlertaEmpresa, type EmpresaSuperFila, type PlanCatalogo, type PlantillaId } from '@/lib/crm-api';
import { hace, plural } from '@/lib/formato';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Chip, Vacio } from '@/components/halyon/piezas';
import { Alta } from './alta';
import { EntrarComoDueno, useMiLugarEn } from '../entrar-como-dueno';
import { entrarComoSoporte, ESTADO_EMPRESA, MarcaBeta, MarcaDemo, MarcaDueno, NOMBRE_PLANTILLA, nombreDelPlan, Pastillas, Titulo } from './comun';

/** La fila de la API, con el alta que espera que la habiliten (CV-68). */
type Fila = EmpresaSuperFila & { alta_esperando?: boolean };

type Filtro = 'todas' | 'prueba' | 'pagando' | 'gratis' | 'problemas' | 'archivadas';
const FILTROS: readonly Filtro[] = ['todas', 'prueba', 'pagando', 'gratis', 'problemas', 'archivadas'];

type Orden = 'actividad' | 'nombre' | 'alta';
const ORDENES: { id: Orden; nombre: string }[] = [
  { id: 'actividad', nombre: 'Última vez' },
  { id: 'nombre', nombre: 'Nombre' },
  { id: 'alta', nombre: 'Más nuevas' },
];

/** Planes sin cargo: Gratis (id "prueba") y Beta. */
const PLANES_GRATIS = ['prueba', 'beta'];

const DIA = 86_400_000;
const enPrueba = (e: Fila) => !e.archivada_at && !e.alta_esperando && !!e.prueba_hasta && new Date(e.prueba_hasta).getTime() > Date.now();
/** La empresa del dueño y las demo llevan su etiqueta y no cuentan como pagando ni como gratis. */
const especial = (e: Fila) => !!e.empresa_dueno || !!e.demo;
const precio = (e: Fila) => (e.plan ? (e.plan.precio_usd ?? e.plan.precio_ars) : 0);
const cuenta = (e: Fila) => !e.archivada_at && !e.alta_esperando && !enPrueba(e) && !especial(e);
// S2: una empresa sin plan dice "Sin plan" en todos lados (como en Planes y en su propio Plan), nunca "Gratis"
const esGratis = (e: Fila) => cuenta(e) && !!e.plan && (PLANES_GRATIS.includes(e.plan.id ?? '') || precio(e) === 0);
const esPagando = (e: Fila) => cuenta(e) && !esGratis(e) && (precio(e) ?? 0) > 0;
const conProblemas = (e: Fila) => e.alertas.some((a) => a.nivel === 'problema');

/** S7: "2 con problemas · 6 para mirar" (los rojos y los ámbar, cada uno con su nombre). */
export function textoAlertas(problemas: number, paraMirar: number): string {
  const p = problemas ? `${problemas} con problemas` : 'ninguna con problemas';
  return paraMirar ? `${p} · ${paraMirar} para mirar` : p;
}

const EN: Record<Exclude<Filtro, 'archivadas'>, (e: Fila) => boolean> = {
  todas: () => true,
  prueba: enPrueba,
  pagando: esPagando,
  gratis: esGratis,
  problemas: conProblemas,
};

/** El filtro de la dirección. Respeta los links viejos (?estado=prueba). */
function filtroDe(p: URLSearchParams): Filtro {
  const f = p.get('filtro');
  if (f && (FILTROS as readonly string[]).includes(f)) return f as Filtro;
  if (p.get('estado') === 'prueba') return 'prueba';
  if (p.get('estado') === 'archivada') return 'archivadas';
  return 'todas';
}

type Tono = 'verde' | 'ambar' | 'rojo' | 'neutro' | 'azul' | 'violeta';
/** El estado que se muestra: "En prueba" solo si la prueba sigue corriendo (Gratis no es prueba). */
function estadoVisible(e: Fila): { texto: string; tono: Tono } {
  if (e.archivada_at) return ESTADO_EMPRESA.archivada;
  if (e.suspendida_at) return ESTADO_EMPRESA.suspendida;
  if (e.alta_esperando) return { texto: 'Espera que la habilites', tono: 'violeta' };
  if (enPrueba(e)) {
    const dias = Math.max(0, Math.ceil((new Date(e.prueba_hasta!).getTime() - Date.now()) / DIA));
    return { texto: dias <= 1 ? 'En prueba · último día' : `En prueba · ${dias} días`, tono: 'azul' };
  }
  return ESTADO_EMPRESA.activa;
}

function Logo({ e, className }: { e: Fila; className?: string }) {
  return e.logo_url ? (
    <img src={e.logo_url} alt="" className={cn('size-8 shrink-0 rounded-md border border-line-soft object-contain', className)} />
  ) : (
    <span className={cn('flex size-8 shrink-0 items-center justify-center rounded-md text-2sm font-semibold', className)} style={{ background: colores(e.color).fondo, color: colores(e.color).texto }}>
      {e.nombre.charAt(0)}
    </span>
  );
}

/**
 * La copia del plan que guarda cada empresa puede ser vieja (sin el precio en
 * dólares o con el nombre de antes): el nombre y el precio salen del catálogo.
 */
function conPlanAlDia(e: Fila, catalogo: Map<string, PlanCatalogo>): Fila {
  const c = e.plan?.id ? catalogo.get(e.plan.id) : undefined;
  if (!e.plan || !c) return e;
  return { ...e, plan: { ...e.plan, nombre: c.nombre, precio_usd: c.precio_usd ?? e.plan.precio_usd ?? null, precio_ars: c.precio_ars ?? e.plan.precio_ars } };
}

const ordenAlertas = (as: AlertaEmpresa[]) => [...as].sort((a, b) => (a.nivel === b.nivel ? 0 : a.nivel === 'problema' ? -1 : 1));

/** El punto de color: rojo si hay un problema, ámbar si conviene mirarla. El detalle, al pasar por arriba. */
function Punto({ alertas }: { alertas: AlertaEmpresa[] }) {
  if (!alertas.length) return null;
  const problema = alertas.some((a) => a.nivel === 'problema');
  const detalle = ordenAlertas(alertas)
    .map((a) => a.texto)
    .join('\n');
  return (
    <span
      className={cn('inline-block size-2.5 shrink-0 rounded-full ring-2', problema ? 'bg-rojo-punto ring-rojo-bg' : 'bg-ambar ring-ambar-bg')}
      title={detalle}
      role="img"
      aria-label={problema ? `Con problemas: ${detalle}` : `Para mirar: ${detalle}`}
      data-punto={problema ? 'problema' : 'atencion'}
    />
  );
}

/** Lo que anda mal, en una línea debajo del nombre (la primera alerta y cuántas más hay). */
function QuePasa({ alertas }: { alertas: AlertaEmpresa[] }) {
  if (!alertas.length) return null;
  const [primera, ...resto] = ordenAlertas(alertas);
  return (
    <span className={cn('block truncate text-2xs', primera!.nivel === 'problema' ? 'text-rojo' : 'text-ambar')} title={ordenAlertas(alertas).map((a) => a.texto).join('\n')}>
      {primera!.texto}
      {resto.length > 0 && <span className="text-ink-soft"> · y {plural(resto.length, 'cosa más', 'cosas más')}</span>}
    </span>
  );
}

function Plan({ e }: { e: Fila }) {
  if (!e.plan) return <span className="text-2sm text-ink-faint">Sin plan</span>;
  const gratis = PLANES_GRATIS.includes(e.plan.id ?? '') || precio(e) === 0;
  return (
    <span className="flex flex-col">
      <span className="text-2sm font-medium">{nombreDelPlan(e.plan)}</span>
      {!gratis && !e.plan.ilimitado && <span className="text-2xs text-ink-soft">{precioDePlan(e.plan)}</span>}
    </span>
  );
}

const ultimaVez = (e: Fila) => (e.ultima_actividad ? hace(e.ultima_actividad) : 'Nunca entró');

/** B2: entrar a la empresa como soporte, desde la lista. */
function EntrarSoporte({ e, className }: { e: Fila; className?: string }) {
  const [entrando, setEntrando] = useState(false);
  // CV-178: donde soy parte (Halyon Team), entro con mi cuenta y no como soporte
  const mia = useMiLugarEn(e.id);
  if (e.archivada_at) return null;
  if (mia) return <EntrarComoDueno id={e.id} corto className={className} />;
  return (
    <Button
      size="sm"
      variant="outline"
      disabled={entrando}
      data-entrar-soporte={e.id}
      aria-label={`Entrar como soporte a ${e.nombre}`}
      title={`Entrar como soporte a ${e.nombre}`}
      className={className}
      onClick={async () => {
        setEntrando(true);
        try {
          await entrarComoSoporte(e.id);
        } catch (err) {
          toast.error((err as Error).message);
          setEntrando(false);
        }
      }}
    >
      <LifeBuoy /> Entrar
    </Button>
  );
}

export function Empresas() {
  const [datos, setDatos] = useState<Awaited<ReturnType<typeof superApi.empresas>> | null>(null);
  const [archivadas, setArchivadas] = useState<Fila[] | null>(null);
  const [catalogo, setCatalogo] = useState<Map<string, PlanCatalogo>>(new Map());
  const [params, setParams] = useSearchParams();
  const [buscar, setBuscar] = useState('');
  const [alta, setAlta] = useState(false);
  const filtro = filtroDe(params);
  const rubro = (params.get('rubro') ?? '') as PlantillaId | '';
  const orden: Orden = ORDENES.some((o) => o.id === params.get('orden')) ? (params.get('orden') as Orden) : 'actividad';

  const poner = (cambios: Record<string, string>) => {
    const p = new URLSearchParams(params);
    p.delete('estado');
    for (const [k, v] of Object.entries(cambios)) {
      if (v) p.set(k, v);
      else p.delete(k);
    }
    setParams(p, { replace: true });
  };

  const cargar = () => {
    superApi
      .empresas()
      .then(setDatos)
      .catch((e) => toast.error((e as Error).message));
    superApi
      .archivadas()
      .then(setArchivadas)
      .catch(() => setArchivadas([]));
    superApi
      .planes()
      .then((ps) => setCatalogo(new Map(ps.map((p) => [p.id, p]))))
      .catch(() => {});
  };
  useEffect(() => {
    document.title = 'Empresas · Super Admin';
    cargar();
  }, []);

  // 05/10 (Maxi): las empresas demo no se mezclan con las de verdad: viven en Demos para clientes
  const activas: Fila[] = useMemo(() => (datos?.empresas ?? []).filter((e) => !e.demo).map((e) => conPlanAlDia(e, catalogo)), [datos, catalogo]);
  const archivadasAlDia: Fila[] | null = useMemo(() => archivadas?.filter((e) => !e.demo).map((e) => conPlanAlDia(e, catalogo)) ?? null, [archivadas, catalogo]);
  const cuantas = useMemo(
    () => ({
      todas: activas.length,
      prueba: activas.filter(enPrueba).length,
      pagando: activas.filter(esPagando).length,
      gratis: activas.filter(esGratis).length,
      problemas: activas.filter(conProblemas).length,
      archivadas: archivadasAlDia?.length,
    }),
    [activas, archivadasAlDia],
  );

  const lista = useMemo(() => {
    const q = buscar.trim().toLowerCase();
    const base = filtro === 'archivadas' ? (archivadasAlDia ?? []) : activas.filter(EN[filtro]);
    const l = base.filter((e) => (!q || e.nombre.toLowerCase().includes(q) || (e.ciudad ?? '').toLowerCase().includes(q)) && (!rubro || e.plantillas.includes(rubro)));
    const por: Record<Orden, (a: Fila, b: Fila) => number> = {
      nombre: (a, b) => a.nombre.localeCompare(b.nombre, 'es'),
      actividad: (a, b) => (b.ultima_actividad ?? '').localeCompare(a.ultima_actividad ?? ''),
      alta: (a, b) => b.creada_at.localeCompare(a.creada_at),
    };
    // Las que tienen problemas, siempre primero
    return [...l].sort((a, b) => Number(conProblemas(b)) - Number(conProblemas(a)) || por[orden](a, b));
  }, [activas, archivadasAlDia, filtro, buscar, rubro, orden]);

  // De a 50 (0070): con muchas empresas, la tabla no dibuja todas de una. Otro filtro, búsqueda u orden vuelve a 50.
  const claveLista = `${filtro}|${buscar}|${rubro}|${orden}`;
  const [mostrar, setMostrar] = useState({ clave: claveLista, n: 50 });
  const cuantasVer = mostrar.clave === claveLista ? mostrar.n : 50;
  const visibles = lista.slice(0, cuantasVer);

  const select = 'h-9 rounded-md border border-line-strong bg-sheet px-2.5 text-2sm text-ink lg:h-8';
  const cargando = !datos || (filtro === 'archivadas' && !archivadas);
  const vacio: Record<Filtro, string> = {
    todas: 'No hay empresas con esa búsqueda',
    prueba: 'Ninguna empresa en prueba',
    pagando: 'Ninguna empresa pagando todavía',
    gratis: 'Ninguna empresa en un plan gratis',
    problemas: 'Ninguna empresa con problemas',
    archivadas: 'No hay empresas archivadas',
  };

  return (
    <div className="flex flex-col gap-4">
      <Titulo
        // S7: los puntos ámbar también se cuentan ("ninguna con problemas · 6 para mirar")
        bajada={datos ? `${plural(activas.length, 'empresa', 'empresas')} · ${textoAlertas(cuantas.problemas, activas.filter((e) => !conProblemas(e) && e.alertas.length > 0).length)}` : 'Cargando…'}
        accion={
          <Button onClick={() => setAlta(true)} disabled={!datos}>
            <Plus /> Empresa nueva
          </Button>
        }
      >
        Empresas
      </Titulo>

      <Pastillas
        etiqueta="Filtrar empresas"
        actual={filtro}
        onCambio={(f) => poner({ filtro: f === 'todas' ? '' : f })}
        opciones={[
          { id: 'todas', nombre: 'Todas', n: datos ? cuantas.todas : undefined },
          { id: 'prueba', nombre: 'En prueba', n: datos ? cuantas.prueba : undefined },
          { id: 'pagando', nombre: 'Pagando', n: datos ? cuantas.pagando : undefined },
          { id: 'gratis', nombre: 'Gratis', n: datos ? cuantas.gratis : undefined },
          { id: 'problemas', nombre: 'Con problemas', n: datos ? cuantas.problemas : undefined, tono: 'rojo' },
          { id: 'archivadas', nombre: 'Archivadas', n: cuantas.archivadas },
        ]}
      />

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-ink-faint" />
          <Input value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Buscar por nombre o ciudad" className="w-full rounded-full border-transparent bg-caja-2 hover:bg-presionado/70 focus:bg-panel ps-8" aria-label="Buscar empresa" />
        </div>
        <select className={cn(select, 'max-sm:flex-1')} value={rubro} onChange={(e) => poner({ rubro: e.target.value })} aria-label="Rubro">
          <option value="">Todos los rubros</option>
          {(Object.keys(NOMBRE_PLANTILLA) as PlantillaId[]).map((p) => (
            <option key={p} value={p}>
              {NOMBRE_PLANTILLA[p]}
            </option>
          ))}
        </select>
        <select className={cn(select, 'max-sm:flex-1 sm:ms-auto')} value={orden} onChange={(e) => poner({ orden: e.target.value === 'actividad' ? '' : e.target.value })} aria-label="Ordenar por">
          {ORDENES.map((o) => (
            <option key={o.id} value={o.id}>
              Orden: {o.nombre}
            </option>
          ))}
        </select>
      </div>

      {cargando ? (
        <Skeleton className="h-72 w-full rounded-xl" />
      ) : !lista.length ? (
        <Vacio icon={Building2} titulo={buscar || rubro ? 'No hay empresas con esa búsqueda' : vacio[filtro]} />
      ) : (
        <>
          {/* Compu: tabla */}
          <div className="hidden overflow-hidden rounded-xl border border-borde bg-panel md:block" data-tabla-empresas>
            <table className="w-full table-fixed text-left text-sm">
              <colgroup>
                <col />
                <col className="w-[150px]" />
                <col className="w-[190px]" />
                <col className="w-[130px]" />
                <col className="w-[96px]" />
              </colgroup>
              <thead>
                <tr className="h-10 bg-caja text-2sm text-tinta-3">
                  <th className="px-4 py-2.5 font-medium">Empresa</th>
                  <th className="px-3 py-2.5 font-medium">Plan</th>
                  <th className="px-3 py-2.5 font-medium">Estado</th>
                  <th className="px-3 py-2.5 font-medium">Última vez</th>
                  <th className="px-4 py-2.5 font-medium">
                    <span className="sr-only">Soporte</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line-soft">
                {visibles.map((e) => {
                  const est = estadoVisible(e);
                  return (
                    <tr key={e.id} className="hover:bg-paper-2/60" data-empresa={e.id}>
                      <td className="px-4 py-3">
                        <Link to={`/super/empresas/${e.id}`} className="flex min-w-0 items-center gap-3">
                          <Logo e={e} />
                          <span className="flex min-w-0 flex-col">
                            <span className="flex min-w-0 items-center gap-2">
                              <span className="truncate font-semibold hover:underline">{e.nombre}</span>
                              <Punto alertas={e.alertas} />
                            </span>
                            <span className="truncate text-2xs text-ink-soft">
                              {[e.plantillas.map((p) => NOMBRE_PLANTILLA[p] ?? p).join(' + '), e.ciudad, plural(e.usuarios, 'persona', 'personas')].filter(Boolean).join(' · ')}
                            </span>
                            <QuePasa alertas={e.alertas} />
                          </span>
                        </Link>
                      </td>
                      <td className="px-3 py-3">
                        <span className="flex flex-col items-start gap-1">
                          <Plan e={e} />
                          {/* 10/10: corta, así no se monta sobre el Estado */}
                          {e.empresa_dueno && <MarcaDueno corta />}
                          {e.demo && <MarcaDemo />}
                          {e.beta && e.plan?.id !== 'beta' && <MarcaBeta />}
                        </span>
                      </td>
                      <td className="px-3 py-3">
                        <Chip tono={est.tono}>{est.texto}</Chip>
                      </td>
                      <td className="px-3 py-3 text-2sm text-ink-soft">{ultimaVez(e)}</td>
                      <td className="px-4 py-3 text-right">
                        <EntrarSoporte e={e} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Celular: tarjetas */}
          <ul className="flex flex-col divide-y divide-line-soft rounded-2xl border border-borde-suave bg-panel shadow-apoyado md:hidden" data-tarjetas-empresas>
            {visibles.map((e) => {
              const est = estadoVisible(e);
              return (
                <li key={e.id} className="flex flex-col gap-2.5 px-4 py-3.5" data-empresa={e.id}>
                  <Link to={`/super/empresas/${e.id}`} className="flex items-start gap-3">
                    <Logo e={e} className="size-10" />
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="flex min-w-0 items-center gap-2">
                        <span className="truncate font-semibold">{e.nombre}</span>
                        <Punto alertas={e.alertas} />
                      </span>
                      <span className="truncate text-2xs text-ink-soft">
                        {[e.plan?.nombre ?? 'Gratis', e.plantillas.map((p) => NOMBRE_PLANTILLA[p] ?? p).join(' + '), e.ciudad].filter(Boolean).join(' · ')}
                      </span>
                      <QuePasa alertas={e.alertas} />
                    </span>
                  </Link>
                  <div className="flex flex-wrap items-center gap-2">
                    <Chip tono={est.tono}>{est.texto}</Chip>
                    {e.empresa_dueno && <MarcaDueno />}
                    {e.demo && <MarcaDemo />}
                    <span className="text-2xs text-ink-soft">{ultimaVez(e)}</span>
                    <EntrarSoporte e={e} className="ms-auto" />
                  </div>
                </li>
              );
            })}
          </ul>

          {lista.length > cuantasVer && (
            <div className="p-3 text-center">
              <Button variant="ghost" onClick={() => setMostrar({ clave: claveLista, n: cuantasVer + 50 })}>
                Mostrar más ({lista.length - cuantasVer})
              </Button>
            </div>
          )}
        </>
      )}

      {datos && <Alta open={alta} onOpenChange={setAlta} plantillas={datos.plantillas} onCreada={cargar} />}
    </div>
  );
}
