import { useEffect, useState } from 'react';
import { LogOut } from '@/components/iconos';
import { Button } from '@/components/ui/button';
import { linkAyudaPorMail } from '@/crm/lib/ayuda';
import { useAuth } from '@/lib/auth-context';
import type { AuthBlockCode } from '@/lib/crm-api';
import { AuthLayout } from './auth-layout';
import { MARCA, tituloDePagina } from '@/lib/marca';

/**
 * La persona entró con Google pero no está habilitada en ninguna empresa (o la
 * desactivaron). No ve datos del CRM: le explicamos qué pasa y qué hacer.
 */
export function AccountBlockedPage({ code }: { code: AuthBlockCode }) {
  const { user, signOut } = useAuth();
  const [saliendo, setSaliendo] = useState(false);

  useEffect(() => {
    document.title = tituloDePagina('Acceso pendiente');
  }, []);

  const desactivada = code === 'user_inactive';
  const suspendida = code === 'workspace_suspended';
  // CV-68 (beta): se anotó y espera que Halyon la habilite
  const esperando = code === 'alta_esperando';

  return (
    <AuthLayout>
      <h1 className="text-2xl leading-9 font-semibold tracking-[-0.025em]">
        {esperando ? 'Estamos habilitando tu cuenta' : suspendida ? 'El acceso de tu empresa está pausado' : desactivada ? 'Tu acceso está desactivado' : 'Todavía no tenés acceso'}
      </h1>
      <p className="mt-3 text-base text-ink-soft">
        {esperando
          ? 'Recibimos tu alta. Estamos en beta y habilitamos cada cuenta a mano: te avisamos por mail apenas esté lista (suele ser en el día). Tus días de prueba arrancan ese día.'
          : suspendida
          ? 'Tus datos están guardados. Escribinos y lo reactivamos.'
          : desactivada
          ? 'Quien administra tu empresa desactivó tu usuario. Si creés que es un error, pedile que lo vuelva a activar.'
          : 'Tu mail no está invitado a ninguna empresa. Pedile a quien administra el CRM que te invite con este mail.'}
      </p>

      {user?.email && (
        <p className="mt-6 rounded-md border border-line bg-sheet px-3 py-2.5 text-2sm">
          Entraste como <span className="font-semibold">{user.email}</span>
        </p>
      )}

      <div className="mt-6 flex flex-wrap gap-2">
        <Button asChild variant="primary" size="lg">
          <a href={linkAyudaPorMail({ pantalla: 'Cuenta bloqueada' })}>
            Escribir a {MARCA.nombreCorto} por mail
          </a>
        </Button>
        <Button
          variant="outline"
          size="lg"
          disabled={saliendo}
          onClick={async () => {
            setSaliendo(true);
            try {
              await signOut();
            } finally {
              setSaliendo(false);
            }
          }}
        >
          <LogOut className="size-4" /> Entrar con otra cuenta
        </Button>
      </div>
    </AuthLayout>
  );
}
