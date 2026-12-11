/**
 * Super Admin → Pedidos (CV-71): lo que espera una respuesta, en una sola
 * lista con etiquetas y la acción a mano en cada fila. Primero lo más
 * urgente: las altas para habilitar, después los pedidos de acceso (gente
 * que intentó entrar sin estar invitada) y al final los registros que no
 * confirmaron el mail (solo para mirar). Filtro en pastillas (?ver=…);
 * los rechazados y los registros completos quedan a un toque, abajo.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Inbox, Search } from '@/components/iconos';
import { Link, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { superApi, type AltaEsperando, type RegistroPropio, type SolicitudAcceso, type TeamRole } from '@/lib/crm-api';
import { hace, plural } from '@/lib/formato';
import { preguntar } from '@/lib/preguntar';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Chip, Vacio } from '@/components/halyon/piezas';
import { NOMBRE_PLANTILLA, Paginas, Pastillas, ROL, Titulo } from './comun';
import { direccionVisible } from '@/lib/pagina-propia';

type Ver = 'todo' | 'altas' | 'pedidos' | 'registros' | 'rechazados' | 'terminados';
type Pagina<T> = { lista: T[]; total: number; pagina: number; por_pagina: number };

/** La vista de la dirección. Respeta los links viejos de Solicitudes (?ver=altas, ?ver=registros, ?ver=solicitudes). */
function verDe(v: string | null): Ver {
  if (v === 'solicitudes') return 'pedidos';
  return v === 'altas' || v === 'pedidos' || v === 'registros' || v === 'rechazados' || v === 'terminados' ? v : 'todo';
}

const RUBRO_ALTA: Record<string, string> = { estetica: 'Peluquería y estética', salud: 'Salud', gimnasio: 'Gimnasio y clases', restaurante: 'Restaurante', inmobiliaria: 'Inmobiliaria', ventas: 'Ventas y servicios', otro: 'Otro' };
const EQUIPO_ALTA: Record<string, string> = { solo: 'Trabaja solo', chico: '2 a 5 personas', grande: 'Más de 5' };
const OBJETIVO_ALTA: Record<string, string> = { turnos: 'Que le saquen turno solos', whatsapp: 'Contestar WhatsApp más rápido', clientes: 'Ordenar sus clientes', vender: 'Vender más' };

const contiene = (q: string, ...xs: (string | null | undefined)[]) => !q || xs.some((x) => (x ?? '').toLowerCase().includes(q));

/** Aprobar uno o varios pedidos de acceso: a qué empresa entran y con qué rol. */
function Aprobar({ ids, onCerrar, onListo }: { ids: string[] | null; onCerrar: () => void; onListo: () => void }) {
  const [empresas, setEmpresas] = useState<{ id: string; nombre: string }[] | null>(null);
  const [empresa, setEmpresa] = useState('');
  const [rol, setRol] = useState<TeamRole>('vendedor');
  const [trabajando, setTrabajando] = useState(false);
  const open = !!ids;
  useEffect(() => {
    if (!open) return;
    setEmpresa('');
    setRol('vendedor');
    superApi
      .empresas()
      .then((r) => setEmpresas(r.empresas.map((e) => ({ id: e.id, nombre: e.nombre })).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))))
      .catch(() => setEmpresas([]));
  }, [open]);
  const n = ids?.length ?? 0;
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onCerrar()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="text-lg">{n === 1 ? 'Aprobar el pedido' : `Aprobar ${n} pedidos`}</DialogTitle>
          <DialogDescription className="text-2sm text-ink-soft">Quedan invitadas en la empresa que elijas y entran con su mail.</DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-3"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!ids) return;
            setTrabajando(true);
            try {
              const r = await superApi.accionSolicitudes({ accion: 'aprobar', ids, empresa_id: empresa, rol });
              toast.success(`${plural(r.hechas, 'persona invitada', 'personas invitadas')} en ${r.empresa}${r.sin_mail ? ` (${r.sin_mail} sin mail quedaron igual)` : ''}`);
              onCerrar();
              onListo();
            } catch (err) {
              toast.error((err as Error).message);
            } finally {
              setTrabajando(false);
            }
          }}
        >
          <select value={empresa} onChange={(e) => setEmpresa(e.target.value)} className="h-9 rounded-md border border-line-strong bg-sheet px-2.5 text-2sm text-ink lg:h-8" aria-label="Empresa" required>
            <option value="">Elegí la empresa…</option>
            {(empresas ?? []).map((e) => (
              <option key={e.id} value={e.id}>
                {e.nombre}
              </option>
            ))}
          </select>
          <select value={rol} onChange={(e) => setRol(e.target.value as TeamRole)} className="h-9 rounded-md border border-line-strong bg-sheet px-2.5 text-2sm text-ink lg:h-8" aria-label="Rol">
            {(['owner', 'admin', 'vendedor', 'viewer'] as TeamRole[]).map((r) => (
              <option key={r} value={r}>
                {ROL[r]}
              </option>
            ))}
          </select>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onCerrar}>
              Cancelar
            </Button>
            <Button type="submit" disabled={!empresa || trabajando}>
              Aprobar
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Una fila de la lista: etiqueta, nombre, detalle y la acción a la derecha (abajo en el celular). */
function Fila({
  etiqueta,
  titulo,
  detalle,
  extra,
  acciones,
  marca,
  ...data
}: {
  etiqueta: React.ReactNode;
  titulo: React.ReactNode;
  detalle?: React.ReactNode;
  extra?: React.ReactNode;
  acciones?: React.ReactNode;
  marca?: React.ReactNode;
} & Record<`data-${string}`, string>) {
  return (
    <li className="flex flex-col gap-2.5 px-4 py-3.5 sm:flex-row sm:items-center sm:gap-4" {...data}>
      <div className="flex min-w-0 flex-1 gap-3">
        {marca}
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            {etiqueta}
            <span className="min-w-0 text-sm font-semibold break-words">{titulo}</span>
          </div>
          {detalle && <span className="text-2sm break-words text-ink-soft">{detalle}</span>}
          {extra && <span className="text-2xs break-words text-ink-faint">{extra}</span>}
        </div>
      </div>
      {acciones && <div className="flex shrink-0 flex-wrap gap-2 sm:justify-end">{acciones}</div>}
    </li>
  );
}

/** S4: lo que pide una respuesta (altas para habilitar y pedidos de acceso): el mismo número en el menú y en "Todo". */
export const numeroDePedidos = (altas: number, pedidos: number) => altas + pedidos;

/** S4: el título de un registro: su negocio o, si no cargó uno, su mail. */
export const tituloDeRegistro = (r: { negocio?: string | null; email: string }) => r.negocio?.trim() || r.email;

/** "Hay 12 pedidos de acceso más · Ver todos", al pie de un grupo en "Todo". */
function VerMas({ resto, texto, onVer }: { resto: number; texto: string; onVer: () => void }) {
  if (resto <= 0) return null;
  return (
    <li className="px-4 py-2.5 text-2sm text-ink-soft">
      {resto === 1 ? `Hay 1 ${texto} más.` : `Hay ${resto} ${texto} más.`}{' '}
      <button type="button" onClick={onVer} className="font-medium text-ink underline underline-offset-4">
        Ver todos
      </button>
    </li>
  );
}

export function Pedidos() {
  const [params, setParams] = useSearchParams();
  const ver = verDe(params.get('ver'));
  const [pagina, setPagina] = useState(1);
  const [q, setQ] = useState('');
  const [buscar, setBuscar] = useState('');
  const [altas, setAltas] = useState<AltaEsperando[] | null>(null);
  const [pedidos, setPedidos] = useState<Pagina<SolicitudAcceso> | null>(null);
  const [registros, setRegistros] = useState<Pagina<RegistroPropio> | null>(null);
  const [extra, setExtra] = useState<Pagina<SolicitudAcceso | RegistroPropio> | null>(null);
  const [marcadas, setMarcadas] = useState<Set<string>>(new Set());
  const [aprobar, setAprobar] = useState<string[] | null>(null);
  const [trabajando, setTrabajando] = useState<string | null>(null);

  // En "Todo" se ve la primera página de cada grupo; en su pastilla, la que se elija
  const paginaPedidos = ver === 'pedidos' ? pagina : 1;
  const paginaRegistros = ver === 'registros' ? pagina : 1;

  const irA = (v: Ver) => {
    setPagina(1);
    setMarcadas(new Set());
    setParams(v === 'todo' ? {} : { ver: v }, { replace: true });
  };

  const cargarAltas = useCallback(() => {
    superApi
      .altas()
      .then((r) => setAltas(r.altas))
      .catch((e) => toast.error((e as Error).message));
  }, []);
  const cargarPedidos = useCallback(() => {
    superApi
      .solicitudes({ estado: 'pending', pagina: paginaPedidos, q: buscar })
      .then((d) => {
        setPedidos({ lista: d.solicitudes, total: d.total, pagina: d.pagina, por_pagina: d.por_pagina });
        setMarcadas(new Set());
      })
      .catch((e) => toast.error((e as Error).message));
  }, [paginaPedidos, buscar]);
  const cargarRegistros = useCallback(() => {
    superApi
      .registros({ estado: 'pendiente', pagina: paginaRegistros })
      .then((d) => setRegistros({ lista: d.registros, total: d.total, pagina: d.pagina, por_pagina: d.por_pagina }))
      .catch((e) => toast.error((e as Error).message));
  }, [paginaRegistros]);
  // Lo ya resuelto (rechazados o registros completos), solo cuando se pide
  const cargarExtra = useCallback(() => {
    if (ver === 'rechazados') {
      superApi
        .solicitudes({ estado: 'rejected', pagina, q: buscar })
        .then((d) => setExtra({ lista: d.solicitudes, total: d.total, pagina: d.pagina, por_pagina: d.por_pagina }))
        .catch((e) => toast.error((e as Error).message));
    } else if (ver === 'terminados') {
      superApi
        .registros({ estado: 'completado', pagina })
        .then((d) => setExtra({ lista: d.registros, total: d.total, pagina: d.pagina, por_pagina: d.por_pagina }))
        .catch((e) => toast.error((e as Error).message));
    }
  }, [ver, pagina, buscar]);

  useEffect(() => {
    document.title = 'Pedidos · Super Admin';
  }, []);
  useEffect(cargarAltas, [cargarAltas]);
  useEffect(cargarPedidos, [cargarPedidos]);
  useEffect(cargarRegistros, [cargarRegistros]);
  useEffect(() => {
    setExtra(null);
    cargarExtra();
  }, [cargarExtra]);
  // Buscar con una pausa corta, sin pedir en cada tecla
  useEffect(() => {
    const t = setTimeout(() => {
      setPagina(1);
      setBuscar(q.trim());
    }, 300);
    return () => clearTimeout(t);
  }, [q]);

  const filtro = buscar.toLowerCase();
  const altasVistas = useMemo(() => (altas ?? []).filter((a) => contiene(filtro, a.nombre, a.dueno?.name, a.dueno?.email, a.direccion)), [altas, filtro]);
  const registrosVistos = useMemo(() => (registros?.lista ?? []).filter((r) => contiene(filtro, r.negocio, r.nombre, r.email)), [registros, filtro]);
  const pedidosVistos = pedidos?.lista ?? [];

  async function habilitar(a: AltaEsperando) {
    setTrabajando(a.id);
    try {
      await superApi.habilitarAlta(a.id);
      toast.success(`${a.nombre} habilitada: arrancan sus días de prueba y le llega el mail`);
      cargarAltas();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setTrabajando(null);
    }
  }

  async function accion(a: 'rechazar' | 'ignorar', ids: string[]) {
    setTrabajando(ids.length === 1 ? ids[0]! : 'varias');
    try {
      const r = await superApi.accionSolicitudes({ accion: a, ids });
      toast.success(a === 'rechazar' ? `${plural(r.hechas, 'rechazado', 'rechazados')}: no vuelven a aparecer` : `${plural(r.hechas, 'ignorado', 'ignorados')}: si intentan de nuevo, aparecen otra vez`);
      cargarPedidos();
      cargarExtra();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setTrabajando(null);
    }
  }

  async function limpiar() {
    if (!(await preguntar('¿Limpiar los pedidos viejos? Se borran los rechazados, los pedidos que esperan hace más de 30 días y los registros sin terminar de más de 14 días.'))) return;
    try {
      const r = await superApi.limpiarSolicitudes(30);
      toast.success(r.borradas ? `${plural(r.borradas, 'pedido borrado', 'pedidos borrados')}` : 'No había nada para limpiar');
      cargarPedidos();
      cargarExtra();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  const marcar = (id: string) =>
    setMarcadas((m) => {
      const n = new Set(m);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  // ─── Filas ───────────────────────────────────────────────────────────────

  const filaAlta = (a: AltaEsperando) => {
    const r = a.respuestas ?? {};
    const sobre = [r.rubro ? RUBRO_ALTA[r.rubro] : NOMBRE_PLANTILLA[a.plantillas[0] ?? 'ventas'], r.equipo ? EQUIPO_ALTA[r.equipo] : null, r.objetivo ? OBJETIVO_ALTA[r.objetivo] : null, [r.ciudad, r.pais].filter(Boolean).join(', ') || null, a.plan_elegido ? `eligió el plan ${a.plan_elegido.charAt(0).toUpperCase()}${a.plan_elegido.slice(1)}` : null].filter(Boolean);
    return (
      <Fila
        key={`alta-${a.id}`}
        data-alta={a.id}
        etiqueta={<Chip tono="violeta">Alta nueva</Chip>}
        titulo={
          <Link to={`/super/empresas/${a.id}`} className="hover:underline">
            {a.nombre}
          </Link>
        }
        detalle={
          <>
            {a.dueno?.name ?? 'Sin nombre'} · {a.dueno?.email ?? 'sin mail'}
            {a.dueno?.telefono ? ` · ${a.dueno.telefono}` : ''}
            {sobre.length > 0 && <span className="block text-2xs">{sobre.join(' · ')}</span>}
          </>
        }
        extra={`${direccionVisible(a.direccion)} · pidió el alta ${hace(a.pedida_at)}`}
        acciones={
          <Button size="sm" disabled={trabajando === a.id} onClick={() => habilitar(a)} data-habilitar-alta className="max-sm:flex-1">
            {trabajando === a.id ? 'Habilitando…' : 'Habilitar'}
          </Button>
        }
      />
    );
  };

  const filaPedido = (s: SolicitudAcceso, rechazado = false) => (
    <Fila
      key={`pedido-${s.id}`}
      data-pedido={s.id}
      marca={
        rechazado ? undefined : (
          <input
            type="checkbox"
            className="mt-1 size-4 shrink-0 accent-[var(--acento)]"
            checked={marcadas.has(s.id)}
            onChange={() => marcar(s.id)}
            aria-label={`Elegir a ${s.display_name || s.email || 'esta persona'}`}
          />
        )
      }
      etiqueta={rechazado ? <Chip tono="rojo">Rechazado</Chip> : <Chip tono="ambar">Pidió entrar</Chip>}
      titulo={s.display_name || s.email || 'Sin nombre'}
      detalle={[s.display_name ? s.email : null, plural(s.attempts, 'intento', 'intentos'), `el último ${hace(s.last_attempt_at)}`].filter(Boolean).join(' · ')}
      extra={rechazado ? (s.decided_at ? `Rechazado ${hace(s.decided_at)}. No vuelve a aparecer aunque intente de nuevo.` : null) : 'Entró sin estar invitado a ninguna empresa.'}
      acciones={
        rechazado ? (
          <Button size="sm" variant="outline" disabled={!!trabajando} onClick={() => accion('ignorar', [s.id])} title="Se borra: si intenta entrar de nuevo, aparece otra vez">
            Darle otra oportunidad
          </Button>
        ) : (
          <>
            <Button size="sm" disabled={!!trabajando} onClick={() => setAprobar([s.id])} className="max-sm:flex-1">
              Aprobar
            </Button>
            <Button size="sm" variant="outline" disabled={!!trabajando} onClick={() => accion('rechazar', [s.id])} title="No vuelve a aparecer aunque intente de nuevo" className="max-sm:flex-1">
              Rechazar
            </Button>
            <Button size="sm" variant="ghost" disabled={!!trabajando} onClick={() => accion('ignorar', [s.id])} title="Se borra: si intenta entrar de nuevo, aparece otra vez">
              Ignorar
            </Button>
          </>
        )
      }
    />
  );

  const filaRegistro = (r: RegistroPropio) => (
    <Fila
      key={`registro-${r.id}`}
      data-registro={r.id}
      etiqueta={r.estado === 'completado' ? <Chip tono="verde">Registro completo</Chip> : <Chip>Se registró y no confirmó el mail</Chip>}
      titulo={
        <>
          {/* S4: sin negocio, el título es el mail (sin un "·" suelto) */}
          {tituloDeRegistro(r)}
          {r.negocio && <span className="font-normal text-ink-soft"> · {NOMBRE_PLANTILLA[r.plantilla] ?? r.plantilla}</span>}
        </>
      }
      detalle={[r.nombre, r.email, r.telefono, r.origen === 'google' ? 'con Google' : 'con mail'].filter(Boolean).join(' · ')}
      extra={r.estado === 'completado' ? `Se registró ${hace(r.created_at)}` : `Se registró ${hace(r.created_at)}. Si no confirma, no se crea la empresa.`}
      acciones={
        r.estado !== 'completado' ? (
          // CV-149: un registro que nunca se terminó (o uno de prueba) se puede borrar
          <Button
            size="sm"
            variant="ghost"
            className="text-rojo hover:text-rojo"
            data-borrar-registro
            onClick={async () => {
              if (!(await preguntar(`¿Borrar el registro de ${r.email}? Si vuelve a registrarse, empieza de cero.`, { titulo: 'Borrar el registro', si: 'Borrar' }))) return;
              try {
                await superApi.borrarRegistro(r.id);
                toast.success('Registro borrado');
                setRegistros((x) => (x ? { ...x, lista: x.lista.filter((y) => y.id !== r.id), total: Math.max(0, x.total - 1) } : x));
              } catch (e) {
                toast.error((e as Error).message);
              }
            }}
          >
            Borrar
          </Button>
        ) : r.workspace ? (
          <Button size="sm" variant="outline" asChild>
            <Link to={`/super/empresas/${r.workspace.id}`}>Ver la empresa{r.workspace.archivada_at ? ' (archivada)' : ''}</Link>
          </Button>
        ) : (
          <span className="text-2sm text-ink-soft">Empresa eliminada</span>
        )
      }
    />
  );

  // ─── Qué se muestra ──────────────────────────────────────────────────────

  const resuelto = ver === 'rechazados' || ver === 'terminados';
  const cargando = resuelto ? !extra : (ver !== 'pedidos' && ver !== 'registros' && !altas) || (ver !== 'altas' && ver !== 'registros' && !pedidos) || (ver !== 'altas' && ver !== 'pedidos' && !registros);

  let filas: React.ReactNode[] = [];
  if (resuelto && extra) {
    filas = extra.lista.map((x) => ('status' in x ? filaPedido(x, true) : filaRegistro(x)));
  } else if (!cargando) {
    if (ver === 'todo' || ver === 'altas') filas.push(...altasVistas.map(filaAlta));
    if (ver === 'todo' || ver === 'pedidos') {
      filas.push(...pedidosVistos.map((s) => filaPedido(s)));
      if (ver === 'todo' && pedidos) filas.push(<VerMas key="mas-pedidos" resto={pedidos.total - pedidosVistos.length} texto={pedidos.total - pedidosVistos.length === 1 ? 'pedido de acceso' : 'pedidos de acceso'} onVer={() => irA('pedidos')} />);
    }
    // S4: un registro sin confirmar no pide nada: va en su pestaña, no en "Todo" (ni suma al número del menú)
    if (ver === 'registros') filas.push(...registrosVistos.map(filaRegistro));
  }
  const paginado = ver === 'pedidos' ? pedidos : ver === 'registros' ? registros : resuelto ? extra : null;

  const nAltas = altas?.length;
  const nPedidos = pedidos?.total;
  const nRegistros = registros?.total;
  const pendientesEnPagina = ver === 'todo' || ver === 'pedidos' ? pedidosVistos : [];
  const todas = pendientesEnPagina.length > 0 && pendientesEnPagina.every((s) => marcadas.has(s.id));
  const elegidas = [...marcadas];

  const vacio: Record<Ver, { titulo: string; texto?: string }> = {
    todo: { titulo: filtro ? 'Nada con esa búsqueda' : 'No hay nada esperando', texto: filtro ? undefined : 'Cuando alguien pida el alta o intente entrar sin estar invitado, aparece acá.' },
    altas: { titulo: 'No hay altas esperando', texto: 'Cuando alguien se registre, aparece acá y te llega un mail para habilitarla.' },
    pedidos: { titulo: filtro ? 'Nada con esa búsqueda' : 'No hay pedidos de acceso', texto: 'Cuando alguien sin invitación intente entrar, aparece acá.' },
    registros: { titulo: 'No hay registros sin confirmar', texto: 'Los que se registran y no confirman el mail aparecen acá, para que sepas quiénes quedaron a mitad de camino.' },
    rechazados: { titulo: filtro ? 'Nada con esa búsqueda' : 'No hay pedidos rechazados' },
    terminados: { titulo: 'Todavía nadie terminó el registro' },
  };

  return (
    <div className="flex flex-col gap-4">
      <Titulo bajada="Lo que espera una respuesta tuya: altas para habilitar, personas que pidieron entrar y registros que quedaron a mitad de camino.">Pedidos</Titulo>

      {resuelto ? (
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="ghost" size="sm" onClick={() => irA('todo')} className="-ms-2">
            <ArrowLeft /> Volver a lo que espera
          </Button>
          <span className="text-2sm font-medium">{ver === 'rechazados' ? 'Pedidos rechazados' : 'Registros completos'}</span>
        </div>
      ) : (
        <Pastillas
          etiqueta="Qué ver"
          actual={ver}
          onCambio={irA}
          opciones={[
            { id: 'todo', nombre: 'Todo', n: nAltas !== undefined && nPedidos !== undefined ? numeroDePedidos(nAltas, nPedidos) : undefined },
            { id: 'altas', nombre: 'Altas', n: nAltas, tono: 'violeta' },
            { id: 'pedidos', nombre: 'Pedidos de acceso', n: nPedidos, tono: 'ambar' },
            { id: 'registros', nombre: 'Registros', n: nRegistros },
          ]}
        />
      )}

      {ver !== 'terminados' && (
        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-ink-faint" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por nombre o mail" className="w-full rounded-full border-transparent bg-caja-2 hover:bg-presionado/70 focus:bg-panel ps-8" aria-label="Buscar pedido" />
        </div>
      )}

      {marcadas.size > 0 && (
        <div className="sticky top-16 z-10 flex flex-wrap items-center gap-2 rounded-2xl border border-borde-suave bg-panel shadow-apoyado px-4 py-2.5 lg:top-4" data-barra-elegidos>
          <span className="text-2sm font-medium">{plural(marcadas.size, 'pedido elegido', 'pedidos elegidos')}</span>
          <Button size="sm" className="ms-auto" disabled={!!trabajando} onClick={() => setAprobar(elegidas)}>
            Aprobar
          </Button>
          <Button size="sm" variant="outline" disabled={!!trabajando} onClick={() => accion('rechazar', elegidas)}>
            Rechazar
          </Button>
          <Button size="sm" variant="ghost" disabled={!!trabajando} onClick={() => accion('ignorar', elegidas)}>
            Ignorar
          </Button>
        </div>
      )}

      {cargando ? (
        <Skeleton className="h-60 w-full rounded-xl" />
      ) : !filas.length ? (
        <Vacio icon={Inbox} titulo={vacio[ver].titulo} texto={vacio[ver].texto} />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-borde-suave bg-panel shadow-apoyado" data-pedidos>
          {pendientesEnPagina.length > 1 && (
            <label className="flex items-center gap-3 border-b border-line-soft px-4 py-2 text-2xs text-ink-soft">
              <input type="checkbox" className="size-4 accent-[var(--acento)]" checked={todas} onChange={() => setMarcadas(todas ? new Set() : new Set(pendientesEnPagina.map((s) => s.id)))} />
              Elegir los {pendientesEnPagina.length} pedidos de acceso de esta lista, para responderlos juntos
            </label>
          )}
          <ul className="flex flex-col divide-y divide-line-soft">{filas}</ul>
        </div>
      )}
      {paginado && <Paginas pagina={paginado.pagina} total={paginado.total} porPagina={paginado.por_pagina} onCambiar={setPagina} />}

      {!resuelto && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line-soft pt-3 text-2sm text-ink-soft">
          <button type="button" onClick={() => irA('rechazados')} className="hover:text-ink hover:underline">
            Ver los rechazados
          </button>
          <button type="button" onClick={() => irA('terminados')} className="hover:text-ink hover:underline">
            Ver los registros completos
          </button>
          <button type="button" onClick={limpiar} className="hover:text-ink hover:underline sm:ms-auto" title="Borra los rechazados, los pedidos de más de 30 días y los registros sin terminar de más de 14 días">
            Limpiar los pedidos viejos
          </button>
        </div>
      )}

      <Aprobar ids={aprobar} onCerrar={() => setAprobar(null)} onListo={cargarPedidos} />
    </div>
  );
}
