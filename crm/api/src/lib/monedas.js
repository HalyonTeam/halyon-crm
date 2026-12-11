// CV-162 (11/10): las monedas que ofrece la app (la base acepta cualquier código
// de 3 letras, 0076). La empresa elige la suya en Configuración → Empresa y
// cada producto, oportunidad o propiedad puede tener otra (las propiedades
// suelen ir en dólares aunque la empresa use pesos).
export const MONEDAS = ['ARS', 'USD', 'EUR', 'UYU', 'BRL', 'CLP', 'PYG', 'BOB', 'PEN', 'COP', 'MXN'];

/** La moneda de cada país del alta (si no eligió otra). */
export const POR_PAIS = { AR: 'ARS', UY: 'UYU', CL: 'CLP', PY: 'PYG', BO: 'BOB', PE: 'PEN', CO: 'COP', MX: 'MXN', BR: 'BRL', ES: 'EUR' };

/** La moneda de la empresa: la que eligió, o la de su país, o pesos argentinos. */
export function monedaDeLaEmpresa(w) {
  const n = w?.config?.negocio ?? {};
  if (MONEDAS.includes(n.moneda)) return n.moneda;
  const pais = n.pais ?? w?.config?.turnos?.pais;
  return POR_PAIS[pais] ?? 'ARS';
}

/** La moneda que se guarda: una de la lista, o pesos argentinos. */
export const monedaValida = (m) => (MONEDAS.includes(m) ? m : 'ARS');

/** "$ 45.000" en pesos argentinos; "USD 120", "EUR 80", "UYU 1.500" en las demás. */
export function textoPrecio(n, moneda = 'ARS') {
  const num = Number(n).toLocaleString('es-AR', { maximumFractionDigits: 2 });
  return monedaValida(moneda) === 'ARS' ? `$ ${num}` : `${monedaValida(moneda)} ${num}`;
}

/** La moneda de una propiedad: la que tenga, o dólares (lo común en inmobiliarias). */
export const monedaDePropiedad = (m) => (MONEDAS.includes(m) ? m : 'USD');
