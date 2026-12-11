import { initializeApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, GoogleAuthProvider } from 'firebase/auth';

// Config pública de Firebase (pensada para estar en el frontend). Viene por
// variables: VITE_FIREBASE_API_KEY, VITE_FIREBASE_PROJECT_ID, etc. (ver .env.example).
// AU-10: cada variable se lee por su nombre. Usar import.meta.env entero hace
// que Vite meta en el código público TODAS las variables VITE_* (también las
// que agrega Vercel con datos del repositorio y del despliegue).
const env = {
  VITE_FIREBASE_API_KEY: import.meta.env.VITE_FIREBASE_API_KEY,
  VITE_FIREBASE_PROJECT_ID: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  VITE_FIREBASE_AUTH_DOMAIN: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  VITE_FIREBASE_SENDER_ID: import.meta.env.VITE_FIREBASE_SENDER_ID,
  VITE_FIREBASE_APP_ID: import.meta.env.VITE_FIREBASE_APP_ID,
  VITE_DOMINIOS_LOGIN_PROPIO: import.meta.env.VITE_DOMINIOS_LOGIN_PROPIO,
};
const projectId = env.VITE_FIREBASE_PROJECT_ID;
if (!projectId || !env.VITE_FIREBASE_API_KEY) {
  throw new Error('Falta la configuración de Firebase (VITE_FIREBASE_PROJECT_ID y VITE_FIREBASE_API_KEY).');
}
/**
 * 05/10: Safari (y todo navegador del iPhone) no deja que el login de Google
 * termine en firebaseapp.com ("missing initial state"). Ahí el login termina
 * en el mismo dominio, que pasa /__/auth y /__/firebase a Firebase
 * (vercel.json). En Chrome sigue como siempre.
 */
// Los dominios propios que pasan /__/auth a Firebase (separados por coma). Vacío: el login de siempre.
const DOMINIOS_CON_LOGIN_PROPIO = (env.VITE_DOMINIOS_LOGIN_PROPIO || '').split(',').map((d) => d.trim().toLowerCase()).filter(Boolean);
function esSafari() {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  return /iPhone|iPad|iPod/.test(ua) || (/Safari\//.test(ua) && !/Chrome|Chromium|CriOS|FxiOS|Edg|OPR|Android/.test(ua));
}
const authDomainBase = env.VITE_FIREBASE_AUTH_DOMAIN || `${projectId}.firebaseapp.com`;
const host = typeof window !== 'undefined' ? window.location.hostname : '';
const firebaseConfig = {
  apiKey: env.VITE_FIREBASE_API_KEY,
  authDomain: esSafari() && DOMINIOS_CON_LOGIN_PROPIO.includes(host) ? host : authDomainBase,
  projectId,
  storageBucket: `${projectId}.firebasestorage.app`,
  messagingSenderId: env.VITE_FIREBASE_SENDER_ID,
  appId: env.VITE_FIREBASE_APP_ID,
};

export const firebaseApp = initializeApp(firebaseConfig);
export const auth = getAuth(firebaseApp);

/**
 * Login de desarrollo (emulador): solo si se compiló para eso (__LOGIN_DEV__,
 * decidido en vite.config.ts; en la compilación de producción es `false` y
 * esto desaparece del código público, AU-09) y la app corre en esta compu.
 */
const emulatorUrl = __LOGIN_DEV__ ? import.meta.env.VITE_FIREBASE_AUTH_EMULATOR : undefined;
const isLocalhost =
  typeof window !== 'undefined' && ['localhost', '127.0.0.1'].includes(window.location.hostname);
export const usingAuthEmulator = __LOGIN_DEV__ && Boolean(emulatorUrl && isLocalhost);
if (usingAuthEmulator && emulatorUrl) {
  connectAuthEmulator(auth, emulatorUrl, { disableWarnings: true });
}

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });
