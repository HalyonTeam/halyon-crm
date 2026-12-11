/**
 * B8 · cuándo se mueve algo. Las curvas y duraciones son tokens de CSS
 * (styles/globals.css); acá está la lógica de cuándo corresponde animar, sin
 * React, para poder probarla.
 */

/**
 * ¿Late el contador? Solo cuando el número sube respecto de lo último que se
 * vio (entró algo nuevo). No late la primera vez que se ve, ni al bajar, ni
 * mientras la app arranca (los números llegan con la primera carga).
 */
export function debeLatir(antes: number | undefined, ahora: number, arrancando = false): boolean {
  return antes !== undefined && ahora > antes && !arrancando;
}

/**
 * Desde qué sello animar en la tarjeta de fidelidad. Si el saldo sube, los
 * nuevos (desde el saldo anterior) entran con un "pop"; si baja (una
 * corrección), nada queda marcado como nuevo; si no cambia, sigue igual.
 */
export function sellosNuevosDesde(antes: number, desde: number, saldo: number): number {
  if (saldo > antes) return antes;
  if (saldo < antes) return saldo;
  return desde;
}
