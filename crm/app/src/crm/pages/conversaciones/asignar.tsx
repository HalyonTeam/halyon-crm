/**
 * "Asignar a…" (C3): la misma lista en el menú del botón derecho de la lista
 * de charlas y arriba de la charla abierta. Primero "A mí", después el resto
 * del equipo por nombre y al final "Sin asignar".
 */
import type { ComponentType, ReactNode } from 'react';
import { Check } from '@/components/iconos';
import type { OpcionAsignar } from './util';

type ItemMenu = ComponentType<{ onSelect?: (e: Event) => void; children?: ReactNode; className?: string }>;

/**
 * Los ítems para cualquier menú (ContextMenuItem o DropdownMenuItem): así las
 * dos entradas muestran exactamente lo mismo.
 */
export function ItemsAsignar({
  opciones,
  Item,
  Separador,
  onElegir,
}: {
  opciones: OpcionAsignar[];
  Item: ItemMenu;
  Separador: ComponentType;
  onElegir: (id: string | null) => void;
}) {
  const personas = opciones.filter((o) => o.id !== null);
  const sinAsignar = opciones.find((o) => o.id === null);
  return (
    <>
      {personas.map((o) => (
        <Item key={o.id} onSelect={() => onElegir(o.id)}>
          <span data-asignar-a={o.id}>{o.nombre}</span>
          {o.actual && <Check className="ms-auto" />}
        </Item>
      ))}
      {sinAsignar && (
        <>
          <Separador />
          <Item onSelect={() => onElegir(null)}>
            <span data-asignar-a="">Sin asignar</span>
            {sinAsignar.actual && <Check className="ms-auto" />}
          </Item>
        </>
      )}
    </>
  );
}
