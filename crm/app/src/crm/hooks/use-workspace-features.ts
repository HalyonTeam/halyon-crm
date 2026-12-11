import { useMemo } from 'react';
import { useWorkspace } from './use-workspace';
import type { ApiWorkspace } from '@/lib/crm-api';

/** Lo que la empresa tiene prendido según su plantilla (sacado del hook para poder probarlo: I1, A10). */
export function featuresDe(workspace: ApiWorkspace | null | undefined) {
  return {
      // Las plantillas mandan (Ventas e Inmobiliaria venden; Turnos da turnos).
      // Reservas y Productos quedan ocultos hasta que un cliente los pida.
      hasSales: workspace?.plantillas
        ? workspace.plantillas.some((p) => p === 'ventas' || p === 'inmobiliaria')
        : (workspace?.sales_enabled ?? true),
      hasAppointments: workspace?.plantillas
        ? workspace.plantillas.includes('turnos')
        : (workspace?.appointments_enabled ?? false),
      hasReservations: false,
      // Productos (V1, Bloque 11): para quien vende (o si Halyon lo prendió aparte)
      // I1 (04/10): la inmobiliaria no tiene catálogo de tienda (sus "productos" son las propiedades)
      // CV-176: con Pedidos prendido también (un restaurante de reservas que suma delivery)
      hasProducts: !!workspace?.products_enabled || workspace?.pedidos?.usar === true || (workspace?.plantillas ? workspace.plantillas.includes('ventas') : (workspace?.sales_enabled ?? true)),
      hasAI: workspace?.ai_features_enabled ?? false,
      // La tarjeta de fidelidad prendida: suma "Fidelización" al menú (T2, Bloque 15)
      fidelidad: !!workspace?.fidelidad,
      // A10: si hay casilla de correo conectada (sin el dato, se muestra Correo)
      correo: workspace?.correo !== false,
      // 05/10: Gratis no tiene chats (salvo charlas de antes para leer)
      chats: workspace?.chats !== false,
      // 09/10: quien vende productos (un almacén) puede sacar Proyectos del menú
      proyectos: workspace?.proyectos?.usar !== false,
      // 10/10 (Maxi): en la inmobiliaria, Proyectos son las Propiedades y las ve quien vende
      propiedades: !!workspace?.plantillas?.includes('inmobiliaria'),
      // CV-170: Pedidos prendido (un comercio que vende productos)
      pedidos: workspace?.pedidos?.usar === true,
      // CV-191: el Embudo (con Pedidos viene apagado: el tablero de Pedidos hace de embudo)
      embudo: workspace?.embudo_usar !== false,
      // CV-192/198 (12/10): el POS y la cocina, cada uno con su entrada en el menú
      pos: workspace?.pedidos?.usar === true && workspace?.pedidos?.caja === true,
      cocina: workspace?.pedidos?.usar === true && workspace?.pedidos?.cocina === true,
      // CV-219: el menú que eligió el dueño y lo que incluye el plan
      ocultos: workspace?.menu?.ocultos ?? [],
      menuElegido: !!workspace?.menu?.elegido,
      barra: workspace?.menu?.barra ?? null,
      planIncluye: workspace?.plan_incluye,
  };
}

export function useWorkspaceFeatures() {
  const { workspace } = useWorkspace();
  return useMemo(() => featuresDe(workspace), [workspace]);
}
