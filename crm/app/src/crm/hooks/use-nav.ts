import { useMemo } from 'react';
import { gruposDelMenu, navPara, type GrupoMenu, type NavItem, type Rol } from '@/crm/config/nav';
import { useTextos } from '@/crm/lib/rubro';
import { useTipoNegocio } from '@/crm/lib/turnos-tipo';
import { useWorkspace } from './use-workspace';
import { useWorkspaceFeatures } from './use-workspace-features';

/** Ítems del menú para esta empresa y este usuario. */
export function useNav(): NavItem[] {
  const { role, permisos, accesos, loading } = useWorkspace();
  const f = useWorkspaceFeatures();
  const t = useTextos();
  // La sección de turnos se llama según el tipo de negocio: Turnos, Clases o Reservas (T1)
  const { textos: turnos } = useTipoNegocio();
  return useMemo(
    () => navPara(loading ? { hasSales: true, hasAppointments: false } : f, (role as Rol) ?? 'vendedor', t, permisos, accesos, { label: turnos.seccion, icon: turnos.icono }),
    [loading, f, role, t, permisos, accesos, turnos],
  );
}

/** El menú agrupado por secciones según el rubro (04/10). */
export function useGruposMenu(items: NavItem[]): GrupoMenu[] {
  const f = useWorkspaceFeatures();
  const t = useTextos();
  const { textos: turnos } = useTipoNegocio();
  return useMemo(() => gruposDelMenu(items, f, { seccionTurnos: turnos.seccion, contactos: t.contactos }), [items, f, turnos.seccion, t.contactos]);
}
