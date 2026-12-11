/*
 * Service worker de Halyon (A5.1, A5.2, A5.5).
 *
 * - Abre rápido y muestra algo aunque se corte internet: las pantallas se
 *   piden a la red primero y, si no hay, se usa la última guardada. Lo que no
 *   cambia (el código compilado, las letras, los íconos) se guarda y se usa
 *   directo. La API nunca pasa por acá (es otro dominio).
 * - Avisos push: llegan aunque la app esté cerrada. Si la app está abierta y a
 *   la vista en este dispositivo, no se muestra el aviso del sistema: la app
 *   lo muestra adentro (así no llega dos veces). Cada evento tiene su etiqueta:
 *   si llega repetido, reemplaza al anterior en vez de sumarse.
 * - El número del ícono de la app (las charlas sin leer), donde el sistema lo
 *   permite.
 */
// v2 (05/10): la v1 podía guardar la página de inicio en lugar de un archivo de
// código (Vercel la devolvía si el archivo era de otra versión) y el CRM quedaba
// en blanco después de entrar. Al activarse, la v2 borra la copia vieja.
// v3 (10/10): sin las letras (ver FIJOS); al activarse borra la copia de la v2.
// v4 (11/10, CV-152): los íconos nuevos (la Y 3D) y la foto de compartir tienen el
// mismo nombre que los viejos; con la caché nueva se bajan de nuevo.
// v5 (12/10): el ícono del iPhone con otro nombre; se descarta lo guardado antes
const CACHE = 'halyon-v5';
// 10/10: las letras ya no pasan por acá. La precarga de la letra (index.html, Nunito desde el 10/10) y el
// @font-face tienen que salir del mismo lado: servida por el service worker, Chrome
// avisaba "preloaded but not used" y "cross-world service worker resource mismatch"
// y la bajaba dos veces. Las letras quedan en la caché del navegador (un año, vercel.json).
const FIJOS = ['/assets/', '/icons/', '/brand/'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(['/', '/manifest.webmanifest'])).catch(() => {}));
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    (async () => {
      for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // El login de Google (Firebase) y los archivos de versión, siempre de la red
  // 08/10: la vuelta de la página de pago tampoco (no se guarda como la página de inicio)
  if (url.pathname.startsWith('/__/') || url.pathname === '/version.json' || url.pathname === '/sw.js') return;

  if (req.mode === 'navigate') {
    e.respondWith(
      (async () => {
        try {
          const r = await fetch(req);
          if (r.ok) {
            const c = await caches.open(CACHE);
            await c.put('/', r.clone());
          }
          return r;
        } catch {
          const c = await caches.open(CACHE);
          return (await c.match('/')) || new Response('<h1>Sin conexión</h1><p>Volvé a intentar cuando tengas internet.</p>', { headers: { 'content-type': 'text/html; charset=utf-8' } });
        }
      })(),
    );
    return;
  }

  if (FIJOS.some((p) => url.pathname.startsWith(p))) {
    e.respondWith(
      (async () => {
        const c = await caches.open(CACHE);
        const guardado = await c.match(req);
        if (guardado && !esPagina(guardado)) return guardado;
        let r = await fetch(req);
        // Un archivo de código que llega como página es una copia vieja del
        // navegador: se pide de nuevo a la red, salteando esa copia
        if (esPagina(r)) r = await fetch(req.url, { cache: 'reload', credentials: 'same-origin' });
        if (r.ok && !esPagina(r)) c.put(req, r.clone());
        return r;
      })(),
    );
  }
});

/** ¿Es una página (HTML)? Lo de /assets/, /fonts/… nunca lo es. */
function esPagina(r) {
  return (r.headers.get('content-type') || '').includes('text/html');
}

async function ponerNumero(n) {
  try {
    if (typeof n !== 'number') return;
    if (n > 0 && self.navigator.setAppBadge) await self.navigator.setAppBadge(n);
    else if (self.navigator.clearAppBadge) await self.navigator.clearAppBadge();
  } catch {
    /* el sistema no lo permite */
  }
}

self.addEventListener('push', (e) => {
  let d = {};
  try {
    d = e.data ? e.data.json() : {};
  } catch {
    d = { titulo: e.data ? e.data.text() : 'Halyon' };
  }
  e.waitUntil(
    (async () => {
      await ponerNumero(d.numero);
      const ventanas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const aLaVista = ventanas.find((v) => v.visibilityState === 'visible' && v.focused);
      if (aLaVista) {
        aLaVista.postMessage({ tipo: 'halyon:aviso', aviso: d });
        return;
      }
      await self.registration.showNotification(d.titulo || 'Halyon', {
        body: d.cuerpo || '',
        tag: d.etiqueta || undefined,
        renotify: !!d.etiqueta,
        silent: d.sonido === false,
        icon: '/icons/icon-192.png',
        badge: '/icons/icon-192.png',
        data: { link: d.link || '/crm/hoy', clave: d.clave || null },
        timestamp: d.cuando ? Date.parse(d.cuando) : Date.now(),
      });
    })(),
  );
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const link = (e.notification.data && e.notification.data.link) || '/crm/hoy';
  e.waitUntil(
    (async () => {
      const ventanas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const propia = ventanas.find((v) => new URL(v.url).origin === self.location.origin);
      if (propia) {
        await propia.focus();
        propia.postMessage({ tipo: 'halyon:ir', link });
        return;
      }
      await self.clients.openWindow(link);
    })(),
  );
});

self.addEventListener('message', (e) => {
  if (e.data && e.data.tipo === 'halyon:numero') e.waitUntil(ponerNumero(e.data.n));
});
