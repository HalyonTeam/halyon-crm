/**
 * CV-162 (11/10): las monedas que ofrece la app. La empresa elige la suya en
 * Configuración → Empresa (con esa arrancan precios y montos) y cada producto,
 * oportunidad o propiedad puede tener otra (las propiedades suelen ir en
 * dólares aunque la empresa use pesos). La misma lista está en la API
 * (crm/api/src/lib/monedas.js).
 */
export const MONEDAS = [
  { id: 'ARS', nombre: 'Pesos argentinos' },
  { id: 'USD', nombre: 'Dólares' },
  { id: 'EUR', nombre: 'Euros' },
  { id: 'UYU', nombre: 'Pesos uruguayos' },
  { id: 'BRL', nombre: 'Reales' },
  { id: 'CLP', nombre: 'Pesos chilenos' },
  { id: 'PYG', nombre: 'Guaraníes' },
  { id: 'BOB', nombre: 'Bolivianos' },
  { id: 'PEN', nombre: 'Soles' },
  { id: 'COP', nombre: 'Pesos colombianos' },
  { id: 'MXN', nombre: 'Pesos mexicanos' },
] as const;

export type Moneda = (typeof MONEDAS)[number]['id'];

/** Para un selector chico (solo el código: "ARS", "USD"…). */
export const OPCIONES_MONEDA = MONEDAS.map((m) => ({ valor: m.id as Moneda, nombre: m.id }));

/** Para un selector con el nombre ("ARS · Pesos argentinos"). */
export const OPCIONES_MONEDA_LARGAS = MONEDAS.map((m) => ({ valor: m.id as Moneda, nombre: `${m.id} · ${m.nombre}` }));

export const esMoneda = (m: unknown): m is Moneda => MONEDAS.some((x) => x.id === m);
