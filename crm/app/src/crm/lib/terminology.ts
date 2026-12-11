/**
 * Nombres de las cosas según el rubro (cliente, consulta, propiedad…), en la
 * forma que usan las pantallas viejas. Sale de los textos de la plantilla de
 * la empresa (crm/lib/rubro.ts).
 */
import { useMemo } from 'react';
import { mayuscula, useTextos } from './rubro';

export interface Terminology {
  /** "contacto" / "cliente" (singular minúscula) */
  contact: string;
  /** "Contactos" / "Clientes" */
  contacts: string;
  contact_new: string;
  lead: string;
  leads: string;
  project: string;
  projects: string;
  appointment: string;
  appointments: string;
}

export function useTerminology(): Terminology {
  const t = useTextos();
  return useMemo(
    () => ({
      contact: t.contacto,
      contacts: t.contactos,
      contact_new: `Nuevo ${t.contacto}`,
      lead: t.oportunidad,
      leads: t.oportunidades,
      project: t.proyecto,
      projects: t.proyectos,
      appointment: t.reunion,
      appointments: t.reuniones,
    }),
    [t],
  );
}

export { mayuscula };
