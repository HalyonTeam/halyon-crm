/**
 * CV-158 (11/10): el dueño cierra la sesión de todo el equipo en todos sus
 * dispositivos (alguien se fue, se perdió un celular). La suya no se cierra,
 * salvo que la incluya. Cada persona vuelve a entrar con su mail o con Google.
 */
import { useState } from 'react';
import { toast } from 'sonner';
import { useWorkspace } from '@/crm/hooks/use-workspace';
import { Button } from '@/components/ui/button';
import { preguntar } from '@/lib/preguntar';
import { ApiError, teamApi } from '@/lib/crm-api';
import { useAuth } from '@/lib/auth-context';
import { plural } from '@/lib/formato';
import { Bloque } from './piezas';

export function SesionesDelEquipo() {
  const { role } = useWorkspace();
  const { signOut } = useAuth();
  const [cerrando, setCerrando] = useState(false);
  if (role !== 'owner') return null;

  async function cerrar(incluirme: boolean) {
    const texto = incluirme
      ? '¿Cerrar la sesión de todo el equipo, también la tuya? Todos (vos incluido) van a tener que entrar de nuevo.'
      : '¿Cerrar la sesión de todo el equipo? Cada persona va a tener que entrar de nuevo con su mail o con Google. La tuya sigue abierta.';
    if (!(await preguntar(texto, { si: 'Sí, cerrar' }))) return;
    setCerrando(true);
    try {
      const r = await teamApi.cerrarSesiones(incluirme);
      toast.success(r.personas ? `Listo: se cerró la sesión de ${plural(r.personas, 'persona', 'personas')}.` : 'No había nadie más con la sesión abierta.');
      if (incluirme) await signOut();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'No pudimos cerrar las sesiones. Probá de nuevo.');
    } finally {
      setCerrando(false);
    }
  }

  return (
    <Bloque titulo="Sesiones del equipo" ayuda="Si alguien dejó de trabajar con vos o se perdió un celular, cerrá la sesión de todos en todos sus dispositivos. Tu sesión sigue abierta y cada persona vuelve a entrar con su mail o con Google.">
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" disabled={cerrando} onClick={() => void cerrar(false)} data-cerrar-sesiones-equipo>
          {cerrando ? 'Cerrando…' : 'Cerrar la sesión de todo el equipo'}
        </Button>
        <Button variant="ghost" disabled={cerrando} onClick={() => void cerrar(true)}>
          También la mía
        </Button>
      </div>
    </Bloque>
  );
}
