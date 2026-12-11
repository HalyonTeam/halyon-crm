/**
 * Sprint 81 (Maxi 2026-05-21) — helpers para detectar y normalizar el
 * rubro del workspace. La fuente de verdad es `workspace.business_type`
 * (string libre, ej: "Inmobiliaria", "Venta de Productos", "Servicios y Turnos").
 *
 * Si en el futuro normalizamos a un enum estricto, cambiar solo este archivo.
 */

export type Rubro = 'inmobiliaria' | 'productos' | 'digital' | 'servicios' | 'otro';

export function normalizeRubro(businessType: string | null | undefined): Rubro {
  if (!businessType) return 'otro';
  const t = businessType.toLowerCase();
  if (t.includes('inmobil')) return 'inmobiliaria';
  if (t.includes('producto')) return 'productos';
  if (t.includes('digital'))  return 'digital';
  if (t.includes('servicio') || t.includes('turno')) return 'servicios';
  return 'otro';
}

export function isInmobiliaria(businessType: string | null | undefined): boolean {
  return normalizeRubro(businessType) === 'inmobiliaria';
}

export function isProductos(businessType: string | null | undefined): boolean {
  return normalizeRubro(businessType) === 'productos';
}

export function isDigital(businessType: string | null | undefined): boolean {
  return normalizeRubro(businessType) === 'digital';
}

// ─── Inmobiliaria helpers ──────────────────────────────────────────────────

export const INMOBILIARIA_TIPOS: Array<{ value: string; label: string }> = [
  { value: 'departamento', label: 'Departamento' },
  { value: 'casa',         label: 'Casa' },
  { value: 'ph',           label: 'PH' },
  { value: 'lote',         label: 'Lote / Terreno' },
  { value: 'local',        label: 'Local comercial' },
  { value: 'oficina',      label: 'Oficina' },
  { value: 'galpon',       label: 'Galpón' },
  { value: 'cochera',      label: 'Cochera' },
  { value: 'otro',         label: 'Otro' },
];

export const INMOBILIARIA_OPERACIONES: Array<{ value: string; label: string }> = [
  { value: 'venta',                 label: 'Venta' },
  { value: 'alquiler',              label: 'Alquiler' },
  { value: 'alquiler_temporario',   label: 'Alquiler temporario' },
];

/** Subtítulo compacto para mostrar en card/row del proyecto inmobiliario. */
export function inmobiliariaSummary(data: Record<string, unknown> | undefined): string | null {
  if (!data) return null;
  const partes: string[] = [];
  if (data.tipo) {
    const t = INMOBILIARIA_TIPOS.find((x) => x.value === data.tipo);
    if (t) partes.push(t.label);
  }
  if (data.ambientes) partes.push(`${data.ambientes} amb`);
  if (data.m2_cubiertos) partes.push(`${data.m2_cubiertos}m²`);
  if (data.operacion) {
    const o = INMOBILIARIA_OPERACIONES.find((x) => x.value === data.operacion);
    if (o) partes.push(o.label);
  }
  return partes.length > 0 ? partes.join(' · ') : null;
}

// ─── Digital helpers (Sprint 80) ───────────────────────────────────────────

/** Subtítulo compacto para card de proyecto digital. */
export function digitalSummary(data: Record<string, unknown> | undefined): string | null {
  if (!data) return null;
  const partes: string[] = [];
  const gallery = Array.isArray(data.gallery) ? data.gallery : [];
  const milestones = Array.isArray(data.milestones) ? data.milestones as Array<{ done: boolean }> : [];
  if (gallery.length > 0) partes.push(`${gallery.length} 📷`);
  if (data.figma_url) partes.push('Figma');
  if (data.repo_url)  partes.push('Repo');
  if (milestones.length > 0) {
    const done = milestones.filter((m) => m.done).length;
    partes.push(`${done}/${milestones.length} hitos`);
  }
  return partes.length > 0 ? partes.join(' · ') : null;
}
