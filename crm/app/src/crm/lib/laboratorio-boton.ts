import { plural } from '@/lib/formato';

/**
 * Qué dice el botón del Laboratorio del agente. Con un número elegido (Bloque
 * 16 bis) siempre nombra de qué bot es, también en "Volver a probar": si no,
 * después de una primera prueba no se sabía si se probaba el general o el del
 * número (pasada final de la etapa 5).
 */
export function textoBotonLaboratorio({ corriendo, hayResultado, nombreNumero, casos, pipo }: { corriendo: boolean; hayResultado: boolean; nombreNumero?: string | null; casos: number; pipo: string }) {
  if (corriendo) return `${pipo} está probando…`;
  const deQuien = nombreNumero ? `el agente de ${nombreNumero}` : null;
  if (hayResultado) return deQuien ? `Volver a probar ${deQuien}` : 'Volver a probar';
  return `Probar ${deQuien ?? 'mi agente'} con ${plural(casos, 'cliente inventado', 'clientes inventados')}`;
}
