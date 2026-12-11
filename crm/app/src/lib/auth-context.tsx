import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  GoogleAuthProvider,
  isSignInWithEmailLink,
  linkWithCredential,
  linkWithPopup,
  OAuthCredential,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithEmailLink,
  signInWithPopup,
  signOut as firebaseSignOut,
  updatePassword,
  type User,
} from 'firebase/auth';
import { API_URL, cambiarSoporte, cuentaApi, elegirEmpresa, misAvisosApi, onDosPasosRequerido } from './crm-api';
import { apagarAvisosDeEsteNavegador } from './web-app';
import { auth, googleProvider } from './firebase';
import {
  crearContrasenaPendiente,
  googlePorUnir,
  guardarDispositivo,
  guardarGooglePorUnir,
  listaLaContrasena,
  motivoDeLaDireccion,
  olvidarDispositivo,
  olvidarGooglePorUnir,
  pedirCrearContrasena,
  tokenDelDispositivo,
  type MotivoContrasena,
} from './sesion';
import { borrarMemorias } from '@/crm/lib/pipo-memoria';

/** Donde se guarda el mail al pedir el link (para entrar sin volver a escribirlo). */
export const CLAVE_MAIL_LINK = 'halyon-mail-para-entrar';

/** ¿La página se abrió desde el link de entrada que llegó por mail? */
export const esLinkDeEntrada = () => typeof window !== 'undefined' && isSignInWithEmailLink(auth, window.location.href);

/**
 * Qué falta, con la sesión de Firebase ya abierta, para usar la app:
 * - `revisando`: se está preguntando a la API si este navegador es de confianza;
 * - `contrasena`: volvió del link del mail y tiene que crear su contraseña;
 * - `codigo`: tiene los dos pasos prendidos y este navegador es nuevo;
 * - `listo`: adentro.
 */
export type PasoDeEntrada = 'revisando' | 'contrasena' | 'codigo' | 'listo';

/** Entró con Google y ese mail ya tenía cuenta con contraseña: hay que entrar con la contraseña y se une. */
export class CuentaConOtraForma extends Error {
  constructor(public email: string | null) {
    super('cuenta-con-otra-forma');
    this.name = 'CuentaConOtraForma';
  }
}

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  paso: PasoDeEntrada;
  /** Por qué se pide la contraseña (link de "crear", invitación o registro). */
  motivoContrasena: MotivoContrasena | null;
  signInWithGoogle: () => Promise<void>;
  /** La forma habitual: mail y contraseña (la guarda Firebase). */
  entrarConContrasena: (email: string, clave: string) => Promise<void>;
  /** Respaldo: manda al mail un link para entrar (lo arma la API con la marca). */
  enviarLinkDeEntrada: (email: string) => Promise<void>;
  /**
   * Termina de entrar con el link del mail (en la misma pestaña que lo abrió).
   * `link`: el link a usar, si no es la dirección de la página (ON2: el que
   * devuelve la API al confirmar el código de 6 números).
   */
  entrarConLink: (email: string, link?: string) => Promise<void>;
  /** Crea o cambia la contraseña de quien está adentro. */
  crearContrasena: (clave: string) => Promise<void>;
  /** "Lo hago después": sigue sin contraseña (la crea desde Mi cuenta). */
  saltarContrasena: () => void;
  /** Este navegador quedó de confianza (la API dio el token al confirmar el código). */
  dispositivoConfirmado: (token: string) => void;
  /** Une Google a la cuenta de quien está adentro (Mi cuenta → Seguridad). */
  unirGoogle: () => Promise<void>;
  signOut: () => Promise<void>;
  getIdToken: () => Promise<string | null>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

/** El paso siguiente según lo que diga la API (si no responde, sigue: la API igual lo frena). */
async function pasoSegunLaApi(): Promise<PasoDeEntrada> {
  try {
    const s = await cuentaApi.seguridad();
    return s.dispositivo_ok ? 'listo' : 'codigo';
  } catch {
    return 'listo';
  }
}

/** Si quedó una cuenta de Google por unir (entró con Google y tenía contraseña), se une ahora. */
async function unirGooglePendiente(u: User) {
  const json = googlePorUnir(u.email);
  if (!json) return;
  olvidarGooglePorUnir();
  try {
    await linkWithCredential(u, OAuthCredential.fromJSON(json) as OAuthCredential);
  } catch (err) {
    console.warn('[login] no se pudo unir Google:', (err as Error).message);
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [paso, setPaso] = useState<PasoDeEntrada>('revisando');
  const [motivoContrasena, setMotivoContrasena] = useState<MotivoContrasena | null>(null);
  const cuentaAnterior = useRef<string | null>(null);

  const revisar = useCallback(async (u: User) => {
    const motivo = crearContrasenaPendiente();
    if (motivo) {
      setMotivoContrasena(motivo);
      setPaso('contrasena');
      return;
    }
    setPaso('revisando');
    await unirGooglePendiente(u);
    setPaso(await pasoSegunLaApi());
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (firebaseUser) => {
      const antes = cuentaAnterior.current;
      const ahora = firebaseUser?.uid ?? null;
      cuentaAnterior.current = ahora;
      // Salió o entró otra cuenta (también desde otra pestaña): se recarga la
      // app para que no quede en memoria nada de la cuenta anterior (empresa,
      // buscador, charlas, avisos ni pedidos a medio camino).
      if (antes && antes !== ahora) {
        cambiarSoporte(null);
        window.location.replace('/login');
        return;
      }
      setUser(firebaseUser);
      if (!firebaseUser) {
        setPaso('revisando');
        setLoading(false);
        return;
      }
      // La sesión queda guardada en este navegador (Firebase la guarda solo y
      // no pide nada más mientras no se cierre sesión). Antes de mostrar la
      // app, se revisa si falta crear la contraseña o el código de dos pasos.
      void revisar(firebaseUser).finally(() => setLoading(false));
    });
    return unsub;
  }, [revisar]);

  // La API pide el código en medio de la sesión (por ejemplo, el dueño lo empezó a exigir)
  useEffect(() => onDosPasosRequerido(() => setPaso((p) => (p === 'contrasena' ? p : 'codigo'))), []);

  async function signInWithGoogle() {
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const e = err as { code?: string; customData?: { email?: string } };
      if (e.code === 'auth/account-exists-with-different-credential') {
        const cred = GoogleAuthProvider.credentialFromError(err as never);
        const email = e.customData?.email ?? null;
        if (cred && email) guardarGooglePorUnir(email, cred.toJSON());
        throw new CuentaConOtraForma(email);
      }
      throw err;
    }
  }

  async function entrarConContrasena(email: string, clave: string) {
    await signInWithEmailAndPassword(auth, email.trim().toLowerCase(), clave);
  }

  async function enviarLinkDeEntrada(email: string) {
    const limpio = email.trim().toLowerCase();
    // Lo manda la API (con la marca de Halyon y solo a mails invitados), no Firebase
    const r = await fetch(`${API_URL}/api/public/entrar/link`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: limpio }),
    });
    if (!r.ok) {
      const cuerpo = (await r.json().catch(() => null)) as { error?: string } | null;
      throw new Error(r.status === 429 ? 'too-many-requests' : r.status === 400 ? 'invalid-email' : cuerpo?.error || 'link');
    }
    try {
      localStorage.setItem(CLAVE_MAIL_LINK, limpio);
    } catch {
      /* sin localStorage: al abrir el link se pide el mail de nuevo */
    }
  }

  async function entrarConLink(email: string, link?: string) {
    const usado = link ?? window.location.href;
    // Volvió del mail de "crear contraseña", de la invitación o del registro: al entrar la pide
    let motivo: MotivoContrasena | null = null;
    try {
      motivo = motivoDeLaDireccion(new URL(usado).search);
    } catch {
      motivo = null;
    }
    if (motivo) pedirCrearContrasena(motivo);
    try {
      await signInWithEmailLink(auth, email.trim().toLowerCase(), usado);
    } catch (err) {
      if (motivo) listaLaContrasena();
      throw err;
    }
    try {
      localStorage.removeItem(CLAVE_MAIL_LINK);
    } catch {
      /* nada */
    }
    // Sin el código en la dirección (no se puede usar dos veces)
    window.history.replaceState(null, '', `${import.meta.env.BASE_URL}login`);
  }

  async function crearContrasena(clave: string) {
    const u = auth.currentUser;
    if (!u) throw new Error('auth/no-current-user');
    await updatePassword(u, clave);
    const pendiente = crearContrasenaPendiente();
    listaLaContrasena();
    setMotivoContrasena(null);
    // Cambiar la contraseña da por vencidas las sesiones anteriores: se vuelve
    // a entrar con la nueva (misma cuenta, sin salir), así el token es de ahora
    if (u.email) await signInWithEmailAndPassword(auth, u.email, clave).catch(() => {});
    await cuentaApi.contrasenaLista().catch(() => {});
    if (pendiente) await revisar(auth.currentUser ?? u);
  }

  function saltarContrasena() {
    listaLaContrasena();
    setMotivoContrasena(null);
    if (auth.currentUser) void revisar(auth.currentUser);
  }

  function dispositivoConfirmado(token: string) {
    const email = auth.currentUser?.email;
    if (email) guardarDispositivo(email, token);
    setPaso('listo');
  }

  async function unirGoogle() {
    const u = auth.currentUser;
    if (!u) throw new Error('auth/no-current-user');
    await linkWithPopup(u, googleProvider);
  }

  async function signOut() {
    // Antes de salir (todavía con la sesión): este navegador deja de recibir avisos
    await apagarAvisosDeEsteNavegador((endpoint) => misAvisosApi.salir(endpoint));
    // Y deja de ser de confianza: la próxima vez, con los dos pasos prendidos, pide el código
    if (tokenDelDispositivo()) await cuentaApi.salirDelDispositivo().catch(() => {});
    // Y el pase de esta sesión deja de valer en el servidor (aunque alguien lo haya copiado)
    await cuentaApi.salir().catch(() => {});
    olvidarDispositivo();
    olvidarGooglePorUnir();
    listaLaContrasena();
    cambiarSoporte(null);
    elegirEmpresa(null);
    // La charla con Pipo guardada en esta pestaña no queda para quien entre después (F3)
    borrarMemorias();
    // Seg (compu compartida): tampoco el mail del último ingreso, los modos de
    // prueba de las charlas ni el borrador del registro
    for (const [almacen, clave] of [
      ['local', CLAVE_MAIL_LINK],
      ['local', 'halyon:modo-charla-prueba'],
      ['pestana', 'halyon:registro-borrador'],
      ['local', 'halyon:registro-borrador'],
      ['pestana', 'halyon:solo-super'],
    ] as const) {
      try {
        (almacen === 'local' ? window.localStorage : window.sessionStorage).removeItem(clave);
      } catch {
        /* sin almacenamiento: no hay nada guardado */
      }
    }
    await firebaseSignOut(auth);
    // Y nada de la cuenta anterior queda en la memoria de la página (avisos,
    // listas, fotos): se vuelve a cargar de cero en el login
    window.location.replace('/login');
  }

  // Para usarlo en llamadas al backend: Authorization: Bearer <token>
  async function getIdToken(): Promise<string | null> {
    if (!user) return null;
    return user.getIdToken();
  }

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        paso,
        motivoContrasena,
        signInWithGoogle,
        entrarConContrasena,
        enviarLinkDeEntrada,
        entrarConLink,
        crearContrasena,
        saltarContrasena,
        dispositivoConfirmado,
        unirGoogle,
        signOut,
        getIdToken,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth debe usarse dentro de <AuthProvider>');
  return ctx;
}
