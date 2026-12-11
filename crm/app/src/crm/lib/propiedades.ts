/**
 * Ayudas de la cartera de propiedades (inmobiliaria, EXP-08/09).
 */
import type { ProjectRubroData } from '@/lib/crm-api';

/** "4 amb. · 3 dorm. · 140 m²" (lo que haya cargado). */
export function detallesPropiedad(
  d: ProjectRubroData | null | undefined,
): string | null {
  if (!d) return null;
  const partes = [
    d.ambientes ? `${d.ambientes} amb.` : null,
    d.dormitorios ? `${d.dormitorios} dorm.` : null,
    d.m2_cubiertos
      ? `${d.m2_cubiertos} m²`
      : d.m2_totales
        ? `${d.m2_totales} m² de terreno`
        : null,
  ].filter(Boolean);
  return partes.length ? partes.join(' · ') : null;
}

/**
 * El % de la checklist es la preparación para publicarla, no la chance de
 * venderla (EXP-09): se muestra solo mientras falta algo y no está cerrada.
 */
export function preparacion(
  pct: number | null,
  tipoEtapa: 'activa' | 'terminada',
): { pct: number; texto: string } | null {
  if (pct === null || pct >= 100 || tipoEtapa === 'terminada') return null;
  return { pct, texto: `Preparación ${pct}%` };
}
