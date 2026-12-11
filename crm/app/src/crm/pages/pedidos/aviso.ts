/**
 * CV-170 · después de confirmar, mover o cancelar un pedido: si se le avisó
 * al cliente, se dice por dónde; si no salió, el porqué y "Copiar mensaje"
 * para mandarlo a mano.
 */
import { toast } from 'sonner';
import type { ResultadoAviso } from '@/lib/crm-api';

export function contarAviso(titulo: string, aviso: ResultadoAviso) {
  if (!aviso) return toast.success(titulo);
  if (aviso.enviado) return toast.success(titulo, { description: 'Le avisamos al cliente por WhatsApp.' });
  return toast.success(titulo, {
    description: `No le pudimos avisar: ${aviso.explicacion ?? 'no salió el mensaje.'}`,
    duration: 9000,
    action: {
      label: 'Copiar mensaje',
      onClick: () => {
        void navigator.clipboard
          ?.writeText(aviso.texto)
          .then(() => toast.success('Mensaje copiado'))
          .catch(() => toast.error('No se pudo copiar'));
      },
    },
  });
}
