// Capa de IA · la barra de uso para el cliente (IA1).
// "Usaste X % de la IA incluida este mes": lo ve todo el equipo, sin dólares.
// Los dólares (gastado y tope) solo los ven dueños y administradores.

export const UMBRAL_CERCA = 80;

/** El primer día del mes que viene, en hora de Argentina ("2026-10-01"). */
export function vuelveEl(ahora = new Date()) {
  const a = new Date(ahora.getTime() - 3 * 3_600_000);
  return new Date(Date.UTC(a.getUTCFullYear(), a.getUTCMonth() + 1, 1)).toISOString().slice(0, 10);
}

/**
 * Lo que muestra la barra. `gestion`: dueño o administrador (ve los dólares).
 * Si no se pudo leer el consumo, porcentaje null (la barra no se muestra).
 */
export function resumenUso({ prendida, gastado = null, tope = null, extra = 0, gestion = false, creditos = null, ahora = new Date() }) {
  // Plan Dueño (B3): sin tope por empresa. No hay porcentaje; los dólares, solo a gestión.
  if (tope === Infinity) {
    return {
      prendida: !!prendida,
      porcentaje: null,
      estado: prendida ? 'sin_tope' : 'apagada',
      sin_tope: true,
      vuelve_el: vuelveEl(ahora),
      creditos: creditos ?? { prendidos: false, saldo: null },
      ...(gestion && typeof gastado === 'number' ? { usd: { gastado: Math.round(gastado * 100) / 100, tope: null, extra: 0 } } : {}),
    };
  }
  const sabe = typeof gastado === 'number' && typeof tope === 'number' && tope > 0;
  const crudo = sabe ? (gastado / tope) * 100 : null;
  const porcentaje = crudo === null ? null : Math.min(100, crudo >= 100 ? 100 : Math.floor(crudo));
  const estado = !prendida ? 'apagada' : porcentaje === null ? 'desconocido' : porcentaje >= 100 ? 'tope' : porcentaje >= UMBRAL_CERCA ? 'cerca' : 'ok';
  return {
    prendida: !!prendida,
    porcentaje,
    // A24: con algo gastado y menos del 1 %, la barra dice "menos de 1 %" (no "0 %" al lado de "15 usos")
    menos_de_uno: crudo !== null && crudo > 0 && crudo < 1,
    estado,
    vuelve_el: vuelveEl(ahora),
    creditos: creditos ?? { prendidos: false, saldo: null },
    ...(gestion && sabe ? { usd: { gastado: Math.round(gastado * 100) / 100, tope, extra } } : {}),
  };
}
