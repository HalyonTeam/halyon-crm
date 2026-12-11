/**
 * AU-59 (Bloque 17 bis): número de operación para lo que descuenta (canjear
 * un premio, usar una gift card). Se crea al intentar y se guarda hasta que
 * sale bien: si se pierde la respuesta y se reintenta, va el mismo número y
 * la API no descuenta dos veces.
 */
export function nuevaOperacion(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  // Sin randomUUID (navegadores viejos): un uuid v4 armado a mano
  const b = Array.from({ length: 16 }, () => Math.floor(Math.random() * 256));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = b.map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** Operaciones pendientes por clave (una por tarjeta o gift card): la misma hasta que sale bien. */
export function operaciones() {
  const pendientes = new Map<string, string>();
  return {
    para(clave: string): string {
      let op = pendientes.get(clave);
      if (!op) {
        op = nuevaOperacion();
        pendientes.set(clave, op);
      }
      return op;
    },
    listo(clave: string) {
      pendientes.delete(clave);
    },
  };
}

/** AU-62: lo que se confirma antes de canjear un premio. */
export const textoCanje = ({ nombre, premio, meta, unidad }: { nombre: string; premio: string; meta: number; unidad: string }) =>
  `¿Le entregás "${premio}" a ${nombre.split(' ')[0] || 'este cliente'}? Se le descuentan ${meta} ${unidad} de la tarjeta.`;
