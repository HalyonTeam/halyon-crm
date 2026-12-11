import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useWorkspace } from '@/crm/hooks/use-workspace';
import { refreshUnreadNow, useSinLeerPorCanal } from '@/crm/lib/unread-store';
import { MessagesSquare, X } from '@/components/iconos';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import {
  comentariosApi,
  conversacionesApi,
  type CanalCharla,
  type Comentario,
  type Conversacion,
  type FiltroCharlas,
} from '@/lib/crm-api';
import { cn } from '@/lib/utils';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { useEsCompu } from '@/lib/pantalla';
import { Chat } from './chat';
import { CHARLAS_DE_PRUEBA, prepararBorrador } from './util';
import { CANALES, FILTROS, ListaCharlas, type AccionCharla, type VistaChats } from './lista';
import { DetalleComentario, ListaComentarios, type EstadoLista } from './comentarios';
import { PanelLateral } from './panel-lateral';
import { useCanales } from '@/crm/hooks/use-canales';
import { NuevaCharlaDialog } from './plantillas';
import { BotonCharlaDePrueba } from './charla-prueba';
import { AdministrarRespuestas } from './respuestas-rapidas';
import { tituloDePagina } from '@/lib/marca';
import { respaldo, useAlCambiar } from '@/lib/tiempo-real';

type DatosChat = Awaited<ReturnType<typeof conversacionesApi.get>>;

const INTERVALO_LISTA_MS = 8000;
const CLAVE_PANEL = 'halyon:charla-panel';

function leerPanel() {
  try {
    return localStorage.getItem(CLAVE_PANEL) !== '0';
  } catch {
    return true;
  }
}

function esFiltro(v: string | null): v is FiltroCharlas {
  return !!v && FILTROS.some((f) => f.id === v);
}

export function ConversacionesPage() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const { role } = useWorkspace();
  // Solo los chats (el mail tiene su contador en Correo)
  const { chats: sinLeerTotal } = useSinLeerPorCanal();
  const charla = params.get('charla');
  const filtro: FiltroCharlas = esFiltro(params.get('filtro'))
    ? (params.get('filtro') as FiltroCharlas)
    : 'abiertas';
  const canal = (CANALES.find((c) => c.id === params.get('canal'))?.id ?? null) as CanalCharla | null;
  // Varios WhatsApp o Instagram: filtrar por la cuenta (su clave)
  const cuenta = params.get('cuenta');
  // Bloque 16 bis: por tema (turnos, ventas o consulta)
  const tema = (['turnos', 'ventas', 'atencion'] as const).find((t) => t === params.get('tema')) ?? null;
  // Mensajes directos o comentarios de Instagram y Facebook
  const vista: VistaChats = params.get('vista') === 'comentarios' ? 'comentarios' : 'mensajes';
  const comentarioId = params.get('comentario');
  // Abre en Todos, como los mensajes: un comentario respondido desde la app de Instagram no desaparece (Maxi, 05/10)
  const estadoComentarios: EstadoLista = (['pendientes', 'ocultos'] as const).find((e) => e === params.get('estado')) ?? 'todos';
  const { porClave } = useCanales();
  const cuentaId = cuenta ? porClave.get(cuenta)?.id ?? null : null;
  const [comentarios, setComentarios] = useState<Comentario[]>([]);
  const [cargandoComentarios, setCargandoComentarios] = useState(true);
  const [charlas, setCharlas] = useState<Conversacion[]>([]);

  // En el celular la charla va a pantalla completa encima de la lista: la
  // lista de atrás no scrollea mientras tanto (si no, el dedo mueve lo que
  // no se ve y parece que la charla se trabó, P31).
  useEffect(() => {
    if (!charla || !window.matchMedia('(max-width: 1023px)').matches) return;
    document.documentElement.classList.add('charla-abierta');
    return () => document.documentElement.classList.remove('charla-abierta');
  }, [charla]);
  // CV-10: en el celular, Chats queda fijo entre la barra de arriba y la de
  // abajo y se mueve solo la lista (o los mensajes). La página no scrollea, así
  // Safari no esconde sus barras y el alto (100dvh) no cambia mientras se
  // scrollea: no vuelve el temblor de C2. El CSS está en globals.css (chats-fijo).
  useEffect(() => {
    document.documentElement.classList.add('chats-fijo');
    return () => document.documentElement.classList.remove('chats-fijo');
  }, []);
  const [cargando, setCargando] = useState(true);
  const [busqueda, setBusqueda] = useState('');
  const [q, setQ] = useState('');
  const [panel, setPanel] = useState(leerPanel);
  const [panelMovil, setPanelMovil] = useState(false);
  const esCompu = useEsCompu();
  const [datos, setDatos] = useState<DatosChat | null>(null);
  const [nueva, setNueva] = useState(false);
  const [telefonoNuevo, setTelefonoNuevo] = useState<string | null>(null);
  const empujado = useRef(false);
  const pedido = useRef(0);
  const [falloLista, setFalloLista] = useState(false);
  // Menos consultas (0070): la lista llega de a 50 y "Cargar más" suma otras 50.
  // Al recargar (tiempo real o respaldo) se piden tantas como ya se ven.
  const [hayMas, setHayMas] = useState(false);
  const [cargandoMas, setCargandoMas] = useState(false);
  const cuantas = useRef(50);

  useEffect(() => {
    document.title = tituloDePagina(`${sinLeerTotal ? `(${sinLeerTotal}) ` : ''}Chats`);
  }, [sinLeerTotal]);

  // Búsqueda con una pausa corta para no consultar en cada tecla
  useEffect(() => {
    const t = setTimeout(() => setQ(busqueda.trim()), 250);
    return () => clearTimeout(t);
  }, [busqueda]);

  const cargarLista = useCallback(async () => {
    const n = ++pedido.current;
    try {
      const r = await conversacionesApi.pagina(filtro, q, canal, { grupo: 'chats', cuenta, tema, limite: Math.min(300, Math.max(50, cuantas.current)) });
      if (n === pedido.current) {
        setCharlas(r.conversaciones);
        setHayMas(r.hay_mas);
        setFalloLista(false);
      }
    } catch {
      /* se reintenta en la próxima vuelta; mientras, se dice que falló (AU-56) */
      if (n === pedido.current) setFalloLista(true);
    } finally {
      if (n === pedido.current) setCargando(false);
    }
  }, [filtro, q, canal, cuenta, tema]);

  // El buscador también filtra los comentarios (por autor o texto)
  const comentariosFiltrados = useMemo(() => {
    const t = q.toLowerCase();
    if (!t) return comentarios;
    return comentarios.filter((c) => [c.autor_usuario, c.autor_nombre, c.texto, c.post_texto].some((v) => v?.toLowerCase().includes(t)));
  }, [comentarios, q]);

  // El comentario abierto sigue a la vista aunque salga del filtro (al
  // responderlo deja de estar "por responder" y se tiene que ver la respuesta)
  const [fueraDeLista, setFueraDeLista] = useState<Comentario | null>(null);
  const abiertoRef = useRef(comentarioId);
  abiertoRef.current = comentarioId;
  const cargarComentarios = useCallback(async () => {
    try {
      const lista = await comentariosApi.list(estadoComentarios, cuentaId);
      setComentarios(lista);
      const id = abiertoRef.current;
      if (id && !lista.some((c) => c.id === id)) {
        const otros = [...(estadoComentarios !== 'todos' ? await comentariosApi.list('todos', cuentaId) : []), ...(estadoComentarios !== 'ocultos' ? await comentariosApi.list('ocultos', cuentaId) : [])];
        setFueraDeLista(otros.find((c) => c.id === id) ?? null);
      } else setFueraDeLista(null);
    } catch {
      /* se reintenta en la próxima vuelta */
    } finally {
      setCargandoComentarios(false);
    }
  }, [estadoComentarios, cuentaId]);

  const comentarioAbierto = comentarioId ? (comentarios.find((c) => c.id === comentarioId) ?? (fueraDeLista?.id === comentarioId ? fueraDeLista : null)) : null;

  useEffect(() => {
    if (vista !== 'comentarios') return;
    setCargandoComentarios(true);
    cargarComentarios();
    // Menos consultas (05/10): con el tiempo real, cada 4 vueltas (60 s) de respaldo
    const toca = respaldo(4);
    const t = setInterval(() => document.visibilityState === 'visible' && toca() && cargarComentarios(), 15000);
    return () => clearInterval(t);
  }, [vista, cargarComentarios]);
  // CV-30: lo que cambia se ve al instante (con el canal andando); solo si se están mirando los comentarios
  const vistaRef = useRef(vista);
  vistaRef.current = vista;
  useAlCambiar(['charlas'], () => vistaRef.current === 'comentarios' && cargarComentarios());

  async function cargarMas() {
    if (cargandoMas || !hayMas) return;
    const n = pedido.current;
    setCargandoMas(true);
    try {
      const r = await conversacionesApi.pagina(filtro, q, canal, { grupo: 'chats', cuenta, tema, limite: 50, desde: charlas.length });
      if (n !== pedido.current) return;
      setCharlas((prev) => {
        const ya = new Set(prev.map((c) => c.id));
        const todas = [...prev, ...r.conversaciones.filter((c) => !ya.has(c.id))];
        cuantas.current = todas.length;
        return todas;
      });
      setHayMas(r.hay_mas);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setCargandoMas(false);
    }
  }

  useEffect(() => {
    setCargando(true);
    // Otro filtro o búsqueda: vuelve a las primeras 50
    cuantas.current = 50;
    cargarLista();
    // Menos consultas (05/10): con el tiempo real, la lista llega por el aviso y esto es respaldo cada 6 vueltas (48 s)
    const toca = respaldo(6);
    const t = setInterval(
      () => document.visibilityState === 'visible' && toca() && cargarLista(),
      INTERVALO_LISTA_MS,
    );
    const alVolver = () =>
      document.visibilityState === 'visible' && cargarLista();
    document.addEventListener('visibilitychange', alVolver);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', alVolver);
    };
  }, [cargarLista]);
  // CV-30: lo que cambia se ve al instante (con el canal andando)
  useAlCambiar(['charlas'], () => cargarLista());

  useEffect(() => {
    if (!charla) setDatos(null);
  }, [charla]);

  // Un mail que llega por un link viejo (?charla=…) se abre en Correo
  useEffect(() => {
    if (datos?.conversacion.canal === 'email' && charla) navigate(`/crm/correo?mail=${charla}`, { replace: true });
    if (params.get('canal') === 'email') navigate('/crm/correo', { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [datos, charla]);

  // Desde la ficha de un contacto: ?contacto=+549… abre su charla (o arma una nueva)
  const contactoPedido = params.get('contacto');
  useEffect(() => {
    if (!contactoPedido || cargando) return;
    const tel = contactoPedido.replace(/[^\d+]/g, '');
    // ?texto=… deja el mensaje listo para mandar (ej. la ubicación de una propiedad)
    const texto = params.get('texto');
    const p = new URLSearchParams(params);
    p.delete('contacto');
    p.delete('texto');
    void (async () => {
      // La lista trae de a 50: si no está entre las que se ven, se busca por el número
      const buscar = async (f: FiltroCharlas) => (await conversacionesApi.pagina(f, tel, null, { grupo: 'chats', limite: 20 }).catch(() => null))?.conversaciones.find((c) => c.contacto_ref === tel);
      const existente = charlas.find((c) => c.contacto_ref === tel) ?? (await buscar('abiertas')) ?? (await buscar('archivadas'));
      if (existente) {
        if (texto) prepararBorrador(existente.id, texto);
        p.set('charla', existente.id);
      } else {
        setTelefonoNuevo(tel);
        setNueva(true);
        if (texto)
          navigator.clipboard
            .writeText(texto)
            .then(() => toast.info('Copiamos el mensaje. Como es una charla nueva, primero va una plantilla; cuando te conteste, pegalo.'))
            .catch(() => {});
      }
      setParams(p, { replace: true });
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contactoPedido, cargando]);

  function cambiarParams(cambios: Record<string, string | null>, push = false) {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(cambios)) {
      if (v === null) p.delete(k);
      else p.set(k, v);
    }
    setParams(p, { replace: !push });
  }

  /** Menú de una charla en la lista (P17). */
  async function accionCharla(c: Conversacion, a: AccionCharla) {
    try {
      if (a.tipo === 'leida') await conversacionesApi.leida(c.id);
      else if (a.tipo === 'no-leida') await conversacionesApi.cambiar(c.id, { marcada_no_leida: true });
      else if (a.tipo === 'asignar') await conversacionesApi.cambiar(c.id, { asignada_a: a.a });
      else if (a.tipo === 'bot') await conversacionesApi.cambiar(c.id, a.pausado ? { bot_pausado: true } : { bot_pausado: false, derivada: false });
      else await conversacionesApi.cambiar(c.id, { estado: a.tipo === 'archivar' ? 'archivada' : 'abierta' });
      toast.success(
        a.tipo === 'asignar' ? (a.a ? 'Charla asignada' : 'Charla sin asignar') : a.tipo === 'archivar' ? 'Charla archivada' : a.tipo === 'desarchivar' ? 'Volvió a la bandeja' : a.tipo === 'bot' ? (a.pausado ? 'La tomaste vos: el agente no responde' : 'El agente vuelve a responder') : 'Listo',
      );
      cargarLista();
      refreshUnreadNow();
    } catch (err) {
      toast.error((err as Error).message);
    }
  }

  function abrir(id: string) {
    if (id === charla) return;
    // En el celular el chat se abre "encima": volver atrás lo cierra.
    empujado.current = !charla;
    cambiarParams({ charla: id }, !charla);
  }

  function volver() {
    if (empujado.current) {
      empujado.current = false;
      navigate(-1);
    } else cambiarParams({ charla: null });
  }

  function alternarPanel() {
    if (window.matchMedia('(min-width: 1280px)').matches) {
      setPanel((v) => {
        try {
          localStorage.setItem(CLAVE_PANEL, v ? '0' : '1');
        } catch {
          /* sin almacenamiento: queda solo en esta pestaña */
        }
        return !v;
      });
    } else setPanelMovil(true);
  }

  /**
   * C4: ver los datos del contacto sin dejar la charla. En la compu grande
   * abre el panel del costado (si ya estaba abierto, lo marca); en las más
   * chicas, un panel encima a la derecha, y en el celular una hoja desde abajo.
   */
  const panelRef = useRef<HTMLElement>(null);
  function abrirFicha() {
    if (window.matchMedia('(min-width: 1280px)').matches) {
      if (!panel) {
        setPanel(true);
        try {
          localStorage.setItem(CLAVE_PANEL, '1');
        } catch {
          /* sin almacenamiento */
        }
      }
      requestAnimationFrame(() => {
        const el = panelRef.current;
        if (!el) return;
        el.scrollTo({ top: 0, behavior: 'smooth' });
        el.dataset.resaltado = '1';
        setTimeout(() => delete el.dataset.resaltado, 900);
      });
    } else setPanelMovil(true);
  }

  const resumen = charlas.find((c) => c.id === charla) ?? null;
  const recargarDatos = useCallback(async () => {
    if (!charla) return;
    try {
      setDatos(await conversacionesApi.get(charla));
    } catch {
      /* el chat vuelve a intentar solo */
    }
    cargarLista();
  }, [charla, cargarLista]);

  const panelContenido = datos && (
    <PanelLateral
      conv={datos.conversacion}
      oportunidades={datos.oportunidades}
      soloLectura={role === 'viewer'}
      onCambio={recargarDatos}
    />
  );

  // En la compu, Chats ocupa exactamente la pantalla y solo se mueven la lista y la charla: queda
  // pegado arriba (el aviso de avisos, si está, se va con el primer scroll) y anula el espacio de
  // abajo que el marco deja para el botón de Pipo (antes se desplazaba toda la página).
  // En el celular (CV-10) llena el espacio entre las dos barras (chats-fijo, globals.css).
  return (
    <div data-marco-chats className="flex min-h-0 flex-1 max-lg:-mb-[calc(var(--barra-abajo)+env(safe-area-inset-bottom,0px))] lg:sticky lg:top-0 lg:h-[calc(100dvh-var(--barra-soporte,0px)-var(--carteles-arriba,0px)-var(--marco))] lg:min-h-0 lg:flex-none">
      <ListaCharlas
        className={cn(
          'w-full lg:w-[340px] lg:shrink-0 lg:border-r lg:border-line-soft xl:w-[360px]',
          (vista === 'mensajes' ? charla : comentarioId) && 'hidden lg:flex',
        )}
        charlas={charlas}
        cargando={cargando}
        fallo={falloLista}
        hayMas={hayMas}
        cargandoMas={cargandoMas}
        onCargarMas={cargarMas}
        activa={charla}
        filtro={filtro}
        onFiltro={(f) => cambiarParams({ filtro: f === 'abiertas' ? null : f })}
        canal={canal}
        onCanal={(c) => cambiarParams({ canal: c, cuenta: null })}
        cuenta={cuenta}
        onCuenta={(c) => cambiarParams({ cuenta: c })}
        tema={tema}
        onTema={(t) => cambiarParams({ tema: t })}
        onLimpiar={() => cambiarParams({ canal: null, cuenta: null, tema: null, filtro: null })}
        vista={vista}
        onVista={(v) => cambiarParams({ vista: v === 'comentarios' ? 'comentarios' : null, charla: null, comentario: null, estado: null, cuenta: null, canal: null, tema: null })}
        contenido={
          vista === 'comentarios'
            ? ({ eligiendo, elegidas, alternar }) => (
                <ListaComentarios
                  comentarios={comentariosFiltrados}
                  cargando={cargandoComentarios}
                  activo={comentarioId}
                  estado={estadoComentarios}
                  onEstado={(e) => cambiarParams({ estado: e === 'todos' ? null : e, comentario: null })}
                  onAbrir={(id) => (eligiendo ? alternar(id) : cambiarParams({ comentario: id }, !comentarioId))}
                  eligiendo={eligiendo}
                  elegidas={elegidas}
                />
              )
            : undefined
        }
        onAccion={role === 'viewer' ? undefined : accionCharla}
        busqueda={busqueda}
        onBusqueda={setBusqueda}
        onAbrir={abrir}
        onNueva={() => setNueva(true)}
        extra={CHARLAS_DE_PRUEBA ? <BotonCharlaDePrueba onAbrir={(id) => { cargarLista(); abrir(id); }} /> : undefined}
        sinLeerTotal={sinLeerTotal}
      />

      {vista === 'comentarios' ? (
        comentarioAbierto ? (
          <div className="fixed inset-x-0 top-[var(--barra-soporte,0px)] bottom-0 z-40 flex overscroll-none bg-paper lg:static lg:z-auto lg:min-w-0 lg:flex-1">
            <DetalleComentario
              key={comentarioId}
              comentario={comentarioAbierto}
              onVolver={() => cambiarParams({ comentario: null })}
              onCambio={cargarComentarios}
            />
          </div>
        ) : (
          <div className="hidden flex-1 flex-col items-center justify-center gap-3 bg-paper p-10 text-center lg:flex">
            <MessagesSquare className="size-8 text-ink-faint" strokeWidth={1.5} />
            <p className="text-base font-medium">Elegí un comentario para responderlo</p>
            <p className="max-w-sm text-2sm text-ink-soft">Podés contestar en público, debajo del comentario, o mandarle un mensaje privado.</p>
          </div>
        )
      ) : charla ? (
        <div className="fixed inset-x-0 top-[var(--barra-soporte,0px)] bottom-0 z-40 flex overscroll-none bg-paper lg:static lg:z-auto lg:min-w-0 lg:flex-1">
          <Chat
            key={charla}
            convId={charla}
            resumen={resumen}
            onVolver={volver}
            onCambio={cargarLista}
            onFicha={abrirFicha}
            onDatos={setDatos}
          />
          {panel && (
            <aside
              ref={panelRef}
              aria-label="Datos del contacto"
              data-panel-contacto
              className="hidden w-[320px] shrink-0 overflow-y-auto border-l border-line-soft bg-sheet transition-shadow duration-300 data-[resaltado]:shadow-[inset_3px_0_0_var(--ink)] xl:block"
            >
              <div className="sticky top-0 z-[1] flex h-12 items-center justify-between bg-sheet/90 px-4 backdrop-blur-sm">
                <span className="text-sm font-semibold">Ficha</span>
                <button type="button" onClick={alternarPanel} aria-label="Cerrar la ficha" className="flex size-8 items-center justify-center rounded-full text-ink-soft hover:bg-caja hover:text-ink">
                  <X className="size-4" />
                </button>
              </div>
              {panelContenido}
            </aside>
          )}
        </div>
      ) : (
        <div className="hidden flex-1 flex-col items-center justify-center gap-3 bg-paper p-10 text-center lg:flex">
          <MessagesSquare className="size-8 text-ink-faint" strokeWidth={1.5} />
          <p className="text-base font-medium">
            Elegí una charla para verla acá
          </p>
          <p className="max-w-sm text-2sm text-ink-soft">
            {sinLeerTotal
              ? `Tenés ${sinLeerTotal === 1 ? 'una charla' : `${sinLeerTotal} charlas`} sin leer.`
              : 'Estás al día: no hay mensajes sin leer.'}
          </p>
        </div>
      )}

      {/* C4: en el celular, una hoja desde abajo; en compus chicas, un panel a la derecha */}
      <Sheet open={panelMovil} onOpenChange={setPanelMovil}>
        <SheetContent
          side={esCompu ? 'right' : 'bottom'}
          className={cn(
            'overflow-y-auto p-0',
            esCompu ? 'w-full max-w-sm sm:max-w-sm' : 'max-h-[88dvh] rounded-t-2xl border-line-soft pb-[env(safe-area-inset-bottom)]',
          )}
          data-hoja-contacto
          // Que no se abra el teclado solo al mostrar los datos
          onOpenAutoFocus={(e) => e.preventDefault()}
        >
          {!esCompu && <span aria-hidden="true" className="mx-auto mt-2 -mb-3 block h-1 w-10 shrink-0 rounded-full bg-line-strong" />}
          <SheetTitle className="sr-only">Datos del contacto</SheetTitle>
          <SheetDescription className="sr-only">Sus datos, sin dejar la charla</SheetDescription>
          {panelContenido}
        </SheetContent>
      </Sheet>

      <NuevaCharlaDialog
        open={nueva}
        onOpenChange={setNueva}
        charlas={charlas}
        onAbrir={(id) => abrir(id)}
        telefonoInicial={telefonoNuevo}
      />
      {/* Respuestas rápidas (FB-G10): los links viejos de Configuración llegan con ?respuestas=1 */}
      <AdministrarRespuestas
        open={params.get('respuestas') === '1'}
        onOpenChange={(v) => {
          if (v) return;
          const p = new URLSearchParams(params);
          p.delete('respuestas');
          setParams(p, { replace: true });
        }}
      />
    </div>
  );
}
