/**
 * "Encontré información nueva" dato por dato (DN, Bloque 16 de la etapa 5):
 * cada dato se tilda por separado, se puede corregir antes de guardar y lo
 * "por confirmar" viene destildado. Lo que el rol no puede cambiar (15 bis:
 * los datos del contacto piden editar Contactos; los de la consulta, editar
 * el Embudo) se ve pero no se puede tildar. La API lo vuelve a revisar.
 */
import type { DatoDetectado } from '@/lib/crm-api';

/** Los datos que van al contacto; el resto va a la oportunidad (o consulta). */
export const CAMPOS_CONTACTO = new Set(['name', 'company', 'rubro', 'ciudad', 'email', 'website', 'instagram']);

export interface PuedeGuardar {
  contacto: boolean;
  oportunidad: boolean;
}

export const puedeGuardarCampo = (campo: string, puede: PuedeGuardar) => (CAMPOS_CONTACTO.has(campo) ? puede.contacto : puede.oportunidad);

export interface FilaDato {
  campo: string;
  nombre: string;
  valor: string;
  confianza: 'alta' | 'media';
  tildado: boolean;
  puede: boolean;
}

/** Cómo arranca cada fila: lo seguro tildado, lo "por confirmar" destildado, lo que no se puede, destildado. */
export function filasIniciales(nuevos: Record<string, DatoDetectado>, puede: PuedeGuardar): FilaDato[] {
  return Object.entries(nuevos).map(([campo, d]) => {
    const p = puedeGuardarCampo(campo, puede);
    return { campo, nombre: d.nombre, valor: d.valor, confianza: d.confianza, tildado: p && d.confianza === 'alta', puede: p };
  });
}

/** Lo que se manda a guardar: solo lo tildado, con el valor corregido (sin vacíos). */
export function paraGuardar(filas: FilaDato[]): Record<string, string> {
  return Object.fromEntries(filas.filter((f) => f.tildado && f.puede && f.valor.trim()).map((f) => [f.campo, f.valor.trim().slice(0, 200)]));
}

/**
 * A19: sin contacto no hay dónde guardar lo detectado (la API responde
 * "Primero agregá a la persona a contactos"), así que la franja no ofrece
 * "Guardar todo": solo avisa que hay datos y pide agregarlo a contactos. El
 * formulario "Agregar a contactos" ya viene completo con lo mismo.
 */
export function modoDeLaFranja(contactoId: string | null | undefined, hayDatos: boolean): 'oculta' | 'agregar_contacto' | 'datos' {
  if (!hayDatos) return 'oculta';
  return contactoId ? 'datos' : 'agregar_contacto';
}
