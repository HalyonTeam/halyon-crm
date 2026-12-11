// Login nuevo (30/09): lo que la app guarda de la sesión, el medidor de la
// contraseña, los mensajes de error y los pasos después del link del mail.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  crearContrasenaPendiente,
  errorDeEntrada,
  fuerzaDeContrasena,
  googlePorUnir,
  guardarDispositivo,
  guardarGooglePorUnir,
  listaLaContrasena,
  motivoDeLaDireccion,
  olvidarDispositivo,
  pedirCrearContrasena,
  tokenDelDispositivo,
} from './sesion';

const almacen = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
};

describe('la contraseña: 8 o más y un medidor simple', () => {
  it('menos de 8 no se acepta', () => {
    expect(fuerzaDeContrasena('').ok).toBe(false);
    expect(fuerzaDeContrasena('abc1234').ok).toBe(false);
    expect(fuerzaDeContrasena('abc1234').nivel).toBe(0);
  });
  it('las muy usadas o repetidas son débiles', () => {
    expect(fuerzaDeContrasena('12345678').nivel).toBe(1);
    expect(fuerzaDeContrasena('aaaaaaaaaa').nivel).toBe(1);
    expect(fuerzaDeContrasena('password1').nivel).toBe(1);
  });
  it('más largo y variado es mejor', () => {
    expect(fuerzaDeContrasena('perritos').nivel).toBe(1);
    expect(fuerzaDeContrasena('perritos7').nivel).toBe(2);
    expect(fuerzaDeContrasena('Perritos7').nivel).toBe(3);
    expect(fuerzaDeContrasena('Mi perro Toby come 3 veces').nivel).toBe(4);
    expect(fuerzaDeContrasena('Mi perro Toby come 3 veces').ok).toBe(true);
  });
});

describe('el dispositivo de confianza', () => {
  it('se guarda por mail y se olvida al cerrar sesión', () => {
    const a = almacen();
    expect(tokenDelDispositivo('ana@x.com', a)).toBeNull();
    guardarDispositivo('Ana@X.com', 'id.secreto', a);
    expect(tokenDelDispositivo('ana@x.com', a)).toBe('id.secreto');
    expect(tokenDelDispositivo('otra@x.com', a)).toBeNull();
    olvidarDispositivo(a);
    expect(tokenDelDispositivo('ana@x.com', a)).toBeNull();
  });
});

describe('volver del link del mail', () => {
  it('sabe si tiene que pedir la contraseña', () => {
    expect(motivoDeLaDireccion('?contrasena=1&mode=signIn')).toBe('crear');
    expect(motivoDeLaDireccion('?contrasena=1&invitacion=1')).toBe('invitacion');
    expect(motivoDeLaDireccion('?registro=1')).toBe('registro');
    expect(motivoDeLaDireccion('?mode=signIn&oobCode=x')).toBeNull();
  });
  it('el paso pendiente queda en la pestaña hasta que la crea o lo deja para después', () => {
    const p = almacen();
    expect(crearContrasenaPendiente(p)).toBeNull();
    pedirCrearContrasena('invitacion', p);
    expect(crearContrasenaPendiente(p)).toBe('invitacion');
    listaLaContrasena(p);
    expect(crearContrasenaPendiente(p)).toBeNull();
  });
});

describe('Google que quedó por unir', () => {
  it('solo para el mismo mail y por un rato', () => {
    const p = almacen();
    guardarGooglePorUnir('ana@x.com', { idToken: 'x' }, p, 1000);
    expect(googlePorUnir('otra@x.com', p, 2000)).toBeNull();
    expect(googlePorUnir('ANA@x.com', p, 2000)).toEqual({ idToken: 'x' });
    expect(googlePorUnir('ana@x.com', p, 1000 + 31 * 60_000)).toBeNull();
  });
});

describe('los errores, en castellano y sin decir si el mail existe', () => {
  it('mail o contraseña: el mismo mensaje', () => {
    const a = errorDeEntrada({ code: 'auth/invalid-credential' });
    expect(a).toBe(errorDeEntrada({ code: 'auth/user-not-found' }));
    expect(a).toBe(errorDeEntrada({ code: 'auth/wrong-password' }));
    expect(a).toMatch(/no coinciden/);
  });
  it('cerrar la ventana de Google no es un error', () => {
    expect(errorDeEntrada({ code: 'auth/popup-closed-by-user' })).toBeNull();
  });
  it('muchos intentos lo manda a crear una nueva', () => {
    expect(errorDeEntrada({ code: 'auth/too-many-requests' })).toMatch(/Olvidaste/);
  });
});

describe('la pantalla de entrar', () => {
  const login = readFileSync(join(__dirname, '../auth/login-page.tsx'), 'utf8');
  it('prioriza mail y contraseña, con Google arriba y el link solo de respaldo', () => {
    expect(login).toMatch(/Continuar con Google/);
    expect(login).toMatch(/¿Olvidaste tu contraseña\?/);
    // Pedido de Maxi (03/10): una sola línea para crear la cuenta, sin la entrada vieja de "primera vez"
    expect(login).toMatch(/¿Todavía no tenés cuenta\?/);
    expect(login).toMatch(/y probá 14 días gratis/);
    expect(login).not.toMatch(/¿Es la primera vez o todavía no tenés contraseña\?/);
    expect(login).not.toMatch(/Mandame el link para entrar/);
    expect(login.indexOf('data-entrar-google')).toBeLessThan(login.indexOf('data-form-entrar'));
  });
  it('cada pedido lleva el dispositivo de confianza y cerrar sesión lo revoca', () => {
    const api = readFileSync(join(__dirname, 'crm-api.ts'), 'utf8');
    expect(api).toMatch(/'X-Halyon-Dispositivo': token/);
    const ctx = readFileSync(join(__dirname, 'auth-context.tsx'), 'utf8');
    expect(ctx).toMatch(/salirDelDispositivo\(\)/);
    expect(ctx).toMatch(/olvidarDispositivo\(\)/);
  });
});
