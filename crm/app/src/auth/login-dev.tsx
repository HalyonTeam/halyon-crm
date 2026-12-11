/**
 * Entrar con los usuarios de prueba del emulador de Firebase (solo en esta
 * compu). AU-09 / OBS-03: este archivo NO entra en la compilación de
 * producción. Lo carga login-page solo si __LOGIN_DEV__ es verdadero, y eso
 * se decide al compilar (vite.config.ts: servidor de desarrollo, o
 * `vite build --mode emulador`, y con VITE_FIREBASE_AUTH_EMULATOR puesta).
 * No hay nada en el navegador que lo pueda prender. `scripts/revisar-build.mjs`
 * revisa en cada compilación que los mails de prueba y la contraseña no estén.
 */
import { useState } from 'react';
import { signInWithEmailAndPassword } from 'firebase/auth';
import { auth } from '@/lib/firebase';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

const USUARIOS_DEV: Array<[string, string]> = [
  ['dueno@halyon.test', 'Dueño de prueba'],
  ['ventas@halyon.test', 'Vendedora de prueba'],
  ['duena@demo.test', 'Empresa demo (Turnos)'],
  ['clases@demo.test', 'Clases demo'],
  ['resto@demo.test', 'Restaurante demo'],
  // CV-170: la demo con Pedidos, tienda, caja y opciones prendidas
  ['duena@lomada.demo.example.com', 'Comercio (Lomada, Pedidos)'],
  ['inmo@demo.test', 'Inmobiliaria demo'],
  ['nueva@demo.test', 'Empresa nueva'],
];

/** La contraseña de todos los usuarios del emulador (crm/dev/auth-seed). */
const CLAVE_DEV = 'halyon-dev';

const entrar = (email: string) => signInWithEmailAndPassword(auth, email, CLAVE_DEV);

export default function LoginDev({ onError }: { onError: (mensaje: string | null) => void }) {
  const [otro, setOtro] = useState('');
  return (
    <div className="mt-6 rounded-xl border border-dashed border-line-strong p-4">
      <p className="text-2sm font-medium">Entrar sin contraseña</p>
      <p className="mt-0.5 text-2xs text-ink-soft">Solo en esta compu, con usuarios de prueba.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {USUARIOS_DEV.map(([email, label]) => (
          <Button
            key={email}
            data-dev-email={email}
            variant="outline"
            size="sm"
            
            onClick={() => {
              onError(null);
              entrar(email).catch(() => onError('El login de prueba no responde. ¿Está prendido el emulador?'));
            }}
          >
            {label}
          </Button>
        ))}
      </div>
      <form
        className="mt-3 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!otro.trim()) return;
          onError(null);
          entrar(otro.trim()).catch(() => onError('Ese usuario de prueba no existe en el emulador.'));
        }}
      >
        <Input value={otro} onChange={(e) => setOtro(e.target.value)} placeholder="otro@mail.test" aria-label="Otro usuario de prueba" data-dev-otro />
        <Button type="submit" variant="outline">
          Entrar
        </Button>
      </form>
    </div>
  );
}
