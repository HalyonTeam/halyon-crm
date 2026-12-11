// Planes de la beta (B3 de la preparación de la beta). Sin imports: los usa
// la API (services/planes.js) y el script crm/db/scripts/planes-beta-dueno.mjs.

/**
 * Plan "Dueño" (B3): el de la empresa de quien opera la instalación. Sin tope de personas, de
 * cuentas por canal ni de IA por empresa; el freno general de la IA
 * (IA_TOPE_GLOBAL_USD_MES) vale igual. Es el único plan ilimitado: se
 * reconoce por su id (no hace falta una columna nueva en la base).
 */
export const PLAN_DUENO = 'dueno';

/** Planes de la beta (B3), para el script `crm/db/scripts/planes-beta-dueno.mjs` y las pruebas. */
export const PLANES_BETA = [
  {
    id: 'beta',
    nombre: 'Beta',
    descripcion: 'Para quienes prueban el CRM en la beta: gratis y con todo abierto mientras dure.',
    precio_ars: 0,
    usuarios: 5,
    cuentas_por_canal: 1,
    // 15/10 (migración 0102, Maxi): 1 canal a elección, WhatsApp o Instagram (cada canal le cuesta a Halyon en Zernio)
    canales: { whatsapp: null, instagram: null, facebook: 0, total: 1 },
    // 14/10 (migración 0101): 5 dólares por mes, como Negocio
    ia_usd_mes: 5,
    incluye: ['1 canal a elección (WhatsApp o Instagram)', '5 personas', 'Agente con IA y Pipo', 'Todas las funciones'],
    agregados: [],
    orden: 5,
    activo: true,
  },
  {
    id: PLAN_DUENO,
    nombre: 'Dueño',
    descripcion: 'La empresa de quien opera la instalación: sin tope de personas, cuentas ni IA (vale el tope general de la IA).',
    precio_ars: 0,
    usuarios: null,
    cuentas_por_canal: null,
    ia_usd_mes: null,
    incluye: ['Todo', 'Sin tope de personas', 'Sin tope de cuentas por canal', 'IA sin tope por empresa'],
    agregados: [],
    orden: 90,
    activo: true,
  },
];

