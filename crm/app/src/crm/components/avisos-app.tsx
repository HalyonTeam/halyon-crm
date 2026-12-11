/**
 * Lo de los avisos que vive en el armazón de la app (A5.2, A5.4):
 * - El cartel "No te van a llegar avisos de mensajes nuevos · Activar" cuando
 *   en este dispositivo están apagados o bloqueados (se puede cerrar: vuelve a
 *   la semana).
 * - Con la app abierta y a la vista, el aviso llega adentro (un cartelito), no
 *   como aviso del sistema: así no aparece dos veces.
 * - Tocar un aviso del sistema abre la pantalla que corresponde.
 * - El número del ícono de la app: las charlas y comentarios sin leer.
 * - Sin internet, un cartel lo dice (la app abre igual con lo último guardado).
 */
import { useEffect, useState } from 'react';
import { BellOff, WifiOff, X } from '@/components/iconos';
import { HalyonMark } from '@/components/brand';
import { Button } from '@/components/ui/button';
import { GuiaAvisosIphone } from '@/crm/components/guia-avisos-iphone';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { MARCA } from '@/lib/marca';
import { useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { useSinLeerPorCanal } from '@/crm/lib/unread-store';
import { prenderAvisos, useAvisosDeEsteDispositivo } from '@/crm/pages/ajustes/notificaciones';
import { misAvisosApi, type MisAvisos } from '@/lib/crm-api';
import { ponerNumeroEnIcono } from '@/lib/web-app';

const CERRADO = 'halyon:cartel-avisos-cerrado';
/** CV-134: la ventana "¿Prendemos los avisos?" se muestra una sola vez por dispositivo. */
const VENTANA_VISTA = 'halyon:ventana-avisos-vista';
const leerVista = () => {
  try {
    return localStorage.getItem(VENTANA_VISTA) === '1';
  } catch {
    return true;
  }
};
const SEMANA = 7 * 86_400_000;

function cerradoHace(): number | null {
  try {
    const v = Number(localStorage.getItem(CERRADO));
    return v ? Date.now() - v : null;
  } catch {
    return null;
  }
}

export function AvisosDeLaApp() {
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const { chats, comentarios } = useSinLeerPorCanal();
  const [datos, setDatos] = useState<MisAvisos | null>(null);
  const [cerrado, setCerrado] = useState(() => {
    const h = cerradoHace();
    return h !== null && h < SEMANA;
  });
  const { estado, refrescar } = useAvisosDeEsteDispositivo(datos);
  // ON4: en el iPhone sin instalar, "Ver cómo" abre la guía acá mismo
  const [guia, setGuia] = useState(false);
  // CV-134 (referencia HeyBrisa): si nunca se pidió el permiso, una ventana con un ejemplo de aviso
  const [ventana, setVentana] = useState(false);
  const [vista, setVista] = useState(leerVista);
  const marcarVista = () => {
    try {
      localStorage.setItem(VENTANA_VISTA, '1');
    } catch {
      /* sin almacenamiento: no se vuelve a mostrar por ahora */
    }
    setVista(true);
    setVentana(false);
  };
  useEffect(() => {
    if (vista || !datos?.push.disponible || estado !== 'sin-pedir') return;
    // Espera unos segundos y no se monta sobre otra ventana (por ejemplo, los primeros pasos)
    const t = window.setTimeout(() => {
      if (!document.querySelector('[role="dialog"], [data-recorrido]')) setVentana(true);
    }, 4000);
    return () => window.clearTimeout(t);
  }, [vista, datos, estado]);

  useEffect(() => {
    misAvisosApi
      .ver()
      .then(setDatos)
      .catch(() => setDatos(null));
  }, []);

  useEffect(() => ponerNumeroEnIcono(chats + comentarios), [chats, comentarios]);

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    const alMensaje = (e: MessageEvent) => {
      const d = e.data as { tipo?: string; link?: string; aviso?: { titulo?: string; cuerpo?: string; link?: string } };
      if (d?.tipo === 'halyon:ir' && d.link) navigate(d.link);
      if (d?.tipo === 'halyon:aviso' && d.aviso) {
        const link = d.aviso.link;
        toast(d.aviso.titulo ?? 'Aviso nuevo', {
          description: d.aviso.cuerpo || undefined,
          action: link ? { label: 'Ver', onClick: () => navigate(link) } : undefined,
        });
      }
    };
    navigator.serviceWorker.addEventListener('message', alMensaje);
    return () => navigator.serviceWorker.removeEventListener('message', alMensaje);
  }, [navigate]);

  const enNotificaciones = pathname.startsWith('/crm/ajustes') && /seccion=(cuenta|notificaciones)/.test(search);
  const celular = typeof window !== 'undefined' && window.matchMedia('(max-width: 767px)').matches;
  const ventanaAvisos = (
    <Dialog open={ventana} onOpenChange={(v) => !v && marcarVista()}>
      <DialogContent className="sm:max-w-[440px]" data-ventana-avisos>
        <DialogHeader>
          <DialogTitle>Los avisos están apagados en {celular ? 'este celular' : 'esta compu'}</DialogTitle>
          <DialogDescription>¿Los prendemos? Te avisamos cuando un cliente te escriba, te pasen una charla o entre un turno, aunque tengas {MARCA.nombreCorto} cerrado.</DialogDescription>
        </DialogHeader>
        {/* Un ejemplo de cómo se ve un aviso */}
        <div className="rounded-2xl bg-paper-2 p-3" aria-hidden="true">
          <div className="flex items-start gap-3 rounded-xl bg-panel p-3 shadow-apoyado">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-paper-2">
              <HalyonMark size={20} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex items-baseline justify-between gap-2">
                <span className="text-sm font-semibold">María González</span>
                <span className="text-2xs text-ink-soft">ahora</span>
              </span>
              <span className="block text-2sm text-ink-soft">Hola, ¿me pasás el precio que hablamos?</span>
            </span>
          </div>
        </div>
        <p className="text-2xs text-ink-soft">Lo cambiás cuando quieras en Configuración → Mi cuenta → Avisos.</p>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={marcarVista}>
            Ahora no
          </Button>
          <Button
            data-prender-avisos
            onClick={async () => {
              marcarVista();
              if (datos && (await prenderAvisos(datos.push.clave_publica))) setDatos(await misAvisosApi.ver());
              await refrescar();
            }}
          >
            Prender avisos
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
  // Sin las claves de avisos en el servidor no se promete nada (la pantalla de Notificaciones lo explica)
  if (!datos?.push.disponible || estado === 'activo' || estado === 'no-soportado' || enNotificaciones) return null;
  if (cerrado) return ventanaAvisos;

  const texto =
    estado === 'iphone-instalar'
      ? `Para recibir avisos en el iPhone, agregá ${MARCA.nombreCorto} a tu pantalla de inicio.`
      : estado === 'iphone-viejo'
        ? 'Para recibir avisos, actualizá tu iPhone (iOS 16.4 o más).'
      : estado === 'bloqueado'
        ? 'Los avisos están bloqueados en este navegador: no te van a llegar los mensajes nuevos.'
        : 'No te van a llegar avisos de mensajes nuevos.';
  const accion = estado === 'sin-pedir' || estado === 'sin-anotar' ? 'Activar' : 'Ver cómo';

  return (
    <div role="status" className="flex items-center gap-3 border-b border-ambar/30 bg-ambar-bg px-4 py-2 text-2sm" data-cartel-avisos={estado}>
      <BellOff className="size-4 shrink-0 text-ambar" />
      <span className="min-w-0 flex-1">{texto}</span>
      <button
        type="button"
        className="shrink-0 font-semibold text-ink underline decoration-line-strong underline-offset-2"
        onClick={async () => {
          if (accion === 'Activar') {
            if (await prenderAvisos(datos.push.clave_publica)) setDatos(await misAvisosApi.ver());
            await refrescar();
          } else if (estado === 'iphone-instalar') setGuia(true);
          else navigate('/crm/ajustes?seccion=notificaciones');
        }}
      >
        {accion}
      </button>
      <button
        type="button"
        aria-label="Cerrar el aviso"
        className="shrink-0 rounded-md p-1 text-ink-soft hover:bg-ambar/10 hover:text-ink"
        onClick={() => {
          try {
            localStorage.setItem(CERRADO, String(Date.now()));
          } catch {
            /* sin almacenamiento: se cierra igual por ahora */
          }
          setCerrado(true);
        }}
      >
        <X className="size-4" />
      </button>
      {ventanaAvisos}
      <Dialog open={guia} onOpenChange={setGuia}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-[440px]">
          <DialogHeader>
            <DialogTitle>Avisos en el iPhone</DialogTitle>
            <DialogDescription>Agregá {MARCA.nombreCorto} a tu pantalla de inicio desde Safari y después activá los avisos.</DialogDescription>
          </DialogHeader>
          <GuiaAvisosIphone compacta />
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** Sin internet (A5.1): la app abre igual; este cartel explica por qué no hay datos nuevos. */
export function SinConexion() {
  const [sinRed, setSinRed] = useState(() => typeof navigator !== 'undefined' && navigator.onLine === false);
  useEffect(() => {
    const cambio = () => setSinRed(!navigator.onLine);
    window.addEventListener('online', cambio);
    window.addEventListener('offline', cambio);
    return () => {
      window.removeEventListener('online', cambio);
      window.removeEventListener('offline', cambio);
    };
  }, []);
  if (!sinRed) return null;
  return (
    <div role="status" className="flex items-center gap-3 border-b border-line-soft bg-paper-2 px-4 py-2 text-2sm" data-sin-conexion>
      <WifiOff className="size-4 shrink-0 text-ink-soft" />
      <span className="min-w-0 flex-1">Sin internet. Cuando vuelva la conexión, la app se pone al día sola.</span>
    </div>
  );
}
