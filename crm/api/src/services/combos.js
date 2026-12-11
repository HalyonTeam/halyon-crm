// CV-18 (segunda parte): combos, un servicio que agrupa otros ("Manicura +
// Depilación"). Se guarda en la configuración de turnos, como las promos
// (workspaces.config.turnos.combos = { [servicioId]: [idsIncluidos] }), así no
// hace falta tocar la tabla de servicios. El combo es un servicio más: tiene su
// duración, su precio (y su promo), y se reserva como un turno.

/** Los nombres de lo que incluye ese servicio, o null si no es un combo. */
export function incluyeDe(combos, servicioId, nombrePorId) {
  const ids = combos?.[servicioId];
  if (!Array.isArray(ids) || ids.length < 2) return null;
  const nombres = ids.map((id) => nombrePorId.get(id)).filter(Boolean);
  return nombres.length >= 2 ? nombres : null;
}

/** "Manicura + Depilación" (o "A, B y C" si son más de dos). */
export function textoIncluye(nombres) {
  if (!nombres?.length) return '';
  return nombres.length === 2 ? `${nombres[0]} + ${nombres[1]}` : `${nombres.slice(0, -1).join(', ')} y ${nombres.at(-1)}`;
}
