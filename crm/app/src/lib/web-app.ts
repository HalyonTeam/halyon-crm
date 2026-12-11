/**
 * La web app (A5.1, A5.4): el service worker, la instalación en la pantalla
 * de inicio y el permiso de avisos de este dispositivo. Lo que se puede
 * probar sin navegador (nombres, estados) está separado en funciones puras.
 */
import { MARCA } from './marca';

export type Plataforma = 'iphone' | 'android' | 'compu';
export type Navegador = 'chrome' | 'edge' | 'firefox' | 'safari' | 'samsung' | 'otro';

export function plataformaDe(ua: string): Plataforma {
  if (/iPhone|iPad|iPod/i.test(ua)) return 'iphone';
  if (/Android/i.test(ua)) return 'android';
  return 'compu';
}

export function navegadorDe(ua: string): Navegador {
  if (/SamsungBrowser/i.test(ua)) return 'samsung';
  if (/Edg\//i.test(ua)) return 'edge';
  if (/Firefox|FxiOS/i.test(ua)) return 'firefox';
  if (/CriOS|Chrome/i.test(ua)) return 'chrome';
  if (/Safari/i.test(ua)) return 'safari';
  return 'otro';
}

const NOMBRE_NAVEGADOR: Record<Navegador, string> = { chrome: 'Chrome', edge: 'Edge', firefox: 'Firefox', safari: 'Safari', samsung: 'Samsung Internet', otro: 'Navegador' };

/** "Chrome en Android", "Safari en iPhone", "Chrome en Mac"… para la lista de dispositivos. */
export function nombreDispositivo(ua: string): string {
  const p = plataformaDe(ua);
  const donde = p === 'iphone' ? (/iPad/i.test(ua) ? 'iPad' : 'iPhone') : p === 'android' ? 'Android' : /Mac OS X|Macintosh/i.test(ua) ? 'Mac' : /Windows/i.test(ua) ? 'Windows' : /Linux/i.test(ua) ? 'Linux' : 'compu';
  return `${NOMBRE_NAVEGADOR[navegadorDe(ua)]} en ${donde}`;
}

/** La versión de iOS del celular (de su navegador), o null si no es un iPhone o iPad. */
export function versionIOS(ua: string): [number, number] | null {
  if (plataformaDe(ua) !== 'iphone') return null;
  const m = ua.match(/OS (\d+)[_.](\d+)/);
  return m ? [Number(m[1]), Number(m[2])] : null;
}

/** Apple manda avisos a las web apps desde iOS 16.4. */
export function iosConAvisos(ua: string): boolean {
  const v = versionIOS(ua);
  if (!v) return true;
  return v[0] > 16 || (v[0] === 16 && v[1] >= 4);
}

export type EstadoAvisos =
  /** Este navegador no puede recibir avisos. */
  | 'no-soportado'
  /** iPhone con iOS anterior a 16.4: hay que actualizarlo. */
  | 'iphone-viejo'
  /** iPhone: hay que agregar la app a la pantalla de inicio primero (iOS 16.4 o más). */
  | 'iphone-instalar'
  /** La persona los bloqueó: hay que habilitarlos en el navegador. */
  | 'bloqueado'
  /** Nunca se pidió el permiso (o se cerró el cartel). */
  | 'sin-pedir'
  /** Hay permiso pero este dispositivo todavía no está anotado. */
  | 'sin-anotar'
  | 'activo';

export function estadoAvisos(e: { soportado: boolean; plataforma: Plataforma; instalada: boolean; permiso: NotificationPermission | 'no'; anotado: boolean; iosViejo?: boolean }): EstadoAvisos {
  if (e.plataforma === 'iphone' && e.iosViejo) return 'iphone-viejo';
  if (e.plataforma === 'iphone' && !e.instalada) return 'iphone-instalar';
  if (!e.soportado || e.permiso === 'no') return 'no-soportado';
  if (e.permiso === 'denied') return 'bloqueado';
  if (e.permiso === 'default') return 'sin-pedir';
  return e.anotado ? 'activo' : 'sin-anotar';
}

/** Cómo desbloquear los avisos en cada navegador (A5.4). */
export function comoDesbloquear(n: Navegador, p: Plataforma): string[] {
  if (p === 'iphone') return ['Abrí Ajustes del iPhone → Notificaciones.', `Buscá ${MARCA.nombreCorto} en la lista.`, 'Prendé "Permitir notificaciones".'];
  if (p === 'android' && (n === 'chrome' || n === 'samsung')) return ['Tocá el candado o los tres puntos al lado de la dirección.', 'Entrá a Permisos (o Configuración del sitio) → Notificaciones.', 'Elegí "Permitir" y volvé a esta pantalla.'];
  if (n === 'safari') return ['Arriba, en Safari → Ajustes → Sitios web → Notificaciones.', 'Buscá esta dirección y elegí "Permitir".', 'Volvé a esta pantalla.'];
  if (n === 'firefox') return ['Tocá el ícono a la izquierda de la dirección.', 'En Permisos, sacá el bloqueo de "Enviar notificaciones".', 'Recargá la página.'];
  return ['Tocá el ícono a la izquierda de la dirección (el candado o los controles).', 'En Notificaciones, elegí "Permitir".', 'Recargá la página.'];
}

/** Pasos para agregar la app a la pantalla de inicio (A5.1). */
export function pasosInstalar(n: Navegador, p: Plataforma): string[] {
  if (p === 'iphone')
    return n === 'safari'
      ? ['Tocá el botón Compartir (el cuadrado con la flecha para arriba), abajo.', 'Bajá y tocá "Agregar a inicio".', `Tocá "Agregar". Abrí ${MARCA.nombreCorto} desde el ícono nuevo.`]
      : ['Abrí esta página en Safari (en iPhone, solo Safari la puede instalar).', 'Tocá Compartir → "Agregar a inicio".', `Abrí ${MARCA.nombreCorto} desde el ícono nuevo.`];
  if (p === 'android') return ['Tocá los tres puntos de arriba a la derecha.', 'Elegí "Instalar app" o "Agregar a pantalla principal".', 'Confirmá. Queda como una app más.'];
  return ['En la barra de la dirección, tocá el ícono de instalar (una pantalla con una flecha).', 'Confirmá con "Instalar".', `${MARCA.nombreCorto} queda con su propio ícono y ventana.`];
}

/** La clave pública del servidor de avisos, en el formato que pide el navegador. */
export function claveABytes(base64url: string): Uint8Array<ArrayBuffer> {
  const relleno = '='.repeat((4 - (base64url.length % 4)) % 4);
  const b64 = (base64url + relleno).replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// ─── Lo que usa el navegador ────────────────────────────────────────────────

export const avisosSoportados = () => typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

export function appInstalada(): boolean {
  if (typeof window === 'undefined') return false;
  return window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

/** Registra el service worker (una vez, al abrir la app). */
export function registrarServiceWorker() {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch((e) => console.warn('[web app] no se pudo registrar:', e));
  });
}

/** Android y compu: el navegador ofrece instalar; se guarda el pedido para un botón propio. */
type PedidoInstalar = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> };
let pedido: PedidoInstalar | null = null;
const oyentes = new Set<() => void>();
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    pedido = e as PedidoInstalar;
    oyentes.forEach((f) => f());
  });
  window.addEventListener('appinstalled', () => {
    pedido = null;
    oyentes.forEach((f) => f());
  });
}
export const puedeInstalarDirecto = () => !!pedido;
export function alCambiarInstalacion(f: () => void) {
  oyentes.add(f);
  return () => void oyentes.delete(f);
}
export async function instalarDirecto(): Promise<boolean> {
  if (!pedido) return false;
  await pedido.prompt();
  const { outcome } = await pedido.userChoice;
  pedido = null;
  oyentes.forEach((f) => f());
  return outcome === 'accepted';
}

/** La suscripción de este navegador (si ya tiene una). */
export async function suscripcionActual(): Promise<PushSubscription | null> {
  if (!avisosSoportados()) return null;
  const reg = await navigator.serviceWorker.getRegistration();
  return (await reg?.pushManager.getSubscription()) ?? null;
}

/** Pide el permiso y suscribe este navegador. Devuelve la suscripción o null si no se dio permiso. */
export async function suscribir(clavePublica: string): Promise<PushSubscription | null> {
  if (!avisosSoportados()) return null;
  const permiso = await Notification.requestPermission();
  if (permiso !== 'granted') return null;
  const reg = (await navigator.serviceWorker.getRegistration()) ?? (await navigator.serviceWorker.register('/sw.js'));
  await navigator.serviceWorker.ready;
  const previa = await reg.pushManager.getSubscription();
  if (previa) return previa;
  return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: claveABytes(clavePublica) });
}

/**
 * Al cerrar sesión: este navegador deja de recibir avisos. Primero se le avisa
 * a la API (para que borre el dispositivo) y después se da de baja acá. Nunca
 * traba la salida: si algo falla o tarda, sigue.
 */
export async function apagarAvisosDeEsteNavegador(
  avisarALaApi: (endpoint: string) => Promise<unknown>,
  actual: () => Promise<Pick<PushSubscription, 'endpoint' | 'unsubscribe'> | null> = suscripcionActual,
  esperaMs = 3000,
): Promise<boolean> {
  try {
    const s = await actual();
    if (!s) return false;
    await Promise.race([avisarALaApi(s.endpoint).catch(() => null), new Promise((r) => setTimeout(r, esperaMs))]);
    await s.unsubscribe().catch(() => false);
    return true;
  } catch {
    return false;
  }
}

/** El número en el ícono de la app (charlas sin leer), donde se puede. */
export function ponerNumeroEnIcono(n: number) {
  try {
    const nav = navigator as Navigator & { setAppBadge?: (n: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
    if (n > 0) void nav.setAppBadge?.(n).catch(() => {});
    else void nav.clearAppBadge?.().catch(() => {});
  } catch {
    /* sin soporte */
  }
}
