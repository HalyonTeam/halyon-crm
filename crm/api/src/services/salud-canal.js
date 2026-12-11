// A23: la salud de una cuenta de canal, con una sola regla para lo que ve la
// empresa (Configuración → Canales) y lo que ve el Super Admin (Canales, Salud
// y la ficha de la empresa).
//   - autorizada: Meta la dejó conectada; vinculada: está unida al CRM.
//   - "Revisar": hace más de 36 h que no entra nada, pero solo si antes
//     recibía (una cuenta que nunca recibió nada es una cuenta tranquila, no
//     rota) y nunca en las cuentas simuladas o de prueba.

export const HORAS_SIN_EVENTOS = 36;

/** ¿Es una cuenta de mentira (simulada o de prueba)? No se le avisa nada. */
export const esCuentaDePrueba = (c) => c.proveedor === 'simulado' || c.datos?.prueba === true || String(c.proveedor_cuenta_id ?? '').startsWith('seed-');

export function saludDe(c, ult = {}, ahora = Date.now()) {
  const vinculada = !!c.proveedor_cuenta_id || c.proveedor === 'simulado';
  const autorizada = c.estado === 'conectada';
  const recibio = ult.ultimo_recibido ? ahora - new Date(ult.ultimo_recibido).getTime() : null;
  const callada = autorizada && !esCuentaDePrueba(c) && recibio !== null && recibio > HORAS_SIN_EVENTOS * 3_600_000;
  return {
    autorizada,
    vinculada,
    recibiendo: autorizada && !callada,
    ultimo_recibido: ult.ultimo_recibido ?? null,
    ultimo_enviado: ult.ultimo_enviado ?? null,
    aviso: callada ? `Hace más de ${HORAS_SIN_EVENTOS} horas que no recibimos mensajes por esta cuenta. Revisá la conexión.` : null,
  };
}

/** A23: el estado en una palabra, igual en todos lados: "conectada", "revisar" o "problema". */
export function estadoDeSalud(c, salud) {
  if (['error', 'vencida'].includes(c.estado)) return 'problema';
  if (c.estado !== 'conectada') return 'revisar';
  return salud?.aviso ? 'revisar' : 'conectada';
}
