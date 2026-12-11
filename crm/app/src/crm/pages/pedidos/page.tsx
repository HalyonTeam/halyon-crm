/**
 * CV-170 · Pedidos: el gestor de pedidos de quien vende productos (comida con
 * o sin local, tiendas). Arriba, cuántos hay en curso y nuevos; las vistas
 * Tablero y Lista; "Pausar pedidos" para cortar en medio del servicio y
 * Configurar para dueños y administradores.
 *
 * CV-198 (Maxi, 12/10): el encabezado quedaba encimado. La caja pasó a ser el
 * POS y la cocina tiene su pantalla, cada uno con su entrada en el menú.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { Cifra, Cifras, Estado, Panel, Vacio } from '@/components/halyon/piezas';
import { Segmentado } from '@/components/halyon/pestanas';
import { AlertTriangle, Banknote, Clock, Kanban, List, Pause, Play, Plus, Settings2, ShoppingBag } from '@/components/iconos';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useWorkspace } from '@/crm/hooks/use-workspace';
import { atrasado, clienteDe, columnas as columnasDe, NOMBRE_ENTREGA, nombreEstadoDe, resumenItems, TERMINADO, TONO_ESTADO } from '@/crm/lib/pedidos';
import { pedidosApi, type ApiPedido, type ConfigPedidos, type EstadoPedido } from '@/lib/crm-api';
import { cuando, hace, monto, plural } from '@/lib/formato';
import { tituloDePagina } from '@/lib/marca';
import { preguntar } from '@/lib/preguntar';
import { useAlCambiar } from '@/lib/tiempo-real';
import { cn } from '@/lib/utils';
import { AjustesPedidos } from './ajustes';
import { FichaPedido } from './ficha';
import { TableroPedidos } from './tablero';
import { VentanaPedido } from './nuevo';
import { contarAviso } from './aviso';

type Vista = 'tablero' | 'lista';
type Filtro = 'abiertos' | 'entregados' | 'cancelados' | 'todos';

function leerVista(): Vista {
  try {
    const v = localStorage.getItem('pedidos:vista');
    return v === 'lista' ? v : 'tablero';
  } catch {
    return 'tablero';
  }
}

function Lista({ pedidos, onAbrir }: { pedidos: ApiPedido[]; onAbrir: (p: ApiPedido) => void }) {
  const [filtro, setFiltro] = useState<Filtro>('abiertos');
  const filtros: { id: Filtro; nombre: string; n: number }[] = [
    { id: 'abiertos', nombre: 'En curso', n: pedidos.filter((p) => !TERMINADO(p.estado)).length },
    { id: 'entregados', nombre: 'Entregados', n: pedidos.filter((p) => p.estado === 'entregado').length },
    { id: 'cancelados', nombre: 'Cancelados', n: pedidos.filter((p) => p.estado === 'cancelado').length },
    { id: 'todos', nombre: 'Todos', n: pedidos.length },
  ];
  const visibles = pedidos.filter((p) => (filtro === 'abiertos' ? !TERMINADO(p.estado) : filtro === 'entregados' ? p.estado === 'entregado' : filtro === 'cancelados' ? p.estado === 'cancelado' : true));
  return (
    <div className="flex flex-col gap-3" data-lista-pedidos>
      <div className="flex flex-wrap gap-1.5">
        {filtros.map((f) => (
          <button key={f.id} type="button" onClick={() => setFiltro(f.id)} aria-pressed={filtro === f.id} className={cn('inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-2sm font-medium transition-colors lg:h-7', filtro === f.id ? 'pastilla-elegida' : 'bg-paper-2 text-ink-soft hover:text-ink')}>
            {f.nombre}
            <span className="font-normal tabular-nums opacity-70">{f.n}</span>
          </button>
        ))}
      </div>
      {!visibles.length ? (
        <Vacio compacto icon={ShoppingBag} titulo="No hay pedidos acá" />
      ) : (
        <Panel className="overflow-hidden" as="div">
          <ul className="flex flex-col">
            {visibles.map((p, i) => (
              <li key={p.id} className="listo-entra border-t border-line-soft first:border-0" style={{ '--retraso': `${Math.min(i, 12) * 25}ms` } as React.CSSProperties}>
                <button type="button" onClick={() => onAbrir(p)} className="grid w-full grid-cols-[auto_1fr_auto] items-center gap-x-4 gap-y-1 px-4 py-3 text-left transition-colors hover:bg-paper-2 sm:grid-cols-[3.5rem_minmax(0,1.2fr)_minmax(0,2fr)_6rem_7rem_9rem]" data-fila-pedido={p.numero}>
                  <span className="text-2sm font-semibold text-ink-soft tabular-nums">#{p.numero}</span>
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium">{clienteDe(p)}</span>
                    <span className="block text-2xs text-ink-soft">{hace(p.created_at)}</span>
                  </span>
                  <span className="hidden truncate text-2sm text-ink-soft sm:block">{resumenItems(p.items, 2)}</span>
                  <span className="hidden text-2sm text-ink-soft sm:block">
                    {NOMBRE_ENTREGA[p.entrega]}
                    {p.para_cuando && <span className={cn('block tabular-nums', atrasado(p) && 'font-semibold text-rojo')}>{cuando(p.para_cuando)}</span>}
                  </span>
                  <span className="text-right text-sm font-semibold tabular-nums sm:text-left">
                    {monto(p.total, p.moneda)}
                    {p.pagado && <span className="block text-2xs font-medium text-verde">Pagó</span>}
                  </span>
                  <span className="col-span-3 sm:col-span-1">
                    <Estado tono={TONO_ESTADO[p.estado]}>{nombreEstadoDe(p)}</Estado>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </div>
  );
}

export function PedidosPage() {
  const { workspace, role, refresh } = useWorkspace();
  const soloLectura = role === 'viewer';
  const gestion = role === 'owner' || role === 'admin';
  const [params, setParams] = useSearchParams();
  const abiertoId = params.get('pedido');
  const [pedidos, setPedidos] = useState<ApiPedido[] | null>(null);
  const [config, setConfig] = useState<ConfigPedidos | null>(workspace?.pedidos ?? null);
  const [vista, setVista] = useState<Vista>(leerVista);
  const [nuevo, setNuevo] = useState(params.get('nuevo') === '1');
  const [editando, setEditando] = useState<ApiPedido | null>(null);
  const [ajustes, setAjustes] = useState(false);

  const cargar = useCallback(async () => {
    try {
      const r = await pedidosApi.list();
      setPedidos(r.pedidos);
      setConfig(r.config);
    } catch (e) {
      toast.error((e as Error).message);
      setPedidos((x) => x ?? []);
    }
  }, []);

  useEffect(() => {
    document.title = tituloDePagina('Pedidos');
    void cargar();
  }, [cargar]);
  // Un pedido que entra por el agente o lo carga otra persona aparece al instante
  useAlCambiar(['pedidos'], () => void cargar());

  const abierto = useMemo(() => pedidos?.find((p) => p.id === abiertoId) ?? null, [pedidos, abiertoId]);
  const enCurso = (pedidos ?? []).filter((p) => !TERMINADO(p.estado));
  const nuevos = enCurso.filter((p) => p.estado === 'nuevo').length;
  const tarde = enCurso.filter((p) => atrasado(p)).length;
  const conEnvios = !!config?.entrega.envio || enCurso.some((p) => p.entrega === 'envio');
  // Lo vendido hoy (sin los cancelados), para la cifra de arriba
  const inicioHoy = new Date();
  inicioHoy.setHours(0, 0, 0, 0);
  const deHoy = (pedidos ?? []).filter((p) => p.estado !== 'cancelado' && new Date(p.created_at) >= inicioHoy);
  const vendidoHoy = deHoy.reduce((s, p) => s + p.total, 0);

  function cambiarVista(v: Vista) {
    setVista(v);
    try {
      localStorage.setItem('pedidos:vista', v);
    } catch {
      /* sin almacenamiento: queda en esta visita */
    }
  }

  function abrir(p: ApiPedido | null) {
    const q = new URLSearchParams(params);
    q.delete('nuevo');
    if (p) q.set('pedido', p.id);
    else q.delete('pedido');
    setParams(q);
  }

  const reemplazar = (p: ApiPedido) => setPedidos((xs) => (xs ? (xs.some((x) => x.id === p.id) ? xs.map((x) => (x.id === p.id ? p : x)) : [p, ...xs]) : [p]));

  async function mover(p: ApiPedido, estado: EstadoPedido) {
    const antes = p;
    reemplazar({ ...p, estado });
    try {
      const r = await pedidosApi.estado(p.id, estado);
      reemplazar(r.pedido);
      contarAviso(`#${p.numero}: ${nombreEstadoDe(r.pedido).toLowerCase()}`, r.aviso);
      if (r.cupon) toast.warning(r.cupon.error, { duration: 9000 });
    } catch (e) {
      reemplazar(antes);
      toast.error((e as Error).message);
    }
  }

  async function pausar() {
    if (!config) return;
    const v = !config.pausados;
    if (v && !(await preguntar('¿Pausar los pedidos? El agente y la web dejan de tomar pedidos nuevos hasta que los reanudes. Lo que ya entró sigue igual.', { si: 'Pausar' }))) return;
    try {
      setConfig(await pedidosApi.guardarAjustes({ pausados: v }));
      toast.success(v ? 'Pedidos pausados' : 'Pedidos reanudados');
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  const vistaActual: Vista = vista;
  const selector =
    pedidos !== null && pedidos.length > 0 ? (
      <Segmentado
        etiqueta="Vista"
        rol="tab"
        // CV-205: en el celular, cada vista ocupa la mitad (antes la caja se estiraba y los botones no)
        ancho
        actual={vistaActual}
        onCambio={cambiarVista}
        opciones={[
          { id: 'tablero', nombre: 'Tablero', icono: Kanban },
          { id: 'lista', nombre: 'Lista', icono: List },
        ]}
      />
    ) : null;

  return (
    <div className="container-fluid flex flex-col gap-5 pt-5 pb-8 lg:gap-6 lg:pt-8">
      <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-4 border-b border-line pb-5">
        <div className="min-w-0">
          <h1 className="sr-only">Pedidos</h1>
          <p className="text-[1.5rem] leading-tight font-semibold tracking-[-0.025em] text-ink tabular-nums sm:text-[1.75rem]" data-resumen-pedidos>
            {pedidos === null ? (
              'Cargando…'
            ) : (
              <>
                {plural(enCurso.length, 'en curso', 'en curso')}
                {nuevos > 0 && <span className="text-ambar"> · {plural(nuevos, 'nuevo', 'nuevos')}</span>}
                {tarde > 0 && <span className="text-rojo"> · {plural(tarde, 'atrasado', 'atrasados')}</span>}
              </>
            )}
          </p>
          {/* CV-201: en el celular, lo vendido hoy en una línea (las cifras grandes empujaban los pedidos fuera de la pantalla) */}
          {pedidos !== null && deHoy.length > 0 && (
            <p className="mt-1 text-2sm text-ink-soft sm:hidden" data-hoy-pedidos>
              Hoy: <span className="font-medium text-ink tabular-nums">{monto(vendidoHoy, workspace?.moneda ?? 'ARS')}</span> en {plural(deHoy.length, 'pedido', 'pedidos')}
            </p>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {!soloLectura && config && (
            <Button variant="outline" onClick={pausar} className="max-sm:size-9 max-sm:px-0" aria-label={config.pausados ? 'Reanudar pedidos' : 'Pausar pedidos'} data-pausar-pedidos={config.pausados ? 'reanudar' : 'pausar'}>
              {config.pausados ? <Play /> : <Pause />}
              <span className="max-sm:sr-only">{config.pausados ? 'Reanudar' : 'Pausar'}</span>
            </Button>
          )}
          {gestion && (
            <Button variant="outline" size="icon" aria-label="Configurar pedidos" title="Configurar pedidos" onClick={() => setAjustes(true)} data-configurar-pedidos>
              <Settings2 className="size-4" />
            </Button>
          )}
          {!soloLectura && (
            <Button onClick={() => setNuevo(true)} data-nuevo-pedido>
              <Plus /> Pedido
            </Button>
          )}
        </div>
      </header>

      {/* Las cifras del día, en tarjetas con relieve como en Hoy (entran escalonadas) */}
      {pedidos !== null && pedidos.length > 0 && (
        <Cifras className="max-sm:hidden">
          {[
            <Cifra key="curso" icono={ShoppingBag} tono="violeta" valor={enCurso.length} etiqueta="en curso" />,
            <Cifra key="nuevos" icono={Clock} tono="ambar" valor={nuevos} etiqueta="para confirmar" />,
            <Cifra key="tarde" icono={AlertTriangle} tono={tarde ? 'rojo' : 'neutro'} valor={tarde} etiqueta="atrasados" />,
            <Cifra key="hoy" icono={Banknote} tono="verde" valor={monto(vendidoHoy, workspace?.moneda ?? 'ARS')} etiqueta={deHoy.length === 1 ? '1 pedido hoy' : `${deHoy.length} pedidos hoy`} />,
          ].map((c, i) => (
            <div key={i} className="listo-entra min-w-0 [&>*]:h-full" style={{ '--retraso': `${i * 50}ms` } as React.CSSProperties}>
              {c}
            </div>
          ))}
        </Cifras>
      )}

      {/* Tablero o Lista, en su fila (CV-198: arriba se encimaba con los botones) */}
      {selector}

      {config?.pausados && (
        <p role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-ambar-bg px-4 py-3 text-sm text-ambar" data-pedidos-pausados>
          <Pause className="size-4" />
          <span className="font-medium">Los pedidos están pausados.</span>
          <span>El agente y la web no toman pedidos nuevos.</span>
        </p>
      )}

      {pedidos === null || !config ? (
        <div className="flex gap-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-64 flex-1 rounded-xl" />
          ))}
        </div>
      ) : !pedidos.length ? (
        <Vacio
          icon={ShoppingBag}
          titulo="Todavía no hay pedidos"
          texto="Cada pedido tiene lo que lleva, cómo se entrega y cómo paga, y va pasando de Nuevo a Entregado. Cargalo vos desde acá; el agente también los toma por WhatsApp y entran solos."
          accion={!soloLectura && <Button onClick={() => setNuevo(true)}>Cargar el primero</Button>}
        />
      ) : vistaActual === 'tablero' ? (
        <TableroPedidos pedidos={pedidos} columnas={columnasDe(conEnvios)} soloLectura={soloLectura} onAbrir={abrir} onMover={mover} />
      ) : (
        <Lista pedidos={pedidos} onAbrir={abrir} />
      )}

      <FichaPedido
        pedido={abierto}
        soloLectura={soloLectura}
        gestion={gestion}
        onCerrar={() => abrir(null)}
        onCambio={(p) => (p ? reemplazar(p) : void cargar())}
        onMover={mover}
        onEditar={(p) => setEditando(p)}
      />
      {config && (
        <>
          <VentanaPedido
            open={nuevo || !!editando}
            onOpenChange={(v) => {
              if (!v) {
                setNuevo(false);
                setEditando(null);
                if (params.has('nuevo')) {
                  const q = new URLSearchParams(params);
                  q.delete('nuevo');
                  setParams(q, { replace: true });
                }
              }
            }}
            config={config}
            pedido={editando}
            onGuardado={(p) => {
              reemplazar(p);
              if (!editando) abrir(p);
            }}
          />
          {gestion && (
            <AjustesPedidos
              open={ajustes}
              onOpenChange={setAjustes}
              config={config}
              onCambio={(c) => {
                setConfig(c);
                void refresh();
              }}
            />
          )}
        </>
      )}
    </div>
  );
}
