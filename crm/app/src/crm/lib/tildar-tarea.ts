import { toast } from 'sonner';
import { refrescarAlertas } from '@/crm/lib/alertas-store';
import { tasksApi, type ApiTask } from '@/lib/crm-api';

/**
 * A2: tildar (o destildar) una tarea, con "Deshacer" como en Tareas. Lo usa la
 * Agenda; la API rechaza tildar la tarea de otra persona si no corresponde.
 */
export async function tildarTarea(t: Pick<ApiTask, 'id' | 'status'>, onCambio: (t: ApiTask) => void) {
  const hecha = t.status === 'hecho';
  try {
    const n = await tasksApi.update(t.id, { status: hecha ? 'pendiente' : 'hecho' });
    onCambio(n);
    refrescarAlertas();
    toast.success(
      hecha ? 'Tarea pendiente otra vez' : 'Tarea hecha',
      hecha
        ? undefined
        : {
            action: {
              label: 'Deshacer',
              onClick: async () => {
                try {
                  onCambio(await tasksApi.update(t.id, { status: 'pendiente' }));
                  refrescarAlertas();
                } catch (e) {
                  toast.error((e as Error).message);
                }
              },
            },
          },
    );
  } catch (e) {
    toast.error((e as Error).message);
  }
}
