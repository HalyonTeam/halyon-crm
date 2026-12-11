/**
 * Un agente por número (Bloque 16 bis): lo que la pantalla necesita saber del
 * bot de cada WhatsApp. Con un solo número no hay nada que elegir (la
 * pantalla queda igual que siempre); con dos o más, cada uno tiene su agente,
 * que hereda la configuración general hasta que se cambia.
 */
import type { BotPropio, HerramientaBot, HorarioBot, TareaBot } from '@/lib/crm-api';

/** ¿Hay que mostrar el selector de número? Solo con dos o más. */
export const hayQueElegirNumero = (cuentas: { id: string }[]) => cuentas.length >= 2;

/** El número pedido en la dirección (?numero=), si existe y hay para elegir; si no, el general (null). */
export function numeroElegido(pedido: string | null, cuentas: { id: string }[]): string | null {
  if (!pedido || !hayQueElegirNumero(cuentas)) return null;
  return cuentas.some((c) => c.id === pedido) ? pedido : null;
}

export const DIAS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];

/** El horario en palabras ("Siempre", "Fuera del horario del negocio", "Lun a Vie, de 9:00 a 18:00"). */
export function textoHorario(h: HorarioBot | undefined | null): string {
  if (!h || h.modo === 'siempre') return 'Siempre';
  if (h.modo === 'dentro') return 'Solo en el horario del negocio';
  if (h.modo === 'fuera') return 'Solo fuera del horario del negocio';
  const dias = [...(h.dias ?? [])].sort();
  const seguidos = dias.length > 2 && dias.every((d, i) => i === 0 || d === dias[i - 1] + 1);
  const cuando = !dias.length ? 'ningún día' : seguidos ? `${DIAS[dias[0]]} a ${DIAS[dias[dias.length - 1]]}` : dias.map((d) => DIAS[d]).join(', ');
  return `${cuando}, de ${h.desde ?? '09:00'} a ${h.hasta ?? '18:00'}`;
}

/** Qué cambió un número respecto de la general, en palabras (vacío = hereda todo). */
export function loPropio(b: BotPropio, nombreTarea: (t: TareaBot) => string): string[] {
  const r: string[] = [];
  if (b.tareas && !b.tareas.includes('todo')) r.push(`Tarea: ${(b.tareas as TareaBot[]).map(nombreTarea).join(' y ')}`);
  if (b.prompt) r.push('Instrucciones propias');
  if (b.saludo || b.cierre) r.push('Saludo y cierre propios');
  if (b.horario && b.horario.modo !== 'siempre') r.push(`Responde: ${textoHorario(b.horario).toLowerCase()}`);
  if (b.herramientas) r.push('Herramientas elegidas');
  if (b.derivar_a && Object.values(b.derivar_a).some(Boolean)) r.push('Deriva a alguien en particular');
  return r;
}

/**
 * Las tareas para guardar. Si eligió todas las que hace la empresa (sin
 * contar la atención, que va incluida), es "todo": así, si mañana la empresa
 * suma un rubro, el número lo hace sin tocar nada.
 */
export function tareasParaGuardar(elegidas: TareaBot[], disponibles: TareaBot[]): (TareaBot | 'todo')[] {
  const accion = disponibles.filter((t) => t !== 'atencion');
  const soloAccion = elegidas.filter((t) => t !== 'atencion');
  if (accion.length && accion.every((t) => soloAccion.includes(t)) && !elegidas.includes('atencion')) return ['todo'];
  return disponibles.filter((t) => elegidas.includes(t));
}

/** Las herramientas que tienen sentido para esas tareas (las generales, como guardar datos, siempre). */
export function herramientasDeTareas<T extends { id: HerramientaBot; tarea: TareaBot | null }>(todas: T[], tareas: TareaBot[]): T[] {
  return todas.filter((h) => h.tarea === null || tareas.includes(h.tarea));
}
