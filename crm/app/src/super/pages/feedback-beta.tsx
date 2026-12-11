import { useState } from 'react';
import { toast } from 'sonner';
import { Switch } from '@/components/ui/switch';
import { Button } from '@/components/ui/button';
import { cargarFeedbackBeta, guardarFeedbackBeta, useFeedbackBeta } from '@/lib/feedback-beta';
import { Bloque } from './comun';

export function AjusteFeedbackBeta() {
  const { activo, error } = useFeedbackBeta();
  const [guardando, setGuardando] = useState(false);
  async function cambiar(valor: boolean) {
    setGuardando(true);
    try {
      await guardarFeedbackBeta(valor);
      toast.success(valor ? 'Botón de feedback activado' : 'Botón de feedback desactivado');
    } catch (e) { toast.error((e as Error).message); }
    finally { setGuardando(false); }
  }
  return (
    <Bloque titulo="Feedback de la beta" ayuda="Un acceso discreto al mail y al WhatsApp para que quienes prueban la app compartan problemas y sugerencias.">
      <div className="flex items-center justify-between gap-4">
        <label htmlFor="feedback-beta-activo" className="text-sm font-medium">Mostrar el botón de feedback</label>
        <Switch id="feedback-beta-activo" checked={activo === true} disabled={activo === null || guardando} onCheckedChange={cambiar} />
      </div>
      <p className="mt-2 text-2sm text-ink-soft">Vale para toda la app, incluida la entrada. Al desactivarlo, desaparece de las sesiones abiertas en hasta dos minutos o al volver a la pestaña.</p>
      {error && <div className="mt-2 flex items-center gap-2 text-2sm text-rojo">No se pudo leer el ajuste.<Button variant="outline" size="sm" onClick={() => void cargarFeedbackBeta()}>Reintentar</Button></div>}
    </Bloque>
  );
}
