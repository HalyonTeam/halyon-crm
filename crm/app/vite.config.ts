import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, URL } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv, type Plugin } from 'vite';

/**
 * Política de seguridad del contenido (CSP), armada al compilar según las
 * variables de entorno: la app solo habla con su API, Firebase y el Storage.
 * Sin dominios fijos en el código.
 */
function csp(env: Record<string, string>, loginDev: boolean): Plugin {
  const origen = (u?: string) => {
    try {
      return u ? new URL(u).origin : '';
    } catch {
      return '';
    }
  };
  const api = origen(env.VITE_API_URL);
  // Login de prueba (solo en compilaciones locales que lo usan, AU-09)
  const emulador = loginDev && env.VITE_FIREBASE_AUTH_EMULATOR ? origen(env.VITE_FIREBASE_AUTH_EMULATOR) : '';
  const authDomain = env.VITE_FIREBASE_AUTH_DOMAIN ? `https://${env.VITE_FIREBASE_AUTH_DOMAIN}` : 'https://*.firebaseapp.com';
  const reglas = [
    "default-src 'self'",
    // Turnstile (el "no soy un robot" del registro) carga su script y su marco desde challenges.cloudflare.com
    "script-src 'self' https://apis.google.com https://www.gstatic.com https://challenges.cloudflare.com",
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self'",
    "img-src 'self' data: blob: https:",
    `media-src 'self' blob: https://*.supabase.co ${api}`.trim(),
    `connect-src 'self' ${api} ${emulador} https://ipapi.co https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://*.supabase.co ${authDomain} https://challenges.cloudflare.com`.replace(/\s+/g, ' ').trim(),
    // 'self': en Safari y el iPhone el login de Google usa el marco /__/auth/iframe
    // del mismo dominio (lib/firebase.ts); sin esto Safari lo bloquea y queda en "Entrando…".
    // Mapas de las propiedades (Google Maps embebido, sin clave)
    `frame-src 'self' ${authDomain} https://accounts.google.com https://www.google.com https://maps.google.com https://challenges.cloudflare.com`,
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    ...(api.startsWith('https:') ? ['upgrade-insecure-requests'] : []),
  ];
  return {
    name: 'halyon-csp',
    apply: 'build',
    transformIndexHtml(html) {
      return html.replace(
        '<meta charset="utf-8" />',
        `<meta charset="utf-8" />\n    <meta http-equiv="Content-Security-Policy" content="${reglas.join('; ')}" />`,
      );
    },
  };
}

/**
 * Marca (ON6): el nombre del producto en la pestaña, en el ícono del celular
 * y en el manifiesto de la web app sale de VITE_MARCA_NOMBRE y
 * VITE_MARCA_NOMBRE_CORTO (los mismos de src/lib/marca.ts). Sin variables,
 * quedan los de hoy.
 */
function marca(env: Record<string, string>): Plugin {
  const nombre = env.VITE_MARCA_NOMBRE?.trim() || 'Halyon';
  const corto = env.VITE_MARCA_NOMBRE_CORTO?.trim() || 'Halyon';
  const escapar = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string);
  let salida = 'dist';
  return {
    name: 'halyon-marca',
    configResolved(c) {
      salida = c.build.outDir;
    },
    transformIndexHtml(html) {
      return html
        .replace(/<title>[^<]*<\/title>/, `<title>${escapar(nombre)}</title>`)
        .replace(/(<meta name="apple-mobile-web-app-title" content=")[^"]*(")/, `$1${escapar(corto)}$2`);
    },
    writeBundle() {
      try {
        const archivo = join(salida, 'manifest.webmanifest');
        const m = JSON.parse(readFileSync(archivo, 'utf8'));
        writeFileSync(archivo, JSON.stringify({ ...m, name: nombre, short_name: corto }, null, 2));
      } catch {
        /* sin manifiesto: nada que cambiar */
      }
    },
  };
}

/**
 * Versión de la compilación (P11): la app la trae adentro y además se publica
 * /version.json. Si la app abierta ve que hay otra, se actualiza sola al
 * cambiar de pantalla, sin perder la sesión.
 */
function version(id: string): Plugin {
  return {
    name: 'halyon-version',
    apply: 'build',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ version: id }) });
    },
  };
}

export default defineConfig(({ mode, command }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  const idVersion = command === 'build' ? (process.env.VERCEL_GIT_COMMIT_SHA || '').slice(0, 12) || Date.now().toString(36) : 'dev';
  // AU-09 / OBS-03: el login con usuarios de prueba (emulador) existe solo en
  // el servidor de desarrollo o en una compilación local pedida a propósito
  // (`vite build --mode emulador`), y siempre con VITE_FIREBASE_AUTH_EMULATOR.
  // La compilación normal (`pnpm build`, Vercel) lo deja afuera aunque la
  // variable esté en .env.local. Se decide acá, al compilar: nada del
  // navegador lo puede prender.
  const loginDev = !!env.VITE_FIREBASE_AUTH_EMULATOR && (command === 'serve' || mode === 'emulador');
  return {
    plugins: [react(), tailwindcss(), csp(env, loginDev), version(idVersion), marca(env)],
    define: { __HALYON_VERSION__: JSON.stringify(idVersion), __LOGIN_DEV__: JSON.stringify(loginDev) },
    base: process.env.VITE_BASE_URL || '/',
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
      },
    },
    build: {
      chunkSizeWarningLimit: 1500,
    },
  };
});
