/**
 * Configuración → Laboratorio de Pipo (P4, Bloque 16 de la etapa 5): todo lo
 * de practicar y afinar en un solo lugar.
 *  - Cómo responde (dueños y administradores, va primero desde el 04/10): el
 *    tono a un toque, la prueba del agente ahí mismo con mensajes típicos del
 *    rubro, las correcciones, las instrucciones, el saludo y el cierre, y
 *    cuándo responde y a quién deriva.
 *  - Prueba automática (el laboratorio del agente): Pipo lo prueba con
 *    clientes inventados.
 *  - Practicar charlas (antes en el panel de Pipo): para todos, según el
 *    rubro y el tipo de negocio (un restaurante practica reservas de mesa).
 * Automatizaciones queda solo con prender y apagar. La pestaña va en
 * ?pestana= (instrucciones · agente · practicar; "probar" lleva a instrucciones).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ChevronDown, GraduationCap, RotateCcw, SendHorizontal, Lightbulb } from '@/components/iconos';
import { toast } from 'sonner';
import { useWorkspace } from '@/crm/hooks/use-workspace';
import { useWorkspaceFeatures } from '@/crm/hooks/use-workspace-features';
import { claveMemoria, guardarMemoria, leerMemoria, paraMandar, type ItemPipo } from '@/crm/lib/pipo-memoria';
import { ejemploCliente, mensajesDeEjemplo, PRACTICAS, practicasDe, pestanaLab, pestanasLab, textoPractica, type PestanaLab } from '@/crm/lib/pipo-rubro';
import { negocioDeEjemplo, tipoDe } from '@/crm/lib/turnos-tipo';
import { ajustesApi, asistenteApi, type AjustesBot, type CorreccionBot, type EstadoPrueba, type OpcionesBot, type PracticaPipo, type RespuestasAsistente, type TareaBot, type TratoBot } from '@/lib/crm-api';
import { cn } from '@/lib/utils';
import { PIPO, PipoCara } from '@/components/halyon/pipo';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { TextoIA } from '@/crm/components/texto-ia';
import { AprenderDeCharlas, EntrevistaPipo } from './entrevista-pipo';
import { TONOS } from './bot-asistente';

/** CV-121 (10/10): cómo les habla el agente a los clientes (lo elige el negocio). */
const TRATOS: { id: TratoBot; nombre: string; ejemplo: string }[] = [
  { id: 'vos', nombre: 'Vos', ejemplo: '¡Hola! ¿Querés que te pase los horarios?' },
  { id: 'tu', nombre: 'Tú', ejemplo: '¡Hola! ¿Quieres que te pase los horarios?' },
  { id: 'usted', nombre: 'Usted', ejemplo: '¡Hola! ¿Quiere que le pase los horarios?' },
];
import { BotDelNumero, EditorDerivar, EditorHorarioBot } from './bot-numero';
import { hayQueElegirNumero, numeroElegido } from '@/crm/lib/bot-numero';
import { Correcciones, CorregirRespuesta, LaboratorioDelAgente, type Correccion } from './laboratorio';
import { Segmentado } from '@/components/halyon/pestanas';
import { Bloque } from './piezas';
import { EnLosComentarios } from './en-los-comentarios';
import { pastilla } from './estilos';

// ─── Practicar charlas ───────────────────────────────────────────────────────

function Practicar() {
  const { workspace, me, permisos, role } = useWorkspace();
  const { hasAI } = useWorkspaceFeatures();
  const gestion = role === 'owner' || role === 'admin';
  const clave = claveMemoria(workspace?.id, me?.id);
  const propias = practicasDe({ plantillas: workspace?.plantillas, tipo: tipoDe(workspace) });
  const inicial = leerMemoria(clave);
  const [items, setItems] = useState<ItemPipo[]>(inicial.practica);
  const [semilla, setSemilla] = useState(inicial.semilla);
  const [corregida, setCorregida] = useState(inicial.corregida);
  const [elegida, setElegida] = useState<PracticaPipo | null>(inicial.practicaElegida && propias.includes(inicial.practicaElegida) ? inicial.practicaElegida : null);
  const [enCurso, setEnCurso] = useState<PracticaPipo | null>(null);
  const [texto, setTexto] = useState('');
  const [pensando, setPensando] = useState(false);
  const fin = useRef<HTMLDivElement>(null);
  const actual = elegida ?? enCurso ?? propias[0];

  // Queda al recargar (F3): la misma memoria que el panel de Pipo, sin pisar su charla
  useEffect(() => {
    if (!clave) return;
    guardarMemoria(clave, { ...leerMemoria(clave), practica: items, semilla, corregida, practicaElegida: elegida });
  }, [clave, items, semilla, corregida, elegida]);

  useEffect(() => {
    const caja = fin.current?.parentElement;
    if (caja) caja.scrollTop = caja.scrollHeight;
  }, [items, pensando]);

  async function practicar(t: string | null, cual: PracticaPipo | null = elegida) {
    const base = t === null ? [] : [...items, { rol: 'usuario' as const, texto: t }];
    const nuevaSemilla = t === null ? Math.floor(Math.random() * 48) : semilla;
    if (t === null) {
      setSemilla(nuevaSemilla);
      setCorregida(false);
    }
    setItems(base);
    setPensando(true);
    try {
      const r = await asistenteApi.conversar({ modo: 'entrenador', semilla: nuevaSemilla, mensajes: paraMandar(base), contexto: {}, practica: cual });
      if (r.practica) setEnCurso(r.practica);
      setItems((xs) => [...xs, { rol: 'asistente', texto: r.texto }]);
      if (r.termino) setCorregida(true);
    } catch (e) {
      toast.error((e as Error).message);
      if (t !== null) setItems((xs) => xs.slice(0, -1));
    } finally {
      setPensando(false);
    }
  }

  if (!hasAI || !permisos.asistente) {
    return (
      <div className="rounded-2xl border border-borde-suave bg-panel shadow-apoyado p-4 sm:p-6" data-lab-sin-ia>
        <p className="text-base font-medium">{!hasAI ? 'La IA está apagada para tu empresa' : 'El asistente no está habilitado para tu rol'}</p>
        <p className="mt-1 text-2sm text-ink-soft">
          {!hasAI ? `Se prende en Configuración → Automatizaciones.${gestion ? '' : ' Pedíselo a quien administra el CRM.'}` : 'Lo habilita el dueño en Equipo y permisos.'}
        </p>
        {!hasAI && gestion && (
          <Button size="sm" variant="outline" asChild className="mt-3">
            <Link to="/crm/ajustes?seccion=automatizaciones">Ir a Automatizaciones</Link>
          </Button>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col overflow-hidden rounded-2xl border border-borde-suave bg-panel shadow-apoyado" data-practicar>
      <div className="flex max-h-[520px] min-h-64 flex-col gap-3 overflow-y-auto bg-paper px-4 py-4">
        {!items.length ? (
          <div className="flex flex-col gap-3 pt-1">
            <div className="flex items-center gap-2">
              <PipoCara tamano="md" />
              <p className="text-base font-semibold">Practicá una charla</p>
            </div>
            {propias.length > 1 && (
              <div className="flex flex-wrap items-center gap-2" role="radiogroup" aria-label="Qué querés practicar">
                <span className="text-2sm text-ink-soft">¿Qué querés practicar?</span>
                {propias.map((p) => (
                  <button
                    key={p}
                    type="button"
                    role="radio"
                    aria-checked={actual === p}
                    data-practica={p}
                    onClick={() => setElegida(p)}
                    className={pastilla(actual === p)}
                  >
                    {PRACTICAS[p].nombre}
                  </button>
                ))}
              </div>
            )}
            <p className="text-2sm text-ink-soft" data-practica-texto>
              {textoPractica(actual)}
            </p>
            <Button className="self-start" onClick={() => practicar(null, elegida ?? (propias.length > 1 ? actual : null))} disabled={pensando}>
              <GraduationCap /> Empezar
            </Button>
          </div>
        ) : (
          items.map((m, i) => (
            <div key={i} className={cn('flex', m.rol === 'usuario' ? 'justify-end' : 'justify-start')}>
              <div className={cn('max-w-[88%] rounded-2xl px-3.5 py-2 text-sm leading-relaxed', m.rol === 'usuario' ? 'rounded-br-md bg-paper-3/80 text-ink' : 'rounded-bl-md border border-line-soft bg-sheet')}>
                {m.rol === 'usuario' ? <p className="whitespace-pre-wrap">{m.texto}</p> : <TextoIA texto={m.texto} />}
              </div>
            </div>
          ))
        )}
        {pensando && (
          <div className="flex items-center gap-1.5 px-1 text-2sm text-ink-soft" aria-live="polite">
            <PipoCara tamano="sm" className="animate-pulse" /> Escribiendo…
          </div>
        )}
        {items.length > 0 && (
          <div className="flex flex-wrap gap-2 pt-1">
            {!corregida ? (
              items.length >= 3 && (
                <Button size="sm" variant="outline" disabled={pensando} onClick={() => practicar('terminar')} data-corregirme>
                  Terminar y corregirme
                </Button>
              )
            ) : (
              <Button size="sm" variant="outline" onClick={() => setItems([])} data-practicar-otra>
                <RotateCcw /> Practicar otra
              </Button>
            )}
          </div>
        )}
        <div ref={fin} />
      </div>
      {items.length > 0 && !corregida && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!texto.trim() || pensando) return;
            const t = texto.trim();
            setTexto('');
            practicar(t);
          }}
          className="flex items-center gap-2 border-t border-line-soft bg-sheet p-2"
        >
          <Input value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Respondele al cliente" aria-label="Respondele al cliente" className="border-0 shadow-none focus-visible:ring-0" />
          <Button type="submit" size="icon" disabled={!texto.trim() || pensando} aria-label="Mandar">
            <SendHorizontal className="size-4" />
          </Button>
        </form>
      )}
    </div>
  );
}

// ─── Probar el agente ───────────────────────────────────────────────────────────

type Linea = {
  rol: 'cliente' | 'bot';
  texto: string;
  haria?: { que: string; datos: Record<string, unknown> }[];
  /** Bloque 16 bis: el tema que detectó (con varias tareas) y si cambió. */
  tema?: { nombre: string; cambio: boolean } | null;
};

function detalle(d: Record<string, unknown>) {
  const partes: string[] = [];
  if (d.semaforo) partes.push(`semáforo ${d.semaforo}`);
  if (d.necesidad) partes.push(String(d.necesidad));
  if (d.rubro) partes.push(String(d.rubro));
  if (d.persona) partes.push(String(d.persona));
  if (d.motivo) partes.push(String(d.motivo));
  if (d.servicio) partes.push(String(d.servicio));
  if (d.dia) partes.push(String(d.dia));
  if (d.inicio) partes.push(new Intl.DateTimeFormat('es-AR', { weekday: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(String(d.inicio))));
  return partes.join(', ');
}

function Probar({ prompt, opciones, ejemplo, ejemplos = [], onCorrecciones, cuentaId = null }: { prompt: string; opciones?: OpcionesBot; ejemplo: string; /** Mensajes típicos del rubro para probar con un toque */ ejemplos?: string[]; onCorrecciones: (c: CorreccionBot[]) => void; cuentaId?: string | null }) {
  const [lineas, setLineas] = useState<Linea[]>([]);
  const [texto, setTexto] = useState('');
  const [pensando, setPensando] = useState(false);
  // El contacto y la oportunidad "de prueba" que el agente va armando (D1): así responde igual que con un cliente real
  const [estado, setEstado] = useState<EstadoPrueba | null>(null);
  const [corregir, setCorregir] = useState<(Correccion & { indice: number }) | null>(null);
  const fin = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const caja = fin.current?.parentElement;
    if (caja) caja.scrollTop = caja.scrollHeight;
  }, [lineas, pensando]);

  async function mandar(e: React.FormEvent | null, directo?: string) {
    e?.preventDefault();
    const escrito = (directo ?? texto).trim();
    if (!escrito || pensando) return;
    const nuevas = [...lineas, { rol: 'cliente' as const, texto: escrito }];
    setLineas(nuevas);
    setTexto('');
    setPensando(true);
    try {
      const r = await ajustesApi.probarBot(
        nuevas.map(({ rol, texto: t }) => ({ rol, texto: t })),
        prompt.trim() || null,
        opciones,
        estado,
        cuentaId,
      );
      setEstado(r.estado ?? null);
      setLineas((xs) => [...xs, { rol: 'bot', texto: r.respuesta || '(no respondió)', haria: r.haria, tema: r.tema }]);
    } catch (err) {
      toast.error((err as Error).message);
      setLineas((xs) => xs.slice(0, -1));
      // AU-18: lo escrito vuelve al cuadro, así no se pierde si falla la IA
      setTexto(escrito);
    } finally {
      setPensando(false);
    }
  }

  return (
    <div className="flex flex-col overflow-hidden rounded-md border border-line-soft" data-probar-agente>
      <div className="flex max-h-[460px] min-h-52 flex-col gap-2 overflow-y-auto bg-paper px-3 py-3">
        {!lineas.length && (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 px-1 py-6 text-center">
            <p className="text-2sm text-ink-soft">Escribí abajo como si fueras un cliente, o probá con uno de estos:</p>
            {ejemplos.length > 0 && (
              <div className="flex flex-wrap justify-center gap-2">
                {ejemplos.map((x) => (
                  <button key={x} type="button" disabled={pensando} onClick={() => mandar(null, x)} className="inline-flex h-8 items-center rounded-full border border-line-soft bg-sheet px-3 text-2sm text-ink transition-colors hover:border-line-strong lg:h-7" data-ejemplo-cliente>
                    {x}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        {lineas.map((l, i) => (
          <div key={i} className={cn('flex flex-col gap-1', l.rol === 'cliente' ? 'items-start' : 'items-end')}>
            <div
              className={cn(
                'max-w-[85%] rounded-2xl px-3 py-2 text-sm whitespace-pre-wrap',
                l.rol === 'cliente' ? 'rounded-tl-md border border-line-soft bg-sheet' : 'rounded-tr-md bg-[color-mix(in_oklab,var(--violet-ink)_11%,var(--sheet))]',
              )}
            >
              {l.texto}
            </div>
            {l.tema && (
              <span className="inline-flex items-center gap-1.5 text-2xs text-ink-soft" data-prueba-tema>
                <span className="rounded-full bg-paper-3 px-2 py-px font-medium text-ink">{l.tema.nombre}</span>
                {l.tema.cambio && 'cambió de tema'}
              </span>
            )}
            {l.haria?.map((h, j) => (
              <span key={j} className="inline-flex max-w-[85%] items-center gap-1.5 text-2xs text-ink-soft">
                <Lightbulb className="size-3 shrink-0 text-violeta" /> {h.que}
                {detalle(h.datos) && <span className="truncate">: {detalle(h.datos)}</span>}
              </span>
            ))}
            {l.rol === 'bot' && !pensando && (
              <button
                type="button"
                data-corregir-linea
                className="text-2xs font-medium text-ink-soft underline-offset-2 hover:text-ink hover:underline"
                onClick={() => {
                  const cliente = [...lineas.slice(0, i)].reverse().find((x) => x.rol === 'cliente')?.texto ?? '';
                  setCorregir({ cliente, respondio: l.texto, indice: i });
                }}
              >
                Corregir
              </button>
            )}
            {corregir?.indice === i && (
              <div className="w-full">
                <CorregirRespuesta
                  pedido={corregir}
                  onListo={(c) => {
                    onCorrecciones(c);
                    setCorregir(null);
                  }}
                  onCancelar={() => setCorregir(null)}
                />
              </div>
            )}
          </div>
        ))}
        {pensando && <p className="self-end text-2xs text-ink-soft">El agente está escribiendo…</p>}
        <div ref={fin} />
      </div>
      <form onSubmit={(e) => mandar(e)} className="flex items-center gap-2 border-t border-line-soft bg-sheet p-2">
        <Input value={texto} onChange={(e) => setTexto(e.target.value)} placeholder={ejemplo} aria-label="Mensaje del cliente" className="border-0 shadow-none focus-visible:ring-0" />
        {lineas.length > 0 && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => {
              setLineas([]);
              setEstado(null);
              setCorregir(null);
            }}
            aria-label="Empezar de nuevo"
            title="Empezar de nuevo"
          >
            <RotateCcw className="size-4" />
          </Button>
        )}
        <Button type="submit" size="icon" disabled={!texto.trim() || pensando} aria-label="Mandar">
          <SendHorizontal className="size-4" />
        </Button>
      </form>
    </div>
  );
}

// ─── Lo del agente (dueños y administradores) ──────────────────────────────────

/**
 * Cómo responde (con la prueba del agente) y la Prueba automática. Queda
 * montado mientras se cambia de pestaña, así las instrucciones sin guardar
 * se pueden probar también en la prueba automática.
 */
function LoDelBot({ pestana }: { pestana: PestanaLab }) {
  const { workspace } = useWorkspace();
  const tipo = tipoDe(workspace);
  const [params, setParams] = useSearchParams();
  const [bot, setBot] = useState<AjustesBot | null>(null);
  const [prompt, setPrompt] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [cambiandoTono, setCambiandoTono] = useState(false);
  // Asistente (P25): con preguntas o escribiendo las instrucciones a mano
  const [modo, setModo] = useState<'entrevista' | 'avanzado' | null>(null);
  const [pendiente, setPendiente] = useState<(OpcionesBot & { asistente: RespuestasAsistente }) | null>(null);
  // Correcciones (D3) y saludo y cierre propios (D2)
  const [correcciones, setCorrecciones] = useState<CorreccionBot[]>([]);
  const [saludo, setSaludo] = useState('');
  const [cierre, setCierre] = useState('');

  const cargar = useCallback(async () => {
    try {
      const b = await ajustesApi.bot();
      setBot(b);
      setPrompt(b.prompt || b.prompt_por_defecto);
      setCorrecciones(b.correcciones ?? []);
      setSaludo(b.opciones.saludo ?? '');
      setCierre(b.opciones.cierre ?? '');
    } catch (e) {
      toast.error((e as Error).message);
    }
  }, []);

  useEffect(() => {
    cargar();
  }, [cargar]);

  async function guardar(c: Parameters<typeof ajustesApi.guardarBot>[0], aviso: string) {
    setGuardando(true);
    try {
      const b = await ajustesApi.guardarBot(c);
      setBot(b);
      toast.success(aviso);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setGuardando(false);
    }
  }

  if (pestana === 'practicar') return null;
  if (!bot) {
    return (
      <div className="flex flex-col gap-5">
        <Skeleton className="h-32 w-full rounded-xl" />
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
    );
  }

  // Bloque 16 bis: con dos o más WhatsApp, cada uno con su agente (el selector aparece solo ahí)
  const cuentas = bot.bot_por_cuenta;
  const conNumeros = hayQueElegirNumero(cuentas);
  const numeroId = numeroElegido(params.get('numero'), cuentas);
  const numero = numeroId ? cuentas.find((c) => c.id === numeroId) ?? null : null;
  const elegirNumero = (id: string | null) => {
    const p = new URLSearchParams(params);
    if (id) p.set('numero', id);
    else p.delete('numero');
    setParams(p, { replace: true });
  };
  const selector = conNumeros && (
    <div className="flex flex-wrap items-center gap-2" role="radiogroup" aria-label="Qué número" data-selector-numero>
      <span className="text-2sm text-ink-soft">Número:</span>
      {[{ id: null as string | null, nombre: 'General (todos)', detalle: null as string | null }, ...cuentas.map((c) => ({ id: c.id as string | null, nombre: c.nombre, detalle: c.tareas_texto }))].map((c) => (
        <button
          key={c.id ?? 'general'}
          type="button"
          role="radio"
          aria-checked={numeroId === c.id}
          onClick={() => elegirNumero(c.id)}
          data-numero={c.id ?? 'general'}
          className={pastilla(numeroId === c.id)}
        >
          {c.nombre}
          {c.detalle && <span className={cn('font-normal', numeroId === c.id ? 'text-violeta/80' : 'text-ink-faint')}>· {c.detalle}</span>}
        </button>
      ))}
    </div>
  );
  // En "Probar" y en el laboratorio, las instrucciones sin guardar de la general solo valen para la general
  const promptGuardado = bot.prompt || bot.prompt_por_defecto;
  const cambioPrompt = prompt.trim() !== promptGuardado.trim();
  // Empresa nueva (nunca tocó las instrucciones): arranca con las preguntas
  // 05/10: la entrevista con Pipo es la forma recomendada de arrancar
  const modoActual = modo ?? (!bot.prompt && !bot.opciones.asistente ? 'entrevista' : 'avanzado');
  const tratoActual = pendiente?.trato ?? bot.opciones.trato;
  const hayCambios = cambioPrompt || !!pendiente;
  const opcionesSinGuardar = pendiente ? { sin_precios: pendiente.sin_precios, responsable: pendiente.responsable, ...(pendiente.trato ? { trato: pendiente.trato } : {}) } : undefined;
  const sinIA = !bot.ia_prendida && (
    <p className="rounded-md bg-ambar-bg px-3 py-2 text-2sm text-ambar">
      La IA está apagada: para probar el agente, prendela en{' '}
      <Link to="/crm/ajustes?seccion=automatizaciones" className="font-medium underline underline-offset-2">
        Automatizaciones
      </Link>
      .
    </p>
  );

  const asistenteActual = pendiente?.asistente ?? bot.opciones.asistente;
  const tonoActual = asistenteActual?.tono ?? null;
  // Sin respuestas guardadas pero con las instrucciones de fábrica, el tono también se elige con un toque
  const tonoATocar = !!asistenteActual || (!bot.prompt && !cambioPrompt);
  const respuestasBase: RespuestasAsistente = asistenteActual ?? {
    que_hace: workspace?.negocio?.descripcion ?? '',
    donde: workspace?.negocio?.ciudad ?? '',
    da_precios: !bot.opciones.sin_precios,
    responsable: bot.opciones.responsable ?? '',
  };
  const daPrecios = pendiente ? !pendiente.sin_precios : !bot.opciones.sin_precios;
  const responsable = (pendiente ? pendiente.responsable : bot.opciones.responsable) || null;
  const ejemplos = mensajesDeEjemplo({ plantillas: workspace?.plantillas, tipo });

  // El tono se cambia con un toque: se vuelven a armar las instrucciones con las mismas respuestas
  async function cambiarTono(tono: NonNullable<RespuestasAsistente['tono']>) {
    if (!tonoATocar || tonoActual === tono) return;
    setCambiandoTono(true);
    try {
      const respuestas = { ...respuestasBase, tono };
      setPrompt(await ajustesApi.armarBot(respuestas));
      setPendiente({ sin_precios: !respuestas.da_precios, responsable: respuestas.responsable?.trim() || null, asistente: respuestas });
      toast.success('Listo. Probalo abajo y, si te gusta, guardalo.');
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setCambiandoTono(false);
    }
  }

  const porDefecto = bot.prompt_por_defecto;
  async function guardarInstrucciones() {
    await guardar(
      {
        ...(cambioPrompt ? { prompt: prompt.trim() === porDefecto.trim() ? '' : prompt } : {}),
        ...(pendiente ? { sin_precios: pendiente.sin_precios, responsable: pendiente.responsable ?? null, asistente: pendiente.asistente, ...(pendiente.trato ? { trato: pendiente.trato } : {}) } : {}),
      },
      'Instrucciones guardadas',
    );
    setPendiente(null);
  }
  const descartar = () => {
    setPrompt(promptGuardado);
    setPendiente(null);
  };

  if (pestana === 'agente') {
    return (
      <Bloque
        titulo={`Prueba automática, con ${PIPO}`}
        ayuda={`Antes de prender el agente: ${PIPO} lo prueba con ${bot.laboratorio.casos} clientes inventados de tu rubro (los típicos y los difíciles) y te dice en cuáles responde bien, en cuáles pide datos o deriva, y en cuáles inventó o no supo. No se manda nada a nadie; usa la IA de la empresa.`}
      >
        <div className="flex flex-col gap-4">
          {selector}
          <LaboratorioDelAgente key={numeroId ?? 'general'} casos={bot.laboratorio.casos} prompt={numero ? '' : prompt} opciones={numero ? undefined : opcionesSinGuardar} sinGuardar={numero ? false : hayCambios} iaPrendida={bot.ia_prendida} onCorrecciones={setCorrecciones} cuentaId={numeroId} nombreNumero={numero?.nombre ?? null} />
        </div>
      </Bloque>
    );
  }

  if (numero) {
    return (
      <div className="flex flex-col gap-5">
        {selector}
        <Bloque titulo={`Así responde ${numero.nombre}`} ayuda={`Escribí como si fueras un cliente. Responde como ${numero.nombre} (${numero.tareas_texto.toLowerCase()}), con lo que tenga propio y lo demás de la general. No se manda ni se guarda nada.`}>
          {sinIA}
          <Probar key={numeroId} prompt={numero.bot.prompt ?? ''} ejemplos={ejemplos} ejemplo={ejemploCliente({ plantillas: workspace?.plantillas, tipo })} onCorrecciones={setCorrecciones} cuentaId={numeroId} />
        </Bloque>
        <BotDelNumero bot={bot} numero={numero} promptGeneral={promptGuardado} onGuardado={setBot} />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      {selector}
      {/* Lo primero: cómo le contesta a la gente, con el tono a un toque y la prueba ahí mismo (Maxi, 04/10) */}
      <Bloque
        titulo={conNumeros ? 'Así le responde a tus clientes (general)' : 'Así le responde a tus clientes'}
        ayuda="Escribí como si fueras un cliente y mirá qué contesta. Usa tus instrucciones, tus horarios y tu agenda de verdad, pero no se manda ni se guarda nada. Si una respuesta no te gusta, tocá “Corregir”."
      >
        <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)]" data-resumen-agente>
          <div className="flex min-w-0 flex-col gap-1.5">
            <dt className="text-2xs font-medium text-ink-soft">Tono</dt>
            <dd className="flex flex-col gap-1.5">
              {tonoATocar ? (
                <>
                  <span className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Tono del agente">
                    {TONOS.map((t) => (
                      <button key={t.id} type="button" role="radio" aria-checked={tonoActual === t.id} disabled={cambiandoTono} onClick={() => cambiarTono(t.id)} className={pastilla(tonoActual === t.id)} data-tono={t.id}>
                        {t.nombre}
                      </button>
                    ))}
                  </span>
                  <span className="text-2xs text-ink-soft">{cambiandoTono ? 'Armando las instrucciones…' : tonoActual ? `Ej.: “${TONOS.find((t) => t.id === tonoActual)?.ejemplo}”` : 'Elegí uno y probalo abajo.'}</span>
                </>
              ) : (
                <span className="text-sm">El de tus instrucciones (escritas a mano)</span>
              )}
            </dd>
          </div>
          <div className="flex min-w-0 flex-col gap-1.5">
            <dt className="text-2xs font-medium text-ink-soft">Cómo les habla</dt>
            <dd className="flex flex-col gap-1.5">
              <span className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Cómo les habla a tus clientes">
                {TRATOS.map((t) => (
                  <button key={t.id} type="button" role="radio" aria-checked={tratoActual === t.id} disabled={guardando} onClick={() => tratoActual !== t.id && guardar({ trato: t.id }, `Listo: les habla ${t.nombre === 'Usted' ? 'de usted' : t.nombre === 'Tú' ? 'de tú' : 'de vos'}`)} className={pastilla(tratoActual === t.id)} data-trato={t.id}>
                    {t.nombre}
                  </button>
                ))}
              </span>
              <span className="text-2xs text-ink-soft">Ej.: “{TRATOS.find((t) => t.id === tratoActual)?.ejemplo}”</span>
            </dd>
          </div>
          <div className="flex min-w-0 flex-col gap-1.5">
            <dt className="text-2xs font-medium text-ink-soft">Precios</dt>
            <dd className="text-sm">{daPrecios ? 'Da los que cargaste' : 'No da: averigua qué necesita'}</dd>
          </div>
          <div className="flex min-w-0 flex-col gap-1.5">
            <dt className="text-2xs font-medium text-ink-soft">Si no sabe algo</dt>
            <dd className="text-sm">Pasa la charla a {responsable ?? 'alguien del equipo'}</dd>
          </div>
        </dl>
        {sinIA}
        {hayCambios && (
          <div className="flex flex-wrap items-center gap-2 border-t border-line-soft pt-4" data-cambios-sin-guardar>
            <span className="me-auto text-2sm text-ink-soft">Estás probando cambios sin guardar.</span>
            <Button variant="ghost" onClick={descartar}>
              Descartar
            </Button>
            <Button disabled={guardando} onClick={guardarInstrucciones}>
              Guardar cambios
            </Button>
          </div>
        )}
        <Probar key="general" prompt={prompt} opciones={opcionesSinGuardar} ejemplos={ejemplos} ejemplo={ejemploCliente({ plantillas: workspace?.plantillas, tipo })} onCorrecciones={setCorrecciones} cuentaId={null} />
        <Correcciones lista={correcciones} onCambio={setCorrecciones} />
      </Bloque>

      <Bloque titulo={conNumeros ? 'Instrucciones (general)' : 'Instrucciones'} ayuda={conNumeros ? 'Lo general vale para todos los números, salvo lo que cada uno tenga propio (elegí el número arriba).' : 'Qué sabe del negocio y cómo tiene que contestar. Pipo te hace una entrevista corta y las arma, o las escribís vos. Probalas arriba antes de guardar.'}>
        <Segmentado
          etiqueta="Cómo armar las instrucciones"
          rol="tab"
          opciones={[
            // CV-120 (10/10, Maxi): "Preguntas" se solapaba con la Entrevista; lo que preguntaba está ahora en la Entrevista
            { id: 'entrevista', nombre: 'Entrevista con Pipo' },
            { id: 'avanzado', nombre: 'Escribirlas yo' },
          ]}
          actual={modoActual}
          onCambio={setModo}
          ancho
        />
        {modoActual === 'entrevista' ? (
          <EntrevistaPipo
            onListo={(armado, op) => {
              setPrompt(armado);
              // Lo que dijo de precios, a quién pasar la charla y cómo le habla a sus clientes
              if (op && (op.da_precios !== null || op.responsable || op.trato)) {
                const da = op.da_precios ?? daPrecios;
                const quien = op.responsable ?? responsable;
                setPendiente({ sin_precios: !da, responsable: quien, ...(op.trato ? { trato: op.trato } : {}), asistente: { ...respuestasBase, da_precios: da, responsable: quien ?? '' } });
              }
              setModo('avanzado');
              toast.success('Listo: acá están las instrucciones. Probalas arriba y, si te gustan, guardalas.');
            }}
          />
        ) : (
          <>
            {pendiente && (
              <p className="rounded-md bg-[color-mix(in_oklab,var(--violet-ink)_8%,var(--sheet))] px-3 py-2 text-2sm">
                Armadas con tus respuestas
                {pendiente.sin_precios ? ' · sin dar precios' : ' · da los precios que pusiste'}
                {pendiente.responsable ? ` · pasa la charla a ${pendiente.responsable}` : ''}. Podés retocarlas acá. Falta guardarlas.
              </p>
            )}
            <Textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} rows={14} className="font-[inherit] text-sm leading-relaxed" aria-label="Instrucciones del agente" />
          </>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Button disabled={!hayCambios || guardando} onClick={guardarInstrucciones}>
            Guardar instrucciones
          </Button>
          {hayCambios && (
            <Button variant="ghost" onClick={descartar}>
              Descartar cambios
            </Button>
          )}
          {modoActual === 'avanzado' && prompt.trim() !== bot.prompt_por_defecto.trim() && (
            <Button variant="ghost" onClick={() => setPrompt(bot.prompt_por_defecto)}>
              <RotateCcw /> Volver al original
            </Button>
          )}
        </div>
        {/* CV-121 (10/10, Maxi): las reglas fijas de Halyon ya no se muestran (siguen valiendo igual) */}
      </Bloque>

      <Bloque titulo="Lo que aprendí de tus charlas" ayuda="Leo cómo responde tu equipo en las charlas reales y te propongo cosas para sumar a las instrucciones. Nunca cambio nada solo: vos elegís qué agregar.">
        <AprenderDeCharlas
          onAgregar={(linea) => {
            setPrompt((p) => `${p.trimEnd()}${p.includes('Lo que aprendí de las charlas:') ? '' : '\n\nLo que aprendí de las charlas:'}\n- ${linea}`);
            setModo('avanzado');
          }}
        />
      </Bloque>

      <Bloque
        titulo="Saludo y cierre"
        ayuda="Cómo se presenta la primera vez y cómo se despide. Si lo dejás vacío, saluda con el nombre del negocio y cierra con calidez (si se reserva online, deja el link para reservar)."
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1.5 text-2sm font-medium">
            Saludo
            <Input value={saludo} onChange={(e) => setSaludo(e.target.value)} maxLength={300} placeholder={`¡Hola! Te escribimos de ${negocioDeEjemplo(bot.opciones.rubro, tipo)}…`} className="font-normal" data-saludo />
          </label>
          <label className="flex flex-col gap-1.5 text-2sm font-medium">
            Cierre
            <Input value={cierre} onChange={(e) => setCierre(e.target.value)} maxLength={300} placeholder="Gracias por escribirnos, ¡cualquier cosa por acá!" className="font-normal" data-cierre />
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <Button
            disabled={guardando || (saludo.trim() === (bot.opciones.saludo ?? '') && cierre.trim() === (bot.opciones.cierre ?? ''))}
            onClick={() => guardar({ saludo: saludo.trim() || null, cierre: cierre.trim() || null }, 'Saludo y cierre guardados')}
          >
            Guardar saludo y cierre
          </Button>
          <details className="group text-2sm text-ink-soft">
            <summary className="inline-flex cursor-pointer list-none items-center gap-1 font-medium hover:text-ink">
              <ChevronDown className="size-4 transition-transform group-open:rotate-180" /> Cómo queda
            </summary>
            <pre className="mt-2 rounded-md bg-paper-2 px-3 py-2 font-[inherit] whitespace-pre-wrap">{bot.saludo_y_cierre}</pre>
          </details>
        </div>
      </Bloque>

      <CuandoYDerivar bot={bot} conNumeros={conNumeros} guardar={guardar} guardando={guardando} />

      {/* CV-218: qué se dice en los comentarios, el privado y las palabras gatillo */}
      <EnLosComentarios />
    </div>
  );
}

/**
 * Bloque 17 (hueco del 16 bis): "Cuándo responde" y "Derivar a…" para toda la
 * empresa. Con un solo número es lo que vale; con varios, lo heredan los
 * números que no lo cambiaron.
 */
function CuandoYDerivar({ bot, conNumeros, guardar, guardando }: { bot: AjustesBot; conNumeros: boolean; guardar: (c: Parameters<typeof ajustesApi.guardarBot>[0], aviso: string) => Promise<void>; guardando: boolean }) {
  const inicial = () => ({ horario: bot.opciones.horario ?? { modo: 'siempre' as const }, derivar: bot.opciones.derivar_a ?? {} });
  const [b, setB] = useState(inicial);
  useEffect(() => setB(inicial()), [bot]); // eslint-disable-line react-hooks/exhaustive-deps
  const disponibles = bot.tareas_disponibles.map((t) => t.id);
  const accion = disponibles.filter((t) => t !== 'atencion');
  const tareas: TareaBot[] = accion.length ? accion : ['atencion'];
  const nombreTarea = (t: TareaBot) => bot.tareas_disponibles.find((x) => x.id === t)?.nombre ?? t;
  const cambio = JSON.stringify(b) !== JSON.stringify(inicial());
  const incompleto = b.horario.modo === 'propio' && (!(b.horario.dias?.length) || (b.horario.desde ?? '') >= (b.horario.hasta ?? ''));
  return (
    <Bloque
      titulo={conNumeros ? 'Cuándo responde y a quién deriva (general)' : 'Cuándo responde y a quién deriva'}
      ayuda={conNumeros ? 'Vale para todos los números, salvo los que tengan lo suyo (elegí el número arriba).' : 'Fuera de este horario el agente no contesta: la charla queda para el equipo. Y cuando pasa la charla a una persona, se la asigna a quien elijas.'}
    >
      <div className="flex flex-col gap-2" data-cuando-general>
        <p className="text-sm font-medium">Cuándo responde</p>
        <EditorHorarioBot valor={b.horario} hayHorarioNegocio={bot.hay_horario_negocio} marca="general" onCambio={(horario) => setB((x) => ({ ...x, horario }))} />
      </div>
      <div className="flex flex-col gap-2 border-t border-line-soft pt-4" data-derivar-general-bloque>
        <p className="text-sm font-medium">Derivar a…</p>
        <EditorDerivar equipo={bot.equipo} tareas={tareas} nombreTarea={nombreTarea} valor={b.derivar} marca="general" onCambio={(derivar) => setB((x) => ({ ...x, derivar }))} />
      </div>
      {incompleto && <p className="text-2xs text-ambar">Elegí al menos un día y un horario que termine después de empezar.</p>}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          disabled={!cambio || guardando || incompleto}
          data-guardar-cuando-general
          onClick={() =>
            guardar(
              { horario: b.horario, derivar_a: Object.keys(b.derivar).length ? Object.fromEntries(tareas.map((t) => [t, b.derivar[t] ?? null])) : null },
              'Guardado: cuándo responde y a quién deriva',
            )
          }
        >
          Guardar
        </Button>
        {cambio && (
          <Button variant="ghost" onClick={() => setB(inicial())}>
            Descartar cambios
          </Button>
        )}
      </div>
    </Bloque>
  );
}

// ─── Sección ─────────────────────────────────────────────────────────────────

const PASOS_LAB = [
  { n: 1, titulo: 'Contale de tu negocio', texto: 'En Instrucciones: qué vendés, tus precios y cómo querés que hable.' },
  { n: 2, titulo: 'Probalo como cliente', texto: 'Escribile como si fueras un cliente y mirá qué contesta.' },
  { n: 3, titulo: 'Corregí lo que no te guste', texto: 'Tocá Corregir en una respuesta: el agente lo tiene en cuenta.' },
];

/** Los tres pasos del Laboratorio, arriba de todo y cortitos. */
function PasosLaboratorio() {
  return (
    <ol className="grid gap-2.5 sm:grid-cols-3" aria-label="Cómo se usa el Laboratorio" data-pasos-lab>
      {PASOS_LAB.map((p) => (
        <li key={p.n} className="flex gap-3 rounded-2xl bg-caja px-4 py-3.5">
          <span className="grid size-7 shrink-0 place-items-center rounded-full bg-panel text-2sm font-semibold text-violeta-estado shadow-apoyado tabular-nums">{p.n}</span>
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="text-sm font-semibold">{p.titulo}</span>
            <span className="text-2sm leading-snug text-ink-soft">{p.texto}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}

export function LaboratorioPipo() {
  const { role } = useWorkspace();
  const gestion = role === 'owner' || role === 'admin';
  const [params, setParams] = useSearchParams();
  const pestana = pestanaLab(params.get('pestana'), gestion);
  const pestanas = pestanasLab(gestion);

  function ir(id: PestanaLab) {
    const p = new URLSearchParams(params);
    p.set('pestana', id);
    setParams(p, { replace: true });
  }

  return (
    <div className="flex flex-col gap-5" data-laboratorio-pipo>
      <p className="max-w-prose text-2sm text-ink-soft">
        {gestion ? (
          <>
            Acá definís cómo le contesta el agente a tus clientes y lo probás antes de prenderlo. No se manda nada a nadie. Prenderlo o apagarlo está en{' '}
            <Link to="/crm/ajustes?seccion=automatizaciones" className="font-medium text-ink underline decoration-line-strong underline-offset-2">
              Automatizaciones
            </Link>
            .
          </>
        ) : (
          'Practicá charlas con clientes inventados de tu rubro y pedí que te corrijan. No se manda nada a nadie.'
        )}
      </p>
      {/* Tanda 2 (10/10, Maxi: "que se entienda mejor"): para qué sirve, en tres pasos */}
      {gestion && <PasosLaboratorio />}
      {pestanas.length > 1 && (
        // data-pestanas-lab: lo buscan los recorridos (cada pestaña lleva data-pestana-seccion)
        <div data-pestanas-lab className="flex">
          <Segmentado
            etiqueta="Partes del Laboratorio"
            rol="tab"
            ancho
            opciones={pestanas.map((p) => ({
              id: p.id,
              // En el celular, "Practicar" a secas: así entran las tres sin deslizar
              nombre: p.id === 'practicar' ? (
                <>
                  <span className="sm:hidden">Practicar</span>
                  <span className="max-sm:hidden">{p.nombre}</span>
                </>
              ) : (
                p.nombre
              ),
            }))}
            actual={pestana}
            onCambio={ir}
          />
        </div>
      )}
      {pestana === 'practicar' && <Practicar />}
      {gestion && <LoDelBot pestana={pestana} />}
    </div>
  );
}
