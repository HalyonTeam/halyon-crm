import { useEffect, useState } from 'react';
import { alCambiarWorkspace, miembroActual, workspaceCargado } from '@/crm/hooks/use-workspace';
import { tasksApi, type ApiTask } from '@/lib/crm-api';
import { esMiaODeNadie } from '@/crm/lib/tareas-visibles';
import { alCambiar } from '@/lib/tiempo-real';

/**
 * Mis tareas vencidas y para hoy, compartidas entre la campana y el menú.
 * Un solo sondeo (cada 60 s) para toda la app.
 */
export interface Alertas {
  vencidas: ApiTask[];
  paraHoy: ApiTask[];
}

let estado: Alertas = { vencidas: [], paraHoy: [] };
let timer: ReturnType<typeof setInterval> | null = null;
const subs = new Set<(a: Alertas) => void>();

function finDelDia() {
  const d = new Date();
  d.setHours(23, 59, 59, 999);
  return d;
}

export async function refrescarAlertas() {
  // A1: sin saber todavía quién soy, el número rojo contaba las tareas de todos
  // (la vendedora veía 4 en vez de 2 al entrar). Se cuenta cuando carga.
  if (!workspaceCargado()) return;
  try {
    const tareas = await tasksApi.list({ abiertas: true });
    const ahora = new Date();
    const hoy = finDelDia();
    const yo = miembroActual();
    contadoPara = yo;
    // Las mías y las que no tienen a nadie (las de otros no suman al número): la misma regla de Tareas y la Agenda
    const abiertas = tareas.filter((t) => t.status !== 'hecho' && t.due_date && esMiaODeNadie(t, yo));
    estado = {
      vencidas: abiertas.filter((t) => new Date(t.due_date!) < ahora),
      paraHoy: abiertas.filter((t) => {
        const d = new Date(t.due_date!);
        return d >= ahora && d <= hoy;
      }),
    };
    subs.forEach((s) => s(estado));
  } catch {
    /* sin conexión: se reintenta en el próximo ciclo */
  }
}

export function useAlertas(): Alertas {
  const [a, setA] = useState(estado);
  useEffect(() => {
    subs.add(setA);
    if (!timer) {
      refrescarAlertas();
      timer = setInterval(refrescarAlertas, 60_000);
    }
    return () => {
      subs.delete(setA);
      if (subs.size === 0 && timer) {
        clearInterval(timer);
        timer = null;
      }
    };
  }, []);
  return a;
}

// CV-30: tareas que cambian, al instante
alCambiar(['tareas'], () => timer && refrescarAlertas());
// Cuando se sabe quién usa la app (o cambia de empresa), se vuelve a contar
let contadoPara: string | null | undefined;
alCambiarWorkspace(() => {
  if (timer && miembroActual() !== contadoPara) refrescarAlertas();
});
