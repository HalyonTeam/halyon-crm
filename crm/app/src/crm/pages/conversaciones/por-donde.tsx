/**
 * BOT3 (Bloque 16 bis): cuando la empresa tiene más de un número del mismo
 * canal, arriba de la charla se ve por cuál entró y de qué se está hablando.
 * Con un solo número no aparece (queda igual de simple). A18 (04/10): acá no
 * se habla del agente; su estado se dice una sola vez, en la línea de estado.
 * CV-86: los dos van en la misma línea (`LineaCharla`, en estado-bot.tsx).
 */
import type { Conversacion, CuentaCanal, TareaBot } from '@/lib/crm-api';
import { temaVisible } from './filtros';

export function textoPorDonde(conv: Pick<Conversacion, 'canal' | 'cuenta' | 'tema'>, cuentas: CuentaCanal[], temas: { id: TareaBot; nombre: string }[]) {
  const delCanal = cuentas.filter((c) => c.canal === conv.canal);
  if (delCanal.length < 2) return null;
  const cuenta = delCanal.find((c) => c.clave === conv.cuenta);
  if (!cuenta) return null;
  return { numero: cuenta.nombre, detalle: cuenta.detalle, tema: temaVisible(conv.tema, temas) };
}
