/**
 * CV-197 (Maxi, 12/10): el teléfono de un cliente nuevo se carga con el código
 * del país ya puesto, según dónde está el negocio. Se guarda siempre con "+".
 */
import { paisSugerido } from '@/lib/registro';

/** Código de país para WhatsApp (en Argentina, los celulares llevan el 9 después del 54). */
export const PREFIJOS: Record<string, { codigo: string; ejemplo: string }> = {
  AR: { codigo: '54 9', ejemplo: '249 400-0123' },
  UY: { codigo: '598', ejemplo: '94 123 456' },
  CL: { codigo: '56', ejemplo: '9 1234 5678' },
  PY: { codigo: '595', ejemplo: '981 123456' },
  BO: { codigo: '591', ejemplo: '7123 4567' },
  PE: { codigo: '51', ejemplo: '912 345 678' },
  EC: { codigo: '593', ejemplo: '99 123 4567' },
  CO: { codigo: '57', ejemplo: '312 345 6789' },
  VE: { codigo: '58', ejemplo: '412 123 4567' },
  MX: { codigo: '52', ejemplo: '55 1234 5678' },
  CR: { codigo: '506', ejemplo: '8312 3456' },
  PA: { codigo: '507', ejemplo: '6123 4567' },
  DO: { codigo: '1', ejemplo: '809 123 4567' },
  GT: { codigo: '502', ejemplo: '5123 4567' },
  HN: { codigo: '504', ejemplo: '9123 4567' },
  SV: { codigo: '503', ejemplo: '7123 4567' },
  NI: { codigo: '505', ejemplo: '8123 4567' },
  ES: { codigo: '34', ejemplo: '612 34 56 78' },
};

const POR_MONEDA: Record<string, string> = { ARS: 'AR', UYU: 'UY', CLP: 'CL', PYG: 'PY', BOB: 'BO', PEN: 'PE', COP: 'CO', MXN: 'MX', CRC: 'CR', DOP: 'DO', GTQ: 'GT', HNL: 'HN', NIO: 'NI', EUR: 'ES' };

/** El país del negocio: el elegido (Configuración → Empresa), el de sus turnos, el de su moneda o el del navegador. */
export function paisDelNegocio(w?: { moneda?: string | null; config?: { negocio?: { pais?: string }; turnos?: { pais?: string } } | null } | null): string {
  const elegido = w?.config?.negocio?.pais;
  if (elegido && PREFIJOS[elegido]) return elegido;
  const deTurnos = w?.config?.turnos?.pais;
  if (deTurnos && PREFIJOS[deTurnos]) return deTurnos;
  const deMoneda = w?.moneda ? POR_MONEDA[w.moneda] : null;
  if (deMoneda) return deMoneda;
  return PREFIJOS[paisSugerido()] ? paisSugerido() : 'AR';
}

/**
 * Lo que escribió la persona, con el código del país: "249 400-0123" en
 * Argentina queda "+5492494000123". Si ya empieza con "+", se respeta.
 * Vacío si no hay números.
 */
export function conCodigo(texto: string, pais: string): string {
  const t = texto.trim();
  if (!t) return '';
  if (t.startsWith('+')) return `+${t.replace(/\D/g, '')}`;
  let d = t.replace(/\D/g, '');
  if (!d) return '';
  const codigo = (PREFIJOS[pais] ?? PREFIJOS.AR!).codigo.replace(/\D/g, '');
  if (pais === 'AR') {
    // 0 de larga distancia y el 15 de los celulares fuera; el 9 lo pone el código
    d = d.replace(/^0/, '').replace(/^(\d{2,4})15(\d{6,8})$/, '$1$2');
    if (d.startsWith('549')) return `+${d}`;
    if (d.startsWith('54')) return `+549${d.slice(2)}`;
  } else if (d.startsWith(codigo)) {
    return `+${d}`;
  }
  return `+${codigo}${d}`;
}
