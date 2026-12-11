import { useEffect, useRef, useState } from 'react';
import { preguntar } from '@/lib/preguntar';
import { textoPlanLleno } from '@/crm/lib/ayuda';
import { Link, useSearchParams } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, ArrowRight, CalendarDays, Check, ChevronRight, CircleHelp, Pencil, Plus, Smartphone, Workflow, X } from '@/components/iconos';
import { toast } from 'sonner';
import { recargarCanales, useCanales } from '@/crm/hooks/use-canales';
import { canalesConectables, canalInfo, nombreCanal, type CanalInfo } from '@/crm/lib/canales';
import { canalesApi, type CuentaCanal, type EstadoCuenta } from '@/lib/crm-api';
import { hace, plural } from '@/lib/formato';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { useWorkspaceFeatures } from '@/crm/hooks/use-workspace-features';
import { Chip, Estado } from '@/components/halyon/piezas';
import { LogoCanal } from '@/components/halyon/logos-canales';
import { selectNativo } from './estilos';
import { Bloque } from './piezas';
import { PlantillasWhatsapp } from './whatsapp-plantillas';

// Configuración → Canales (FB-G6, FB-G7, FB-G14, FB-G15): una tarjeta por
// canal del catálogo con sus cuentas agrupadas ("WhatsApp: Ventas, Soporte,
// + Agregar otro"), la conexión guiada paso a paso, la salud de cada cuenta,
// el agente por número y las plantillas dentro de WhatsApp. El mail y Google
// Calendar siguen en Conexiones (tarjetas que llevan ahí).

type Modo = 'coexistencia' | 'solo_crm';

const ESTADOS: Record<EstadoCuenta, { texto: string; tono: 'verde' | 'ambar' | 'rojo' | 'neutro'; queHacer: string | null }> = {
  conectada: { texto: 'Conectada', tono: 'verde', queHacer: null },
  conectando: { texto: 'Falta terminar', tono: 'ambar', queHacer: 'No se terminó de conectar. Tocá "Terminar" y seguí los pasos en la ventana de Meta.' },
  vencida: { texto: 'Hay que reconectar', tono: 'rojo', queHacer: 'Meta pidió volver a autorizar la cuenta. Tocá "Reconectar": son los mismos pasos y las charlas quedan.' },
  error: { texto: 'Con problemas', tono: 'rojo', queHacer: 'La cuenta dejó de responder. Probá "Reconectar"; si sigue igual, escribinos.' },
  desconectada: { texto: 'Desconectada', tono: 'neutro', queHacer: null },
};

const MODOS: { id: Modo; titulo: string; icono: typeof Smartphone; resumen: string; puntos: string[] }[] = [
  {
    id: 'coexistencia',
    titulo: 'Sigo usando la app WhatsApp Business',
    icono: Smartphone,
    resumen: 'Tu número queda en el celular y además entra acá. Todo queda en la misma charla.',
    puntos: [
      'Tiene que ser la app WhatsApp Business (la común no sirve).',
      'Tené el celular a mano: Meta te muestra un código para escanear desde la app.',
      'Se copian hasta 6 meses de charlas.',
      'Los grupos y las llamadas siguen funcionando en la app del celular; en el CRM no se ven.',
    ],
  },
  {
    id: 'solo_crm',
    titulo: 'Solo por el CRM',
    icono: Workflow,
    resumen: 'El número funciona solo desde el CRM y el agente. No hace falta el celular.',
    puntos: ['Conviene un número nuevo o uno que no uses en el celular.', 'Ese número deja de andar en la app del celular.', 'Pensado para mucho volumen o el agente todo el día.'],
  },
];

/** Qué hacer si algo falla, por canal (FB-G6). */
const SI_FALLA: Record<string, string[]> = {
  whatsapp: [
    'No aparece tu número: fijate de entrar con el Facebook que administra la cuenta de WhatsApp Business del negocio.',
    'Dice que el número ya está en uso: si lo usás en la app WhatsApp Business, elegí "Sigo usando la app". Si está en otro sistema, primero hay que sacarlo de ahí.',
    'El código para escanear venció: volvé a tocar "Conectar" y escanealo apenas aparece (WhatsApp Business → Ajustes → Dispositivos vinculados).',
    'Cerraste la ventana antes de terminar: la cuenta queda "Falta terminar". Tocá "Terminar" y seguí desde donde quedó.',
  ],
  instagram: [
    'Dice que la cuenta no es profesional: en Instagram, Configuración → Tipo de cuenta → Cambiar a cuenta profesional.',
    'No llegan los mensajes: en Instagram, Configuración → Mensajes → Herramientas conectadas, activá "Permitir acceso a los mensajes".',
    'Cerraste la ventana antes de terminar: tocá "Terminar" en la cuenta.',
  ],
  facebook: [
    'No aparece tu página: entrá con el Facebook que es administrador de la página.',
    'Cerraste la ventana antes de terminar: tocá "Terminar" en la cuenta.',
  ],
};

const QUE_PASA: Record<string, (modo: Modo) => string[]> = {
  whatsapp: (modo) => [
    'Se abre la ventana oficial de Meta: entrás con el Facebook del negocio.',
    'Elegís (o creás) la cuenta de WhatsApp Business y el número.',
    ...(modo === 'coexistencia' ? ['Meta te muestra un código: abrí WhatsApp Business en el celular → Ajustes → Dispositivos vinculados → escanealo.'] : []),
    'Volvés acá solo y te avisamos que quedó conectado.',
  ],
  instagram: () => ['Se abre la ventana de Instagram: entrás con tu usuario.', 'Aceptás los permisos para mensajes y comentarios.', 'Volvés acá solo y te avisamos que quedó conectada.'],
  facebook: () => ['Se abre la ventana de Facebook: entrás con tu usuario.', 'Elegís la página del negocio.', 'Volvés acá solo y te avisamos que quedó conectada.'],
};

function SiFalla({ canal, abierto = false }: { canal: string; abierto?: boolean }) {
  const pasos = SI_FALLA[canal] ?? [];
  if (!pasos.length) return null;
  return (
    <details open={abierto} className="group rounded-md bg-paper-2 px-3 py-2.5 text-2sm">
      <summary className="flex cursor-pointer list-none items-center gap-1.5 font-medium">
        <CircleHelp className="size-4 text-ink-soft" /> ¿Algo no anduvo? Qué hacer
        <ChevronRight className="ms-auto size-4 transition-transform group-open:rotate-90" />
      </summary>
      <ul className="mt-2 flex list-disc flex-col gap-1.5 ps-5 text-ink-soft">
        {pasos.map((p) => (
          <li key={p}>{p}</li>
        ))}
      </ul>
    </details>
  );
}

/** Conexión guiada: en WhatsApp primero se elige cómo se va a usar; después, qué va a pasar. */
function ConectarGuiado({ canal, reconectar, onCerrar }: { canal: CanalInfo | null; reconectar?: CuentaCanal | null; onCerrar: () => void }) {
  const esWhatsapp = canal?.id === 'whatsapp';
  const [paso, setPaso] = useState<'modo' | 'pasos'>(esWhatsapp && !reconectar ? 'modo' : 'pasos');
  const [modo, setModo] = useState<Modo>(reconectar?.modo ?? 'coexistencia');
  const [nombre, setNombre] = useState('');
  const [abriendo, setAbriendo] = useState(false);

  useEffect(() => {
    setPaso(canal?.id === 'whatsapp' && !reconectar ? 'modo' : 'pasos');
    setModo(reconectar?.modo ?? 'coexistencia');
    setNombre('');
    setAbriendo(false);
  }, [canal, reconectar]);

  if (!canal) return null;

  async function abrir() {
    if (!canal) return;
    setAbriendo(true);
    try {
      const { url } = await canalesApi.conectar(canal.id, {
        ...(reconectar ? { cuenta: reconectar.id } : {}),
        ...(nombre.trim() ? { nombre: nombre.trim() } : {}),
        ...(esWhatsapp ? { modo } : {}),
      });
      window.location.href = url;
    } catch (e) {
      toast.error((e as Error).message);
      setAbriendo(false);
    }
  }

  return (
    <Dialog open={!!canal} onOpenChange={(v) => !v && onCerrar()}>
      <DialogContent className="max-h-[92dvh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2.5 text-lg">
            <LogoCanal canal={canal.id} className="size-6" titulo={false} />
            {reconectar ? `Reconectar ${reconectar.nombre}` : `Conectar ${canal.nombre}`}
          </DialogTitle>
          <DialogDescription className="text-2sm text-ink-soft">{canal.ayuda}</DialogDescription>
        </DialogHeader>

        {paso === 'modo' ? (
          <div className="flex flex-col gap-3">
            <p className="text-sm font-medium">¿Cómo vas a usar este WhatsApp?</p>
            {MODOS.map((m) => {
              const on = modo === m.id;
              const IconoModo = m.icono;
              return (
                <button
                  key={m.id}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => setModo(m.id)}
                  className={cn('flex w-full min-w-0 gap-3 rounded-md border px-3.5 py-3 text-left transition-colors', on ? 'opcion-elegida' : 'border-line-strong hover:bg-paper-2')}
                >
                  <IconoModo className="mt-0.5 size-5 shrink-0 text-ink-soft" strokeWidth={1.8} />
                  <span className="flex min-w-0 flex-col gap-1">
                    <span className="text-sm font-semibold">{m.titulo}</span>
                    <span className="text-2sm text-ink-soft">{m.resumen}</span>
                    <ul className="flex list-disc flex-col gap-0.5 ps-4 text-2xs text-ink-soft">
                      {m.puntos.map((p) => (
                        <li key={p}>{p}</li>
                      ))}
                    </ul>
                  </span>
                </button>
              );
            })}
            <div className="flex justify-end gap-2 pt-1">
              <Button variant="ghost" onClick={onCerrar}>
                Cancelar
              </Button>
              <Button onClick={() => setPaso('pasos')}>
                Seguir <ArrowRight />
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            {!reconectar && canal.requisitos.length > 0 && (
              <div className="flex flex-col gap-1.5">
                <p className="text-sm font-medium">Antes de empezar, tené a mano:</p>
                <ul className="flex flex-col gap-1 text-2sm text-ink-soft">
                  {[...canal.requisitos, ...(esWhatsapp && modo === 'coexistencia' ? ['El celular con la app WhatsApp Business'] : [])].map((r) => (
                    <li key={r} className="flex items-start gap-2">
                      <Check className="mt-0.5 size-4 shrink-0 text-verde" strokeWidth={2.5} /> {r}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <div className="flex flex-col gap-1.5">
              <p className="text-sm font-medium">Qué va a pasar</p>
              <ol className="flex flex-col gap-1.5 text-2sm text-ink-soft">
                {QUE_PASA[canal.id]?.(modo).map((p, i) => (
                  <li key={p} className="flex gap-2">
                    <span className="flex size-5 shrink-0 items-center justify-center rounded-full border border-line-strong text-2xs font-semibold text-ink">{i + 1}</span>
                    {p}
                  </li>
                ))}
              </ol>
            </div>
            {!reconectar && (
              <label className="flex flex-col gap-1.5">
                <span className="text-2sm font-medium">Nombre para reconocerla (opcional)</span>
                <Input value={nombre} onChange={(e) => setNombre(e.target.value)} maxLength={60} placeholder={`${canal.nombre} Ventas`} />
              </label>
            )}
            <SiFalla canal={canal.id} />
            <div className="flex items-center gap-2 pt-1">
              {esWhatsapp && !reconectar && (
                <Button variant="ghost" onClick={() => setPaso('modo')}>
                  <ArrowLeft /> Atrás
                </Button>
              )}
              <Button className="ms-auto" onClick={abrir} disabled={abriendo}>
                {abriendo ? 'Abriendo…' : `Abrir la ventana de ${canal.id === 'instagram' ? 'Instagram' : 'Meta'}`}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Salud de la cuenta en palabras (FB-G15). */
function Salud({ c }: { c: CuentaCanal }) {
  const s = c.salud;
  if (!s) return null;
  const item = (ok: boolean, texto: string) => (
    <li className="flex items-center gap-1.5">
      <span className={cn('size-2 rounded-full', ok ? 'bg-verde' : 'bg-rojo-punto')} aria-hidden />
      {texto}
    </li>
  );
  return (
    <div className="flex flex-col gap-2 text-2sm">
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-ink-soft">
        {item(s.autorizada, s.autorizada ? 'Autorizada' : 'Sin autorizar')}
        {item(s.vinculada, s.vinculada ? 'Vinculada al CRM' : 'Sin vincular')}
        {item(s.recibiendo, s.recibiendo ? 'Recibiendo mensajes' : 'Sin recibir')}
      </ul>
      <p className="text-2xs text-ink-soft">
        Último recibido {s.ultimo_recibido ? hace(s.ultimo_recibido) : 'todavía ninguno'} · último enviado {s.ultimo_enviado ? hace(s.ultimo_enviado) : 'todavía ninguno'}
      </p>
      {s.aviso && (
        <p className="flex items-start gap-1.5 rounded-md bg-ambar-bg px-3 py-2 text-ambar">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" /> {s.aviso}
        </p>
      )}
    </div>
  );
}

/** Administrar una cuenta: nombre, salud, qué hacer, bot, reconectar y desconectar. */
function Administrar({ c, onCerrar, onReconectar, puedeEditar }: { c: CuentaCanal | null; onCerrar: () => void; onReconectar: (c: CuentaCanal) => void; puedeEditar: boolean }) {
  const [nombre, setNombre] = useState(c?.nombre ?? '');
  const [editando, setEditando] = useState(false);
  const [trabajando, setTrabajando] = useState(false);
  const { hasAI } = useWorkspaceFeatures();
  useEffect(() => {
    setNombre(c?.nombre ?? '');
    setEditando(false);
  }, [c]);
  if (!c) return null;
  const estado = ESTADOS[c.estado];
  const info = canalInfo(c.canal);

  async function guardarNombre() {
    if (!c) return;
    const n = nombre.trim();
    if (!n || n === c.nombre) return setEditando(false);
    setTrabajando(true);
    try {
      await canalesApi.renombrar(c.id, n);
      await recargarCanales();
      setEditando(false);
      toast.success('Nombre guardado');
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setTrabajando(false);
    }
  }

  async function desconectar() {
    if (!c || !await preguntar(`¿Desconectar ${c.nombre}? Los mensajes nuevos dejan de entrar. Las charlas que ya tenés quedan.`)) return;
    try {
      await canalesApi.desconectar(c.id);
      toast.success(`${c.nombre} desconectada`);
      await recargarCanales();
      onCerrar();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  return (
    <Dialog open={!!c} onOpenChange={(v) => !v && onCerrar()}>
      <DialogContent className="max-h-[92dvh] max-w-md overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2.5 text-lg">
            <LogoCanal canal={c.canal} className="size-6" titulo={false} />
            {editando ? (
              <form
                className="flex items-center gap-1.5"
                onSubmit={(e) => {
                  e.preventDefault();
                  guardarNombre();
                }}
              >
                <Input value={nombre} onChange={(e) => setNombre(e.target.value)} maxLength={60} autoFocus aria-label="Nombre de la cuenta" />
                <Button type="submit" size="sm" variant="ghost" disabled={trabajando} aria-label="Guardar nombre">
                  <Check />
                </Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => setEditando(false)} aria-label="Cancelar">
                  <X />
                </Button>
              </form>
            ) : (
              <span className="flex items-center gap-1.5">
                {c.nombre}
                {puedeEditar && (
                  <Button type="button" size="sm" mode="icon" variant="ghost" onClick={() => setEditando(true)} aria-label={`Cambiar el nombre de ${c.nombre}`} className="text-ink-faint">
                    <Pencil className="size-3.5" />
                  </Button>
                )}
              </span>
            )}
          </DialogTitle>
          <DialogDescription className="text-2sm text-ink-soft">
            {[info?.nombre, c.detalle, c.modo === 'coexistencia' ? 'con la app WhatsApp Business' : c.modo === 'solo_crm' ? 'solo por el CRM' : null].filter(Boolean).join(' · ')}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <Chip tono={estado.tono}>{estado.texto}</Chip>
            {c.ultimo_error && <span className="text-2sm text-ink-soft">{c.ultimo_error}</span>}
          </div>
          {estado.queHacer && <p className="rounded-md bg-paper-2 px-3 py-2 text-2sm">{estado.queHacer}</p>}
          <Salud c={c} />
          {/* CV-36: el agente se prende y se apaga solo en Automatizaciones; acá se muestra cómo está */}
          {info?.bot && c.estado === 'conectada' && (
            <div className="flex items-center justify-between gap-3 border-t border-line-soft pt-3 text-sm">
              <span>
                {c.bot ? (hasAI ? 'El agente responde en este número' : 'El agente está prendido, pero la IA está apagada') : 'El agente no responde en este número'}
                <span className="block text-2xs text-ink-soft">Se prende y se apaga en Automatizaciones. En una charla puntual se pausa desde Chats.</span>
              </span>
              <Link to="/crm/ajustes?seccion=automatizaciones" onClick={onCerrar} className="shrink-0 text-2sm font-medium underline underline-offset-2">
                Ir a Automatizaciones
              </Link>
            </div>
          )}
          {c.estado !== 'conectada' && <SiFalla canal={c.canal} abierto />}
          {puedeEditar && (
            <div className="flex flex-wrap gap-2 border-t border-line-soft pt-3">
              {c.se_reconecta && c.estado !== 'conectada' && (
                <Button size="sm" onClick={() => onReconectar(c)}>
                  {c.estado === 'conectando' ? 'Terminar' : 'Reconectar'}
                </Button>
              )}
              {c.se_desconecta && (
                <Button size="sm" variant="ghost" className="ms-auto text-rojo" onClick={desconectar}>
                  Desconectar
                </Button>
              )}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

const TONO_ESTADO = { verde: 'verde', ambar: 'ambar', rojo: 'rojo', neutro: 'gris' } as const;

/** Cómo está una cuenta, en una palabra (con el punto de color). */
function EstadoCuenta({ c }: { c: CuentaCanal }) {
  const e = ESTADOS[c.estado];
  if (c.estado === 'conectada' && c.salud?.aviso) return <Estado tono="ambar">Para revisar</Estado>;
  return <Estado tono={TONO_ESTADO[e.tono]}>{e.texto}</Estado>;
}

/**
 * Un canal (04/10, Maxi: "todavía tenemos la vista anterior de botones; los
 * logos pueden ser mejores y que sea un poquito más claro"): el logo de la
 * marca, si está conectado o no en una línea, el botón para conectar a la
 * derecha y las cuentas como filas (sin cajas), cada una con su estado.
 */
function TarjetaCanal({
  canal,
  cuentas,
  puedeConectar,
  conexionLista,
  lleno,
  maximo,
  textoLleno,
  onConectar,
  onAdministrar,
}: {
  /** Cuántas cuentas de este canal entran en el plan (para el mensaje de plan lleno). */
  maximo: number | null;
  /** 05/10: el aviso del plan, armado por la API (cuenta por tipo, en total y el canal extra). */
  textoLleno?: string | null;
  canal: CanalInfo;
  cuentas: CuentaCanal[];
  puedeConectar: boolean;
  conexionLista: boolean;
  lleno: boolean;
  onConectar: () => void;
  onAdministrar: (c: CuentaCanal) => void;
}) {
  const conectadas = cuentas.filter((c) => c.estado === 'conectada').length;
  const problemas = cuentas.filter((c) => c.estado !== 'conectada' || c.salud?.aviso).length;
  return (
    <li className="flex min-w-0 flex-col gap-3 py-5 first:pt-1 last:pb-1" data-canal={canal.id}>
      <div className="flex items-center gap-3">
        <LogoCanal canal={canal.id} className="size-8" titulo={false} />
        <div className="min-w-0 flex-1">
          <p className="text-base font-semibold">{canal.nombre}</p>
          <p className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
            {!cuentas.length ? (
              <Estado tono="gris">Sin conectar</Estado>
            ) : (
              <>
                {conectadas > 0 && <Estado tono="verde">{conectadas === 1 ? 'Conectado' : `${conectadas} conectados`}</Estado>}
                {problemas > 0 && <Estado tono="ambar">{plural(problemas, 'para revisar', 'para revisar')}</Estado>}
              </>
            )}
          </p>
        </div>
        {puedeConectar && (
          <Button variant="outline" className="shrink-0" onClick={onConectar} disabled={!conexionLista || lleno} data-conectar-canal={canal.id}>
            <Plus /> {cuentas.length ? 'Agregar otro' : 'Conectar'}
          </Button>
        )}
      </div>
      {cuentas.length ? (
        <ul className="flex flex-col divide-y divide-line-soft border-t border-line-soft sm:ms-11">
          {cuentas.map((c) => (
            <li key={c.id} className="min-w-0">
              <button type="button" onClick={() => onAdministrar(c)} className="-mx-2 flex w-[calc(100%+1rem)] items-center gap-3 rounded-md px-2 py-2.5 text-left transition-colors hover:bg-paper-2" aria-label={`Administrar ${c.nombre}`}>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{c.nombre}</span>
                  <span className="block truncate text-2xs text-ink-soft">
                    {[c.detalle, canalInfo(c.canal)?.bot && c.estado === 'conectada' ? (c.bot ? 'con agente' : 'sin agente') : null].filter(Boolean).join(' · ')}
                  </span>
                </span>
                <EstadoCuenta c={c} />
                <ChevronRight className="size-4 shrink-0 text-ink-faint" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-2sm text-ink-soft sm:ms-11">{canal.ayuda}</p>
      )}
      {puedeConectar && lleno && (
        <p className="text-2xs text-ink-soft sm:ms-11" data-plan-lleno>
          {textoLleno ?? textoPlanLleno({ maximo: maximo ?? 0, canal: canal.nombre })}
        </p>
      )}
    </li>
  );
}

/** Mail y Google Calendar: se conectan en Conexiones; acá, una fila que lleva ahí. */
function FilaIntegracion({ to, logo, nombre, detalle, estado }: { to: string; logo: React.ReactNode; nombre: string; detalle: string; estado?: React.ReactNode }) {
  return (
    <li className="min-w-0">
      <Link to={to} className="-mx-2 flex min-w-0 items-center gap-3 rounded-md px-2 py-3 transition-colors hover:bg-paper-2">
        {logo}
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium">{nombre}</span>
          <span className="block truncate text-2xs text-ink-soft">{detalle}</span>
        </span>
        {estado}
        <ChevronRight className="size-4 shrink-0 text-ink-faint" aria-hidden />
      </Link>
    </li>
  );
}

export function Canales() {
  const { cuentas, conexionLista, puedeConectar, cuentasPorCanal, planCanales, lugar, cargado } = useCanales();
  const [params, setParams] = useSearchParams();
  const [conectando, setConectando] = useState<CanalInfo | null>(null);
  const [reconectar, setReconectar] = useState<CuentaCanal | null>(null);
  const [administrar, setAdministrar] = useState<string | null>(null);
  const [fallo, setFallo] = useState<CuentaCanal | null>(null);
  const [plantillasDe, setPlantillasDe] = useState<string>('');
  const confirmada = useRef<string | null>(null);

  // A la vuelta de la ventana de Meta: ?seccion=canales&cuenta=<id> (con ?error= si se canceló)
  useEffect(() => {
    const id = params.get('cuenta');
    if (!id || confirmada.current === id) return;
    confirmada.current = id;
    const error = params.get('error');
    // La cuenta que avisó la ventana: el perfil de la empresa puede tener otras del mismo canal
    const avisada = params.get('accountId');
    const p = new URLSearchParams(params);
    ['cuenta', 'connected', 'accountId', 'error'].forEach((k) => p.delete(k));
    setParams(p, { replace: true });
    const quedo = (mensaje: string) => {
      recargarCanales().then(() => canalesApi.list().then((r) => setFallo(r.cuentas.find((c) => c.id === id) ?? null)));
      toast.error(mensaje);
    };
    if (error) return quedo('No se terminó de conectar. Te dejamos qué hacer.');
    canalesApi
      .confirmar(id, avisada)
      .then(({ cuenta }) => {
        toast.success(`${cuenta.nombre} quedó conectada`);
        recargarCanales();
      })
      .catch((e: Error) => quedo(e.message));
  }, [params, setParams]);

  const deChat = cuentas.filter((c) => c.canal !== 'email');
  const casillas = cuentas.filter((c) => c.canal === 'email');
  const whatsapps = deChat.filter((c) => c.canal === 'whatsapp' && c.estado === 'conectada');
  const cuentaPlantillas = plantillasDe || whatsapps[0]?.id || '';
  const elegida = cuentas.find((c) => c.id === administrar) ?? null;
  const conectar = (canal: CanalInfo, cuenta: CuentaCanal | null = null) => {
    setAdministrar(null);
    setFallo(null);
    setReconectar(cuenta);
    setConectando(canal);
  };

  return (
    <div className="flex flex-col gap-5">
      {fallo && fallo.estado !== 'conectada' && (
        <section className="flex flex-col gap-3 rounded-xl border border-ambar/40 bg-ambar-bg p-4 sm:p-5">
          <p className="flex items-center gap-2 text-base font-semibold text-ambar">
            <AlertTriangle className="size-4" /> {fallo.nombre} no se terminó de conectar
          </p>
          <SiFalla canal={fallo.canal} abierto />
          <div className="flex gap-2">
            <Button size="sm" onClick={() => conectar(canalInfo(fallo.canal)!, fallo)}>
              Probar de nuevo
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setFallo(null)}>
              Después
            </Button>
          </div>
        </section>
      )}

      <Bloque
        titulo="Tus cuentas"
        ayuda="Todo lo que escriban a estas cuentas entra a Chats. Podés tener varias de cada una (por ejemplo, un WhatsApp de ventas y otro de soporte)."
        accion={planCanales ? <Chip>Tu plan: {planCanales}</Chip> : cuentasPorCanal !== null ? <Chip>Tu plan: {plural(cuentasPorCanal, 'cuenta', 'cuentas')} por canal</Chip> : undefined}
      >
        {!cargado ? (
          <div className="flex flex-col gap-3">
            <Skeleton className="h-40 rounded-xl" />
            <Skeleton className="h-40 rounded-xl" />
            <Skeleton className="h-40 rounded-xl" />
          </div>
        ) : (
          <>
            {puedeConectar && !conexionLista && <p className="text-2sm text-ink-soft">La conexión de canales todavía no está prendida en este servidor. Escribinos y la dejamos lista.</p>}
            <ul className="flex flex-col divide-y divide-line-soft">
              {canalesConectables().map((canal) => {
                const suyas = deChat.filter((c) => c.canal === canal.id);
                const usadas = suyas.filter((c) => ['conectada', 'vencida', 'error'].includes(c.estado)).length;
                return (
                  <TarjetaCanal
                    key={canal.id}
                    canal={canal}
                    cuentas={suyas}
                    puedeConectar={puedeConectar}
                    conexionLista={conexionLista}
                    lleno={lugar?.[canal.id] ? !lugar[canal.id].hay : cuentasPorCanal !== null && usadas >= cuentasPorCanal}
                    maximo={cuentasPorCanal}
                    textoLleno={lugar?.[canal.id]?.texto ?? null}
                    onConectar={() => conectar(canal)}
                    onAdministrar={(c) => setAdministrar(c.id)}
                  />
                );
              })}
              {/* 10/10 (Maxi): TikTok viene pronto; se ve, pero todavía no se conecta */}
              {!canalesConectables().some((c) => c.id === 'tiktok') && (
                <li className="flex min-w-0 items-center gap-3 py-5 last:pb-1" data-canal="tiktok" aria-disabled="true">
                  <LogoCanal canal="tiktok" className="size-8 opacity-60" titulo={false} />
                  <div className="min-w-0 flex-1">
                    <p className="text-base font-semibold text-ink-soft">TikTok</p>
                    <p className="text-2sm text-ink-soft">Los mensajes de TikTok también van a entrar a Chats.</p>
                  </div>
                  <Chip>Próximamente</Chip>
                </li>
              )}
            </ul>
          </>
        )}
      </Bloque>

      {puedeConectar && whatsapps.length > 0 && (
        <Bloque
          titulo={`Plantillas de ${nombreCanal('whatsapp')}`}
          ayuda="Mensajes aprobados por Meta para escribirle a un cliente primero o cuando pasaron más de 24 horas de su último mensaje: recordatorios, avisos y retomar charlas. Cada número tiene las suyas."
          accion={
            whatsapps.length > 1 ? (
              <select value={cuentaPlantillas} onChange={(e) => setPlantillasDe(e.target.value)} className={selectNativo} aria-label="WhatsApp de las plantillas">
                {whatsapps.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nombre}
                  </option>
                ))}
              </select>
            ) : undefined
          }
        >
          <PlantillasWhatsapp key={cuentaPlantillas} cuenta={cuentaPlantillas} />
        </Bloque>
      )}

      <Bloque titulo="Mail y calendario" ayuda="Se conectan en Conexiones. El mail tiene su bandeja aparte, en Correo.">
        <ul className="flex min-w-0 flex-col divide-y divide-line-soft">
          <FilaIntegracion
            to="/crm/ajustes?seccion=conexiones&pestana=mail"
            logo={<LogoCanal canal="email" className="size-6" titulo={false} />}
            nombre="Mail"
            detalle={casillas.length ? casillas.map((c) => c.detalle || c.nombre).join(', ') : 'Tu casilla, con su bandeja en Correo'}
            estado={casillas.length ? <Estado tono="verde">Conectado</Estado> : <Estado tono="gris">Sin conectar</Estado>}
          />
          <FilaIntegracion
            to="/crm/ajustes?seccion=conexiones"
            logo={<CalendarDays className="size-6 shrink-0 text-ink-soft" strokeWidth={1.6} aria-hidden />}
            nombre="Google Calendar"
            detalle="Tus reuniones y turnos en tu calendario"
          />
        </ul>
      </Bloque>

      <ConectarGuiado canal={conectando} reconectar={reconectar} onCerrar={() => setConectando(null)} />
      <Administrar c={elegida} puedeEditar={puedeConectar} onCerrar={() => setAdministrar(null)} onReconectar={(c) => conectar(canalInfo(c.canal)!, c)} />
    </div>
  );
}

