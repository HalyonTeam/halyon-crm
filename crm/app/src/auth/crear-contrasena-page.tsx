/**
 * "Creá tu contraseña" (login nuevo): después de entrar con el link del mail
 * (la invitación, "Es la primera vez", "¿Olvidaste tu contraseña?" o el
 * registro). Desde ahí entra siempre con su mail y esa contraseña. Se puede
 * dejar para después: la crea en Mi cuenta → Seguridad.
 */
import { useEffect, useState } from 'react';
import { LogOut } from '@/components/iconos';
import { useAuth } from '@/lib/auth-context';
import { pedirLinkDeContrasena } from '@/lib/crm-api';
import { errorDeEntrada, fuerzaDeContrasena } from '@/lib/sesion';
import { Button } from '@/components/ui/button';
import { tituloDePagina } from '@/lib/marca';
import { AuthLayout } from './auth-layout';
import { CampoContrasena } from './campo-contrasena';
import { PASOS_ALTA } from '@/lib/registro';
import { AvanceAlta } from '@/components/halyon/pasos';

export function CrearContrasenaPage() {
  const { user, motivoContrasena, crearContrasena, saltarContrasena, signOut } = useAuth();
  const [clave, setClave] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const fuerza = fuerzaDeContrasena(clave);

  useEffect(() => {
    document.title = tituloDePagina('Creá tu contraseña');
  }, []);

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    if (!fuerza.ok) {
      setError(fuerza.texto);
      return;
    }
    setError(null);
    setGuardando(true);
    try {
      await crearContrasena(clave);
    } catch (err) {
      const msg = (err as { code?: string })?.code ?? (err as Error)?.message ?? '';
      if (msg.includes('requires-recent-login') && user?.email) {
        // Muy raro justo después del link: se manda otro y listo
        await pedirLinkDeContrasena(user.email, 'crear').catch(() => {});
        setAviso('Por seguridad te mandamos otro link al mail: abrilo y creá la contraseña ahí.');
      } else {
        setError(errorDeEntrada(err));
      }
      setGuardando(false);
    }
  }

  const titulo = motivoContrasena === 'invitacion' ? '¡Bienvenido/a! Creá tu contraseña' : 'Creá tu contraseña';
  return (
    <AuthLayout>
      {/* CV-76: en el alta es parte del paso 1 (la cuenta) y entra deslizándose como los demás */}
      {motivoContrasena === 'registro' && <AvanceAlta paso={1} total={PASOS_ALTA.length + 1} parte="Creá tu contraseña" className="mb-8" />}
      <div className="paso-entra-adelante" data-crear-contrasena>
        <div>
          <h1 className="text-2xl leading-[1.15] font-semibold tracking-[-0.03em] text-balance">{titulo}</h1>
          <p className="mt-2 text-base text-ink-soft">
            Desde ahora entrás con tu mail{user?.email ? <span className="font-medium break-all text-ink"> {user.email}</span> : null} y esta contraseña, sin esperar ningún link.
          </p>
        </div>
        <form onSubmit={guardar} className="mt-7 flex flex-col gap-4">
          {/* Para que el navegador la guarde con el mail correcto */}
          <input type="email" name="username" autoComplete="username" value={user?.email ?? ''} readOnly hidden />
          <CampoContrasena valor={clave} onCambio={setClave} nueva autoFocus />
          <Button type="submit" size="lg" disabled={guardando} data-guardar-contrasena>
            {guardando ? 'Guardando…' : motivoContrasena === 'registro' ? 'Guardar y seguir' : 'Guardar y entrar'}
          </Button>
        </form>
        {error && (
          <p role="alert" className="mt-4 rounded-md bg-rojo-bg px-3 py-2.5 text-2sm text-rojo">
            {error}
          </p>
        )}
        {aviso && <p className="mt-4 rounded-md bg-verde-bg px-3 py-2.5 text-2sm text-verde">{aviso}</p>}
        <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 text-2sm">
          <button type="button" onClick={saltarContrasena} className="text-ink-soft underline underline-offset-2 hover:text-ink" data-despues>
            Lo hago después (desde Mi cuenta)
          </button>
          <button type="button" onClick={() => void signOut()} className="inline-flex items-center gap-1.5 text-ink-soft hover:text-ink">
            <LogOut className="size-3.5" /> No soy yo, salir
          </button>
        </div>
      </div>
    </AuthLayout>
  );
}
